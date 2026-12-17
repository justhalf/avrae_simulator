"""Local storage for Avrae's script and scoped variable commands."""

import re
from textwrap import shorten
from uuid import uuid4

from aliasing import evaluators, helpers, personal
from aliasing.constants import GVAR_SIZE_LIMIT, SVAR_SIZE_LIMIT, UVAR_SIZE_LIMIT, VAR_NAME_LIMIT
from aliasing.errors import EvaluationError
from aliasing.evaluators import ExecutionScope
from cogs5e.models.embeds import EmbedPaginator, EmbedWithAuthor
from cogs5e.models.errors import InvalidArgument
from character_commands import leading_word, native_confirmation
from cogsmisc.customization import STAT_VAR_NAMES, _snippet_before_edit
from command_help import command_catalog
from embed_media import create_embed
from localstate import require_dragonspeaker, snowflake
from utils.argparser import argsplit
from utils.functions import chunk_text


SCRIPT_COMMANDS = {
    "alias": ("alias", False),
    "servalias": ("alias", True),
    "snippet": ("snippet", False),
    "servsnippet": ("snippet", True),
}
VARIABLE_COMMANDS = {
    "cvar": "cvar",
    "uservar": "uvar",
    "servervar": "svar",
    "globalvar": "gvar",
}
VARIABLE_LABELS = {"cvar": "Character", "uvar": "User", "svar": "Server"}
SCRIPT_NAME = re.compile(r"""(?![!/])[^\s"'‘’“”]+\Z""")
WORKSHOP_COMMANDS = {"subscribe", "sub", "unsubscribe", "unsub", "autofix"}


def parameters(raw, count, usage):
    args = argsplit(raw)
    if len(args) != count:
        raise InvalidArgument(f"Use `{usage}`.")
    return args


async def confirm_change(router, ctx, question):
    await ctx.send(question)
    return await router.chooser.choose(ctx, [True, False], kind="confirmation",
                                       label=lambda item: "Confirm" if item else "Keep current records")


def script_scope(item, ctx):
    if item.get("scope") == "server":
        if ctx.server_key is not None:
            if item.get("serverId") == ctx.server_key:
                return "server"
            if not item.get("serverId"):
                return "shared"
    elif item.get("ownerId") == ctx.user_key:
        return "personal"
    elif not item.get("ownerId"):
        return "shared"
    return None


def check_script_name(ctx, kind, name, code=""):
    if SCRIPT_NAME.fullmatch(name) is None:
        raise InvalidArgument("Use a single name without a command prefix or quotation marks.")
    validator = personal.Alias if kind == "alias" else personal.Snippet
    validator.precreate_checks(name, code)
    if kind == "alias":
        _, known = command_catalog()
        if ("prefix", name.casefold()) in known or name.casefold() in {"?", "multi"}:
            raise InvalidArgument(f"`{name}` is already a built-in command. Try another name.")


async def confirm_script_name(router, ctx, kind, name, code=""):
    check_script_name(ctx, kind, name, code)
    if kind == "snippet":
        with native_confirmation(ctx, router.chooser):
            await _snippet_before_edit(ctx, name)


def in_scope(items, ctx, kind, scope):
    return [item for item in items if item.get("kind") == kind and script_scope(item, ctx) == scope]


def find_named(items, name):
    return next((item for item in items if item.get("name", "").casefold() == name.casefold()), None)


def make_script(ctx, kind, server_wide, name, code, prior=None):
    item = {**(prior or {"id": str(uuid4()), "kind": kind}), "name": name, "code": code}
    if server_wide:
        item.update(scope="server", serverId=ctx.server_key)
    else:
        item.update(scope="user", ownerId=ctx.user_key)
    ctx.upsert_script(item)
    return item


async def show_script(ctx, kind, item, label):
    source = f"{ctx.prefix}{kind} {item['name']} {item['code']}"
    await code_value(ctx, label, source, language="py", script_id=item.get("id") if kind == "alias" else None)


