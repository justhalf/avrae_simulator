"""Local spell groups, server and persona selection, and scenario state."""

import json

from disnake import Embed

from cogs5e.models.errors import InvalidArgument
from localstate import records, require_dragonspeaker
from utils.argparser import argsplit

SUBSCRIPTION_COMMANDS = {"subscribe", "sub", "unsubscribe", "unsub"}
RESERVED = {"shared", "list", "server", "editor"} | SUBSCRIPTION_COMMANDS


def tome_name(value):
    name = " ".join(value.split()) if isinstance(value, str) else ""
    return name if 0 < len(name) <= 60 and name.split()[0].casefold() not in RESERVED else ""


def identity(label):
    # Match the Browser Spell Tome details key, not a fuzzy search key.
    return label.lower()


def resolve_tag(tag, groups):
    if isinstance(tag, dict):
        key = tag.get("name")
        return key if isinstance(key, str) and key in groups else ""
    if not isinstance(tag, str) or not tag:
        return ""
    # Older backups saved only a case-folded string, which can mean several names.
    matches = [key for key, (label, _) in groups.items() if label.casefold() == tag]
    return matches[0] if len(matches) == 1 else ""


async def choose_group(ctx, groups, name, kind):
    exact = identity(tome_name(name))
    if exact in groups:
        return exact
    matches = [key for key in groups if exact and exact in key]
    return await ctx.choose(matches, name, lambda key: groups[key][0], kind, fuzzy=False)


def tome_card(ctx, label):
    details = (ctx.workspace.get("spellTomeDetails") or {}).get(identity(label), {})
    description = details.get("description")
    image = details.get("image")
    card = Embed(title=label, description=description if isinstance(description, str) and description
                 else "Active local tome. Shared and SRD spells stay available.")
    if isinstance(image, str) and image:
        card.set_thumbnail(url=image)
    return card


def tomes(ctx):
    return TomeSelection(ctx)


class TomeSelection:
    def __init__(self, ctx):
        self.ctx = ctx
        self.personal = ctx.runtime.active_tomes
        self.servers = ctx.runtime.server_tomes

    def key(self, owner, *, live=False):
        scope = None if live else self.ctx.character_scope or None
        return json.dumps([scope, owner], separators=(",", ":"))

    def active(self, user=None):
        user = user or self.ctx.user_key
        return self.personal.get(self.key(user), self.personal.get(self.key(user, live=True), ""))

    def select(self, value):
        self.personal[self.key(self.ctx.user_key)] = {"name": value} if value else ""

    def server(self):
        if self.ctx.guild is None:
            return ()
        server = str(self.ctx.server_key)
        return self.servers.get(self.key(server), self.servers.get(self.key(server, live=True), ()))

    def visible(self, groups):
        return {resolve_tag(tag, groups) for tag in (self.active(), *self.server())}

    def users(self):
        return {self.ctx.user_key, *records(self.ctx.workspace, "users")}

    def capture(self):
        return {"personas": {user: self.active(user) for user in sorted(self.users())},
                "server": list(self.server())}

    def prepare_restore(self, value):
        """Validate both collections before mutating a copied encounter."""
        if not self.ctx.character_scope or value is None:
            return None

        def valid_key(tag):
            if isinstance(tag, dict) and set(tag) == {"name"}:
                tag = tag["name"]
                return isinstance(tag, str) and 0 < len(tag) <= 180
            # Legacy case folding can expand a label by a factor of three.
            return isinstance(tag, str) and len(tag) <= 180

        if not isinstance(value, dict):
            raise InvalidArgument("This scenario has invalid tome state.")
        personas, server = value.get("personas"), value.get("server")
        if (not isinstance(personas, dict) or not all(valid_key(tag) for tag in personas.values())
                or not isinstance(server, list) or not all(valid_key(tag) for tag in server)):
            raise InvalidArgument("This scenario has invalid tome state.")
        return ({self.key(user): personas.get(user, "") for user in self.users()}, list(server))

    def restore(self, prepared):
        if prepared is not None:
            personas, server = prepared
            self.personal.update(personas)
            if self.ctx.guild is not None:
                self.servers[self.key(str(self.ctx.server_key))] = server

    async def manage_server(self, path, args, groups):
        ctx = self.ctx
        if ctx.guild is None:
            raise InvalidArgument("Server tomes need a server channel.")
        saved = self.server()
        active = list(dict.fromkeys(key for tag in saved if (key := resolve_tag(tag, groups))))
        if path == "tome server list" and not args:
            names = sorted((groups[key][0] for key in active), key=str.casefold)
            listing = "\n".join(names)
            if len(listing) > 3900:
                listing = listing[:3850].rsplit("\n", 1)[0] + f"\n… ({len(names)} total tomes)"
            description = listing or "No active server tomes."
            if any(not resolve_tag(tag, groups) for tag in saved):
                description += "\nAn older or missing tome selection could not be matched to one local tome."
            await ctx.send(embed=Embed(title="Active Server Tomes", description=description))
            return
        require_dragonspeaker(ctx, "server tomes")
        if path == "tome server remove" and args:
            name = " ".join(args)
            exact = identity(tome_name(name))
            if exact in groups and exact not in active:
                raise InvalidArgument(f"No local server tome matched {name!r}.")
            key = await choose_group(ctx, {key: groups[key] for key in active}, name, "server tome")
        elif args or path != "tome server":
            raise InvalidArgument(f"Use `{ctx.prefix}tome server`, `{ctx.prefix}tome server list`, "
                                  f"or `{ctx.prefix}tome server remove <name>`.")
        else:
            key = resolve_tag(self.active(), groups)
            if not key:
                raise InvalidArgument(f"Choose a local tome with `{ctx.prefix}tome <name>` before enabling it on the server.")
        disabled = key in active
        if disabled:
            active.remove(key)
        else:
            active.append(key)
        self.servers[self.key(str(ctx.server_key))] = [{"name": item} for item in active]
        state = "no longer active" if disabled else "now active"
        await ctx.send(f"{groups[key][0]} is {state} on {ctx.guild.name}.")