async def list_scripts(ctx, kind, server_wide, raw_page):
    if raw_page:
        try:
            int(raw_page)
        except ValueError:
            raise InvalidArgument("The list page must be a whole number.") from None
    names = {"server": "Server"} if server_wide else {"personal": "Your", "server": "Server", "shared": "Shared"}
    plural = "Aliases" if kind == "alias" else "Snippets"
    paginator = EmbedPaginator(EmbedWithAuthor(ctx))
    fields = 0
    scripts = ctx.workspace.get("scripts", [])
    for scope, label in names.items():
        available = sorted({item["name"] for item in in_scope(scripts, ctx, kind, scope)}, key=str.casefold)
        if available:
            paginator.add_field(f"{label} {plural}", ", ".join(available))
            fields += 1
    if not fields:
        entity = f"server {plural.lower()}" if server_wide else plural.lower()
        paginator.add_description(f"You have no {entity} in this scope.")
    await paginator.send_to(ctx)


async def manage_scripts(router, ctx, path, raw):
    command, _, subcommand = path.partition(" ")
    kind, server_wide = SCRIPT_COMMANDS[command]
    prefix = f"{ctx.prefix}{ctx.invoked_with}"
    if server_wide and ctx.guild is None:
        raise InvalidArgument(f"`{prefix}` needs a server channel.")
    scope = "server" if server_wide else "personal"
    entity = f"server {kind}" if server_wide else kind
    items = in_scope(ctx.workspace.get("scripts", []), ctx, kind, scope)
    if subcommand == "list" or not (subcommand or raw):
        await list_scripts(ctx, kind, server_wide, raw)
        return
    if subcommand in {"delete", "deleteall"}:
        if server_wide:
            require_dragonspeaker(ctx, f"server {kind}s")
        if subcommand == "delete":
            target, = parameters(raw, 1, f"{prefix} {subcommand} <name>")
            item = find_named(items, target)
            if not item:
                await ctx.send(f"{entity.capitalize()} not found.")
                return
            ctx.remove_scripts([item])
            await ctx.send(f"{entity.capitalize()} {item['name']} removed.")
        else:
            parameters(raw, 0, f"{prefix} {subcommand}")
            if not items:
                await ctx.send(f"No {entity} records to remove.")
                return
            if await confirm_change(router, ctx, f"Remove all {len(items)} {entity} records in this scope?"):
                ctx.remove_scripts(items)
                await ctx.send(f"Removed {len(items)} {entity} records.")
        return
    if subcommand == "rename":
        if server_wide:
            require_dragonspeaker(ctx, f"server {kind}s")
        old_name, new_name = parameters(raw, 2, f"{prefix} rename <old name> <new name>")
        item = find_named(items, old_name)
        if not item:
            await ctx.send(f"{entity.capitalize()} not found.")
            return
        await confirm_script_name(router, ctx, kind, new_name)
        other = find_named(items, new_name)
        if other and other["id"] != item["id"]:
            await ctx.send(f"You already have a {entity} named {new_name}.")
            return
        ctx.upsert_script({**item, "name": new_name})
        await ctx.send(f"Okay, renamed the {entity} {item['name']} to {new_name}.")
        return
    if subcommand == "serve" and not server_wide:
        target, = parameters(raw, 1, f"{prefix} serve <name>")
        if ctx.guild is None:
            raise InvalidArgument("Choose a simulated server channel to serve a script.")
        require_dragonspeaker(ctx, f"server {kind}s")
        item = find_named(items, target)
        if not item:
            await ctx.send(f"You have no {kind} named `{target}`.")
            return
        server_items = in_scope(ctx.workspace.get("scripts", []), ctx, kind, "server")
        existing = find_named(server_items, item["name"])
        if kind == "snippet":
            await confirm_script_name(router, ctx, kind, item["name"], item["code"])
        if existing and not await confirm_change(router, ctx, f"Overwrite server {kind} `{item['name']}`?"):
            return
        served = make_script(ctx, kind, True, item["name"], item["code"], existing)
        await show_script(ctx, kind, served, f"Server {kind} `{served['name']}` added.")
        return

    # Names have no spaces, but the code can be a multiline Draconic block.
    name, rest = leading_word(raw)
    # Workshop subcommands are excluded from the local registry. Never save them as scripts.
    if name.casefold() in WORKSHOP_COMMANDS:
        raise InvalidArgument("Workshop subscriptions are unavailable in the local simulator. Manage imported records in Scripts.")
    if name[:1] == name[-1:] and name[:1] in ("'", '"'):
        name, = parameters(name, 1, f"{prefix} <name>")
    existing = find_named(items, name)
    if rest:
        if server_wide:
            require_dragonspeaker(ctx, f"server {kind}s")
        await confirm_script_name(router, ctx, kind, name, rest)
        item = make_script(ctx, kind, server_wide, name, rest, existing)
        await show_script(ctx, kind, item, f"{entity.capitalize()} `{item['name']}` added.")
    else:
        if not existing and server_wide:
            candidates = [item for item in ctx.workspace.get("scripts", []) if item.get("kind") == kind
                          and item.get("scope") == "server" and not item.get("serverId")]
            existing = find_named(candidates, name)
        if not existing and not server_wide:
            existing = ctx.script(kind, name)
        if existing:
            await show_script(ctx, kind, existing, f"**{existing['name']}**:")
        else:
            await ctx.send(f"No {entity} named {name} found.")


async def code_value(ctx, label, value, *, language="", script_id=None):
    text = str(value)
    escaped = text.replace("```", "``\u200b`")
    inline = f"{label}\n```{language}\n{escaped}\n```"
    if len(inline) < 2000:
        await ctx.send(inline)
        return
    if script_id:
        # A replay-only definition has no matching editable record in the live Scripts tab.
        copied = ctx.script_scope is not None and script_id in ctx.script_scope.get("records", {})
        attachment = {"scenarioAlias": text} if copied else {"scriptId": script_id}
    else:
        attachment = {"text": text} if len(text) <= 256 * 1024 else {}
    if attachment:
        await ctx.send(f"{label}\nThis output is too long to display inline.", text_attachment=attachment)
    else:
        await ctx.send(f"{label}\nThis output is too large to attach. View it in Characters or Scripts.")


def validate_variable(kind, name, value):
    label = VARIABLE_LABELS[kind]
    limit = UVAR_SIZE_LIMIT if kind == "uvar" else SVAR_SIZE_LIMIT
    if not name.isidentifier():
        raise InvalidArgument(f"{label} variable names must be valid identifiers.")
    if len(name) > VAR_NAME_LIMIT:
        raise InvalidArgument(f"{label} variable names must be shorter than {VAR_NAME_LIMIT} characters.")
    if name in STAT_VAR_NAMES or kind == "uvar" and name in evaluators.RESERVED_BUILTINS:
        raise InvalidArgument(f"The variable `{name}` is reserved by Avrae.")
    if value is not None and len(value) > limit:
        raise InvalidArgument(f"{label} variables must be shorter than {limit:,} characters.")