def group_name(record):
    if record.get("source") == "SRD 5.1":
        return ""
    return tome_name(record.get("tomeName"))


def spell_groups(rows):
    groups = {}
    for row in rows:
        if label := group_name(row):
            groups.setdefault(identity(label), (label, []))[1].append(row["data"]["name"])
    return groups


def visible_spells(ctx):
    rows = records(ctx.workspace, "spells").values()
    active = tomes(ctx).visible(spell_groups(rows))
    return [row for row in rows if not (name := group_name(row)) or identity(name) in active]


async def manage_tomes(ctx, path, raw):
    terms = argsplit(raw)
    lead = terms[0].casefold() if terms else ""
    if lead in SUBSCRIPTION_COMMANDS:
        raise InvalidArgument("External tome subscriptions are out of scope for the simulator.")
    if lead == "editor":
        raise InvalidArgument("Edit local tomes in Spell Tome. Chat-based editor grants are unavailable.")

    selection = tomes(ctx)
    groups = spell_groups(records(ctx.workspace, "spells").values())

    name = " ".join(terms)
    if path.startswith("tome server"):
        return await selection.manage_server(path, terms, groups)
    if path == "tome list":
        if terms:
            raise InvalidArgument(f"Use `{ctx.prefix}tome list`, `{ctx.prefix}tome <name>`, or `{ctx.prefix}tome shared`.")
        listing = ", ".join(label for label, _ in sorted(groups.values(), key=lambda row: row[0].casefold()))
        await ctx.send("Your available local tomes: " + (listing or "none. Assign a Local tome name in Spell Tome → Details."))
        return
    saved = selection.active()
    group = resolve_tag(saved, groups)
    if lead == "shared" and len(terms) == 1:
        group = ""
        selection.select(group)
    elif lead in RESERVED:
        raise InvalidArgument(f"Use `{ctx.prefix}tome list`, `{ctx.prefix}tome <name>`, or `{ctx.prefix}tome shared`.")
    elif name:
        group = await choose_group(ctx, groups, name, "tome")
        selection.select(group)
    if group not in groups:
        detail = " Select the tome again if this workspace held an older or missing selection." if saved and not lead else ""
        await ctx.send(f"No active local tome. Shared and SRD spells stay available. Use `{ctx.prefix}tome list`.{detail}")
        return
    label, spells = groups[group]
    spell_list = "\n".join(sorted(spells, key=str.casefold))
    embed = tome_card(ctx, label)
    embed.add_field(name="Spells", value=spell_list if len(spell_list) <= 1020 else f"{len(spells)} spells.", inline=False)
    await ctx.send(embed=embed)