async def scoped_variable(router, ctx, kind, subcommand, raw):
    prefix = f"{ctx.prefix}{ctx.invoked_with}"
    label = VARIABLE_LABELS[kind]
    character = None
    if kind == "cvar":
        character = await ctx.get_character()
        values = character.cvars
        subject = f"{character.name}'s"
    elif kind == "uvar":
        values = ctx.variables("uvars", ctx.user_key)
        subject = "Your"
    else:
        if ctx.guild is None:
            raise InvalidArgument("Server variables need a server channel.")
        values = ctx.variables("svars", str(ctx.server_key))
        subject = "This server's"

    if subcommand == "list" or not (subcommand or raw):
        parameters(raw, 0, f"{prefix} list")
        await ctx.send(f"{subject} {label.lower()} variables:\n{', '.join(sorted(values))}")
        return
    if subcommand == "remove":
        if kind == "svar":
            require_dragonspeaker(ctx, "server variables")
        target, = parameters(raw, 1, f"{prefix} {subcommand} <name>")
        authored = ctx.authored_cvars() if character else {}
        if target not in values and target not in authored:
            await ctx.send(f"{label} variable not found.")
            return
        values.pop(target, None)
        if character:
            await character.commit(ctx)
            ctx.stage_sheet_cvars({target: None})
        await ctx.send(f"{label} variable {target} removed.")
        return
    if subcommand == "deleteall":
        parameters(raw, 0, f"{prefix} {subcommand}")
        names = values.keys() | ctx.authored_cvars().keys() if character else set(values)
        if names and await confirm_change(router, ctx, f"Remove all {len(names)} {label.lower()} variables in this scope?"):
            values.clear()
            if character:
                await character.commit(ctx)
                ctx.stage_sheet_cvars(dict.fromkeys(names))
            await ctx.send(f"Removed all {label.lower()} variables.")
        elif not names:
            await ctx.send(f"No {label.lower()} variables to remove.")
        return

    name, value = leading_word(raw)
    if value:
        if kind == "svar":
            require_dragonspeaker(ctx, "server variables")
        if character:
            helpers.set_cvar(character, name, value)
            await character.commit(ctx)
            ctx.stage_sheet_cvars({name: character.cvars[name]})
        else:
            validate_variable(kind, name, value)
            values[name] = value
        await code_value(ctx, f"{label} variable `{name}` set to:", value)
    else:
        if kind == "uvar" and (name in STAT_VAR_NAMES or not name.isidentifier()):
            raise InvalidArgument("Could not access uvar: already builtin, or contains invalid character!")
        source = character.get_scope_locals() if character else values
        if name in source:
            await code_value(ctx, f"**{name}**:", source[name])
        else:
            await ctx.send(f"This {kind} is not defined.")


def global_owner(ctx, item):
    return item.get("owner") == str(ctx.author.id)


def global_lookup(ctx, name):
    item = ctx.find_gvar({"key": name})
    if item is None:
        raise InvalidArgument("Global variable not found.")
    return item


def checked_global_value(value, usage):
    if not value:
        raise InvalidArgument(f"Use `{usage}`.")
    if len(value) > GVAR_SIZE_LIMIT:
        raise InvalidArgument(f"Gvars must be shorter than {GVAR_SIZE_LIMIT:,} characters.")
    return value


async def global_editor(router, ctx, address, item, target):
    editors = list(item.get("editors", []))
    if not target:
        embed = EmbedWithAuthor(ctx)
        embed.title = "Editors"
        people = {str(snowflake(person["id"])): person["name"] for person in ctx.workspace.get("users", [])}
        embed.description = ", ".join(people.get(editor, editor) for editor in editors) or "No editors."
        await ctx.send(embed=embed)
        return
    if not global_owner(ctx, item):
        raise InvalidArgument("You are not the owner of this variable.")
    people = ctx.workspace.get("users", [])
    supplied = target.removeprefix("<@").removeprefix("!").removesuffix(">")
    match = next((person for person in people if supplied in {person["id"], str(snowflake(person["id"]))}), None)
    if match is None:
        query = " ".join(argsplit(target))
        match = await ctx.choose(people, query, lambda person: person["name"], "persona", fuzzy=False)
    editor = str(snowflake(match["id"]))
    if editor in editors:
        editors.remove(editor)
        detail = f"Removed {match['name']} from the editor list."
    else:
        editors.append(editor)
        detail = f"Added {match['name']} to the editor list."
    ctx.write_gvar(address, {**item, "editors": editors})
    await ctx.send(f"Global variable `{address}` edited: {detail}")


async def global_variable(router, ctx, operation, raw):
    prefix = f"{ctx.prefix}{ctx.invoked_with}"
    if operation == "list" or not (operation or raw):
        parameters(raw, 0, f"{prefix} list")
        addresses = set(ctx.variables("gvars"))
        addresses.update(item["address"] for item in ctx.workspace.get("scripts", [])
                         if item.get("kind") == "gvar" and item.get("address"))
        summary = [f"`{address}`: {shorten(data['value'], 20)}" for address in sorted(addresses)
                   if (data := ctx.find_gvar({"key": address})) and global_owner(ctx, data)]
        for page in chunk_text("Your global variables:\n" + "\n".join(summary), max_chunk_size=1950):
            await ctx.send(page)
        return
    if operation == "create":
        value = checked_global_value(raw, f"{prefix} create <value>")
        address = str(uuid4())
        ctx.write_gvar(address, {"value": value, "owner": str(ctx.author.id), "owner_name": ctx.author.display_name,
                                 "editors": [], "script_writable": False})
        await ctx.send(f"Created global variable `{address}`.")
        return

    address, target = leading_word(raw)
    if operation in {"editor", "edit", "scripting", "remove"}:
        address = address.lower()
        if not address:
            raise InvalidArgument(f"Provide the global variable UUID after `{prefix} {operation}`.")
        item = global_lookup(ctx, address)
        if operation == "editor":
            await global_editor(router, ctx, address, item, target)
            return
        if operation == "edit":
            if not global_owner(ctx, item) and str(ctx.author.id) not in item.get("editors", []):
                raise InvalidArgument("You are not allowed to edit this variable.")
            value = checked_global_value(target, f"{prefix} edit <UUID> <value>")
            ctx.write_gvar(address, {**item, "value": value})
            await ctx.send(f"Global variable `{address}` edited.")
            return
        parameters(target, 0, f"{prefix} {operation} <UUID>")
        if not global_owner(ctx, item):
            raise InvalidArgument("You are not the owner of this variable.")
        if operation == "scripting":
            enabled = not item.get("script_writable", False)
            ctx.write_gvar(address, {**item, "script_writable": enabled})
            await ctx.send(f"Scripting writes for global variable `{address}` turned {'on' if enabled else 'off'}.")
        elif await confirm_change(router, ctx, f"Delete global variable `{address}`?"):
            ctx.remove_gvar(address)
            await ctx.send(f"Global variable {address} removed.")
        return

    parameters(target, 0, f"{prefix} <UUID>")
    data = ctx.find_gvar({"key": address})
    if data is None:
        await ctx.send("This gvar does not exist.")
    else:
        await code_value(ctx, f"**{address}**:\n*Owner: {data.get('owner_name') or 'Workspace'}*", data["value"])


async def manage_variables(router, ctx, path, raw):
    command, _, subcommand = path.partition(" ")
    kind = VARIABLE_COMMANDS[command]
    if kind == "gvar":
        await global_variable(router, ctx, subcommand, raw)
    else:
        await scoped_variable(router, ctx, kind, subcommand, raw)


async def evaluate_preview(router, ctx, command, raw):
    if not raw:
        raise InvalidArgument(f"Enter text to evaluate after `{ctx.prefix}{command}`.")
    try:
        parsed = await router.evaluate(ctx, raw, ExecutionScope.COMMAND_TEST)
    except EvaluationError as error:
        await helpers.handle_alias_exception(ctx, error)
        return False
    if command == "test":
        await ctx.send(f"{ctx.author.display_name}: {parsed}")
    else:
        await create_embed(ctx, parsed)
    return True


def multiline_commands(ctx, raw):
    prefix = ctx.prefix
    # Native multiline starts a new command only at the next prefixed line.
    # Existing bare-command replays remain accepted.
    for source in dict.fromkeys((prefix, "!")):
        separator = f"\n{source}"
        if raw.startswith(source) or separator in raw:
            for line in raw.removeprefix(source).split(separator):
                if line.strip():
                    yield ctx.prefix + line
            return
    yield from (ctx.prefix + line.strip() for line in raw.splitlines() if line.strip())
