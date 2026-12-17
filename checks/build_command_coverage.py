"""Inventory an Avrae checkout's command registry without creating network clients."""

import argparse
import ast
from collections import Counter
import importlib
import inspect
import itertools
import json
import os
from pathlib import Path
import subprocess
import sys


# Display tag for the pinned checkout. Inventory version is a separate schema.
AVRAE_RELEASES = {"46f54842ac0a8eae2b5751491c3484ff11b5a6e0": "4.2.96"}


def get_cogs(source, cog_type):
    bot_path = source / "dbot.py"
    tree = ast.parse(bot_path.read_text())
    extensions = next(
        ast.literal_eval(node.value)
        for node in tree.body
        if isinstance(node, ast.Assign)
        and any(isinstance(target, ast.Name) and target.id == "COGS" for target in node.targets)
    )
    for name in extensions:
        module = importlib.import_module(name)
        setup = next(
            node for node in ast.parse(Path(module.__file__).read_text()).body
            if isinstance(node, ast.FunctionDef) and node.name == "setup"
        )
        cog_classes = {
            cls for node in ast.walk(setup)
            if isinstance(node, ast.Call) and isinstance(node.func, ast.Name)
            and isinstance(cls := getattr(module, node.func.id, None), type) and issubclass(cls, cog_type)
        }
        if not cog_classes:
            raise RuntimeError(f"No registered cog class discovered in {name}")
        yield from sorted(cog_classes, key=lambda cls: cls.__name__)


AREAS = {
    "AdminUtils": "Administration",
    "CharGenerator": "Character creation",
    "Core": "Bot utilities",
    "Customization": "Customization",
    "Dice": "Dice and monster actions",
    "GameLog": "Campaign log",
    "GameTrack": "Character resources",
    "Homebrew": "Homebrew collections",
    "InitTracker": "Initiative",
    "Lookup": "Game data lookup",
    "PBPUtils": "Chat utilities",
    "SheetManager": "Character sheets",
    "Stats": "Statistics",
    "Tutorials": "Help and tutorials",
}

LOCAL_BEHAVIOR = {
    "import": "External imports are unsupported. Any arguments are ignored. Open Characters to manage local sheets.",
    "update": "Confirms the active character's data with Avrae's usual message. No provider is contacted and no sheet changes.",
    "transferchar": "Offers a separate copy of the active owned sheet to another local player. Only that player can accept in the same live channel. No existing sheet or assignment is replaced.",
    "avatar": "Shows the current or named local player’s avatar from Players, or reports the default. Does not look up Discord accounts.",
    "commandstats": "Counts recognized built-in command invocations for the current conversation and browser session. Aliases share their canonical count. Positive limits show the most used; negative limits show the least used. No Discord analytics.",
    "ping": "Measures the actual browser worker request round trip. There is no Discord HTTP or WebSocket connection.",
    "about": "Shows the bundled Avrae build, local worker uptime, and counts for this saved workspace. Does not report cloud bot metrics.",
    "tome": "Shows or changes the active named local spell group for the current player. Shared and SRD spells stay available.",
    "tome list": "Lists named local spell groups available in this workspace.",
    "tome server": "Toggles the active local tome on this simulated server. Requires Dragonspeaker on that server.",
    "tome server list": "Lists the local tomes enabled on this server, including for Players.",
    "tome server remove": "Removes a named active local tome on this server. Requires Dragonspeaker on that server.",
    "rollstats": "Rolls six scores with 4d6 keep highest three by default using the native roller. Dragonspeakers can customize dice, set and score counts, stat names, minimum and maximum totals, and threshold rules with !servsettings stats.",
    "condition": "Lists and looks up all 15 conditions in SRD 5.1 (2014), with names or partial matches and channel or DM lookup results.",
    "prefix": "Shows the active local server prefix to any player. Dragonspeakers can confirm a new prefix or recover with @Avrae prefix !. Scenario changes are isolated.",
    "moncast": "Casts as a bundled SRD 5.1 monster without an active character. Uses its spellbook unless -i is given. Track spent spell slots on a monster in initiative.",
    "monattack": "Runs a bundled SRD 5.1 monster action using its native automation and shows its stat-block text. Resolve any parts described only in the text manually.",
    "monattack list": "Lists the bundled SRD 5.1 actions for the selected monster without needing an active sheet or encounter.",
    "moncheck": "Rolls a native skill or ability check from a local SRD 5.1 monster, with snippets, roll flags, and selection for ambiguous names.",
    "monsave": "Rolls a native saving throw from a local SRD 5.1 monster, with snippets, DCs, and roll flags.",
    "desc update": "Sets the current character’s description override without replacing the sheet’s default. Scenario copies stay separate.",
    "desc remove": "Removes the current character’s description override and restores the sheet’s default. Scenario copies stay separate.",
    "sheet": "Shows the active owned sheet in chat using the native Avrae formatter and local character data.",
    "desc": "Shows the active owned character’s description. Description overrides can be edited or reset and saved to Characters.",
    "portrait": "Shows the active owned character’s portrait from any image host the browser can load. You can edit or reset the override in chat.",
    "portrait remove": "Removes the active character’s portrait override and restores the default. Scenario copies stay separate.",
    "portrait update": "Saves an HTTP or HTTPS portrait override to the active character without replacing its default. Scenario copies stay separate.",
    "character": "Shows or changes the persona’s active owned sheet. Channel overrides take precedence over server overrides and the global sheet. Scenario copies keep separate bindings.",
    "character channel": "Sets the active owned sheet for this channel, ahead of the server and global selections.",
    "character channel reset": "Clears the channel binding and falls back to the server or global sheet.",
    "character server": "Sets the active owned sheet for this server, below channel bindings and above the global selection.",
    "character server reset": "Clears the server binding without changing channel bindings or the global sheet.",
    "character resetall": "Clears the server and all its channel bindings for this player. Other servers and the global sheet are unaffected.",
    "character delete": "Confirms removal of an owned sheet and clears its live assignments. Saved encounters and shared actions/spells remain. Scenario copies cannot delete workspace sheets.",
    "character list": "Lists only the current persona’s owned sheets and identifies the active sheet.",
    "2": "Quick d20 roll through Avrae's dice callback.",
    "roll": "Avrae dice grammar, advantage, disadvantage, and comments.",
    "multiroll": "Avrae multiroll output through the native dice callback.",
    "iterroll": "Avrae iterative-roll output and optional DC through the native callback.",
    "game longrest": "Uses native long-rest rules and the compact -h display. Saves changed HP, death saves, slots, and authored counters outside scenario copies.",
    "game shortrest": "Uses native short-rest rules and the compact -h display. Saves changed pact or normal slots, death saves, and authored counters outside scenario copies.",
    "embed": "Creates native Avrae embeds. -image and -thumb can display browser-loadable image URLs without a host allowlist.",
    "help": "Browse supported commands or a full category by its name or cog name. Individual help accepts upstream command names, aliases, subcommands, and slash spellings. Results appear in the current chat.",
    "echo": "Creates the native echo text with the current persona's display name.",
    "br": "Posts the native scene break in the current chat without deleting messages.",
    "pythag": "Calculates the diagonal from two integer side lengths using the native Avrae callback.",
    "multiline": "Runs up to twenty commands in order, with a one-second pause between commands. Preserves continuation lines and continues after an individual command error.",
    "test": "Shows the native speaker-prefixed Draconic result and routes evaluation diagnostics to the local persona and chat. Uses local characters, scripts, and variables.",
    "tembed": "Evaluates Draconic and renders a native embed. -image and -thumb can display browser-loadable image URLs without a host allowlist. Diagnostics use local DMs.",
    "action": "Runs native action automation and saves changed resources on affected local sheets. The player confirms which result to keep when changed counters share a normalized name.",
    "action list": "Uses Avrae's action formatter, including activation filters, verbose descriptions, and local Unarmed Strike.",
    "action add": "Creates a local action override with native add/create options and saves it to Characters outside scenario copies.",
    "action import": "Imports inline or fenced Avrae action JSON or YAML as character overrides. Replaces existing overrides on confirmation.",
    "action delete": "Deletes a local action override after confirmation and saves the deletion to Characters. Linked, original and default actions are not removed.",
    "save": "Runs native saves using local stats and character settings.",
    "save death": "Runs the native death save or success, fail, and reset subcommands. Saves counters and HP recovery to Characters outside scenario copies.",
    "check": "Runs native skill checks with local character settings and a chooser for ambiguous skill names.",
    "cast": "Casts known spells from the local tome or SRD unless -i bypasses the filter. Saves spell slots spent by a successful character cast. Saves HP, temporary HP, death saves, and changed counters for affected player sheets. Confirms overrides when counters share a normalized name.",
    "spell": "Shows details for spells from the local tome and 2014 SRD, with thumbnails when available and selection controls for ambiguous names.",
    "monster": "Looks up 319 local SRD 5.1 stat blocks with hidden-name and DM modes. Ambiguities use buttons in the appropriate public channel or local DM.",
    "csettings": "Views and edits local character settings with simulated controls or legacy options. Saves the changes to Characters outside scenario copies.",
    "lookup_settings": "Dragonspeakers can open the settings menu or change the current server’s lookup settings using -req_dm_monster, -pm_dm, and -pm_result.",
    "server_settings": "Both spellings show a summary of current settings. Dragonspeakers can edit the lookup, stat roll, and critical damage options with buttons and menus. Players can read the summary. Inline rolling is out of scope.",
    "cvar": "Reads built-ins and local character variables, validates text writes with Avrae's rules, and saves changed variables to Characters outside scenario copies. Long output is downloadable as one plain-text file.",
    "cvar remove": "Removes the exact character variable and saves that deletion to Characters outside scenario copies.",
    "cvar deleteall": "Clears the active character's variables after local confirmation and saves the deletion to Characters outside scenario copies.",
    "cvar list": "Lists the names of local character variables.",
    "uservar": "Reads and writes validated text variables scoped to the current local persona. Long output is downloadable as one plain-text file.",
    "uservar remove": "Removes one variable for the current local persona.",
    "uservar list": "Lists local user variable names.",
    "uservar deleteall": "Removes the current persona's local variables after a confirmation.",
    "servervar": "Reads and writes validated text values scoped to the current simulated server. Long output is downloadable as one plain-text file. Server edits require Dragonspeaker in Players.",
    "servervar remove": "Removes a variable within the current simulated server. Server edits require Dragonspeaker in Players.",
    "servervar list": "Lists the current simulated server's variables.",
    "globalvar": "Reads local global variables by UUID. The current persona can list its own records and manage them through the subcommands. Long output is downloadable as one plain-text file.",
    "globalvar create": "Creates a local UUID and immediately adds the record to Scripts. The command accepts inline text.",
    "globalvar edit": "The owner or a designated local editor can edit a global variable.",
    "globalvar editor": "Lists editors or toggles a local persona's editor access. The owner must approve changes.",
    "globalvar scripting": "Lets the owner toggle Draconic write access for the record.",
    "globalvar remove": "Lets the owner delete the local global variable after a confirmation.",
    "globalvar list": "Lists the local global variables owned by the current persona.",
    "game": "Supports local status, death saves, coins, HP, temporary HP, spell slots, spellbooks, and rests.",
    "game status": "Uses Avrae's status display for the active local character.",
    "game deathsave": "Rolls a native death save with local character settings. Saves the counters and any HP recovery to Characters outside scenario copies.",
    "game deathsave success": "Adds a success to the active character’s death saves and saves it to Characters outside scenario copies.",
    "game deathsave fail": "Adds a failure to the active character’s death saves and saves it to Characters outside scenario copies.",
    "game deathsave reset": "Clears the active character’s death saves without changing HP and saves them to Characters outside scenario copies.",
    "game coinpurse": "Views or changes the local purse. In Ask mode, explicit denomination changes ask for confirmation. Successful changes save to Characters outside scenario copies.",
    "game coinpurse convert": "Consolidates the active character’s coins using native rates and saves the denominations to Characters outside scenario copies.",
    "game hp": "Shows or modifies current HP with native dice. Writes changes to Characters outside scenario copies.",
    "game hp set": "Sets current HP using a number or dice expression and saves it to Characters outside scenario copies.",
    "game hp max": "Restores HP to the active maximum and saves current HP to Characters outside scenario copies.",
    "game hp mod": "Modifies local HP through the same native handler and sheet writeback as !game hp.",
    "game thp": "Shows or changes temporary HP with native output and saves changes to Characters outside scenario copies.",
    "game spellslot": "Views or changes spell slots with native pact and nopact behavior. Explicit changes save to Characters outside scenario copies.",
    "game spellbook": "Routes the hidden legacy spelling to the local spellbook display. Spells without catalog metadata appear under Unknown.",
    "customcounter": "Shows and changes local counters using native dice expressions. If counters share a normalized name, choose a counter and confirm the override before replacing matching rows.",
    "customcounter summary": "Shows the paginated native summary across the active character's counters.",
    "customcounter create": "Uses native counter options. Confirms replacing existing counters that match the new name and saves the result outside scenario copies.",
    "customcounter edit": "Edits, renames, and clamps a counter. Confirms replacing counters that collide with the current or new name before saving.",
    "customcounter delete": "Removes the selected counter and its authored definition. Requires confirmation before deleting a group of matching counters.",
    "customcounter reset": "Resets one counter or runs the native reset-all cascade, including -h. Offers to resolve matching counters when reset changes their values.",
    "spellbook": "Shows grouped local spell lists, slots, and prepared status, with all and filtering options. Spells without catalog metadata appear under Unknown.",
    "spellbook add": "Adds spells from the local tome and SRD with DC, attack bonus and modifier overrides. Saves the override to Characters outside scenario copies.",
    "spellbook remove": "Removes a named spell override and saves the change to Characters. Original sheet spells and explicitly linked spells are left intact.",
    "spellbook remove_all": "Removes only spell overrides after confirmation and saves the change to Characters outside scenario copies.",
    "init": "Shows the native initiative usage response. Use !i list for the encounter summary.",
    "init begin": "Starts local initiative with options for dynamic order, turn notifications, monster removal, initiative scores, and encounter name.",
    "init add": "Calls native generic combatant construction in the local encounter.",
    "init join": "Uses the native join callback against local characters, including cadd and dcadd spellings.",
    "init next": "Advances native initiative with controller permissions, turn effects, dead-monster cleanup, and refreshed controls when a turn card is clicked.",
    "init prev": "Rewinds initiative through the pinned callback.",
    "init move": "Moves to a combatant, an initiative number, or the caller's first controlled combatant. Uses Avrae's ranked name matching and a local chooser.",
    "init skipround": "Uses the pinned skip-round behavior with effect ticks, dynamic rerolls, and dead-monster cleanup.",
    "init reroll": "Rerolls initiative through the pinned handler, including the shuffle spelling.",
    "init meta": "Changes local encounter options through the pinned handler.",
    "init end": "Offers local confirmation and delivers an end-of-combat report to the local persona's DM.",
    "init list": "Shows the encounter summary. A private list is sent to the persona's DM, and only the encounter owner receives full stats.",
    "init note": "Reads or sets notes using the pinned handler and local combatant chooser.",
    "init note remove": "Removes local combatant notes using the pinned handler.",
    "init opt": "Uses the pinned initiative option handler for privacy, name, controller, grouping, initiative, armor, HP, and damage adjustments. The simulator also supports notes. Current HP changes save to authorized player sheets for single combatants or groups. Max HP stays encounter-local.",
    "mfav": "Lists the current persona’s most frequently added local monsters, sorted by uses and then recency. Scenario copies keep this history separate.",
    "init madd": "Adds local SRD 5.1 monsters with the native monster-add options. Ambiguous monster choices go to the requester’s local DM while the encounter stays in its original channel.",
    "init hp": "Shows or modifies combatant HP with native dice and private output. Authorized player HP changes save to Characters.",
    "init hp set": "Sets combatant HP and saves authorized player HP changes to Characters.",
    "init hp max": "Without a number, restores current HP to the combatant's maximum and saves authorized player changes. Setting the encounter maximum does not change the sheet maximum.",
    "init hp mod": "Modifies combatant HP with native dice. Saves authorized player health changes to Characters.",
    "init thp": "Changes combatant temporary HP through the native handler. Authorized player changes save to Characters.",
    "init status": "Shows local combatant status with group, private, and effect controls that refresh on click.",
    "init effect": "Creates effects using native multi-target, group, duration, concentration, parent, hidden, and granted attack flags. The live inspector shows the new effect.",
    "init re": "Removes a specific effect or confirms bulk effect removal locally.",
    "init remove": "Uses native combatant removal safeguards in the local encounter.",
    "init attack": "Runs a local action for the active combatant. Authorized successful actions save player HP, temporary HP, death saves, spell slots, and changed counters. Confirms counter overrides when names collide.",
    "init attack list": "Shows native action-list filtering and applies private or grouped selection locally.",
    "init offturnattack": "Runs a local action outside the actor’s turn, with the same authorized sheet writeback as !init attack.",
    "init check": "Runs a check for the active combatant.",
    "init offturncheck": "Runs a check for a named off-turn combatant.",
    "init save": "Runs a save for the active combatant.",
    "init offturnsave": "Runs a save for a named off-turn combatant.",
    "init cast": "Casts from the local tome and catalog for the active combatant. Saves authorized spell and resource changes on affected player sheets, with confirmation for conflicting counters.",
    "init offturncast": "Casts a local spell outside the actor's turn. Saves authorized spell and resource changes on affected player sheets, with confirmation for conflicting counters.",
    "background": "Looks up Acolyte, the default 2014 background. The card includes proficiencies, languages, equipment, and Shelter of the Faithful, with a source link for suggested characteristics.",
    "alias": "Lists, shows, and creates local aliases. Long output links to the exact Scripts record. Successful Draconic changes to health, spell slots, coins, counters, and character variables save to the acting sheet outside scenario copies.",
    "alias list": "Lists the aliases accessible to this persona in the current context.",
    "alias delete": "Removes one alias owned by the current persona.",
    "alias deleteall": "Removes the current persona's aliases after a local confirmation.",
    "alias rename": "Renames an alias owned by the current persona. Validates the name and checks for scoped collisions.",
    "alias serve": "Copies a personal alias to the current simulated server. Replacing an existing alias requires confirmation. Long output links to the new or replaced server alias in Scripts. Server edits require Dragonspeaker in Players.",
    "snippet": "Lists, shows, and creates local snippets. Scope and precedence use the simulator's workspace records. Long output is downloadable as one plain-text file. Conflicting built-in arguments and dice expressions require confirmation. Successful snippet resource changes save to the acting sheet outside scenario copies.",
    "snippet list": "Lists the snippets accessible to this persona in the current context.",
    "snippet delete": "Removes one snippet owned by the current persona.",
    "snippet deleteall": "Removes the current persona's snippets after a local confirmation.",
    "snippet rename": "Renames a snippet owned by the current persona. Validates the name and checks for scoped collisions. Conflicting built-in arguments and dice expressions require confirmation.",
    "snippet serve": "Copies a personal snippet to the current simulated server. Replacing an existing snippet requires confirmation. Server edits require Dragonspeaker in Players. Conflicting built-in arguments and dice expressions require confirmation.",
    "servalias": "Lists, shows, and creates aliases scoped to the current simulated server. Long output links to the matching server alias in Scripts. Server edits require Dragonspeaker in Players.",
    "servalias list": "Lists aliases scoped to the current simulated server.",
    "servalias delete": "Removes an alias scoped to the current simulated server. Server edits require Dragonspeaker in Players.",
    "servalias rename": "Renames an alias scoped to the current simulated server. Server edits require Dragonspeaker in Players.",
    "servsnippet": "Lists, shows, and creates snippets scoped to the current simulated server. Long output is downloadable as one plain-text file. Server edits require Dragonspeaker in Players. Conflicting built-in arguments and dice expressions require confirmation.",
    "servsnippet list": "Lists snippets scoped to the current simulated server.",
    "servsnippet delete": "Removes a snippet scoped to the current simulated server. Server edits require Dragonspeaker in Players.",
    "servsnippet rename": "Renames a snippet scoped to the current simulated server. Server edits require Dragonspeaker in Players. Conflicting built-in arguments and dice expressions require confirmation.",
}

EXCLUDED_LOOKUPS = {
    **dict.fromkeys(("item", "feat", "class", "classfeat"),
                    "Item, feat, class, and class feature lookups are outside the simulator scope."),
    "rule": "The general rules reference is outside the simulator scope. Condition lookups use the condition command.",
}

# Keep excluded paths searchable with their reason.
OUT_OF_SCOPE = {
    **dict.fromkeys(("tutorial", "tutorial list", "tutorial skip", "tutorial end"),
                    "Tutorials are outside the simulator scope. Use !help for regular command help."),
    **EXCLUDED_LOOKUPS,
    "playertoken": "Generating player tokens is outside the simulator scope.",
    "randchar": "Random character generation is outside the simulator scope. Use Characters to create a sheet or !rollstats to roll scores.",
    "randname": "Random name generation is outside the simulator scope, including the !name alias.",
    **dict.fromkeys(("tome subscribe", "tome unsubscribe"), "External tome subscriptions are outside the simulator scope."),
    **dict.fromkeys(("pack", "pack editor", "pack list", "pack server", "pack server list", "pack server remove",
                    "pack subscribe", "pack unsubscribe"), "Item packs are outside the simulator scope."),
    **dict.fromkeys(("campaign", "campaign list", "campaign remove", "ddb", "ddb-debug"),
                    "This command is specific to D&D Beyond."),
    "beyond": "This legacy live-sheet import belongs to the external sheet workflow. The simulator uses Characters.",
    **dict.fromkeys((f"{scope} {command}" for scope in ("alias", "servalias", "snippet", "servsnippet")
                    for command in ("autofix", "subscribe", "unsubscribe")), "This command manages Workshop subscriptions or bindings."),
    **dict.fromkeys(("admin workshop", "admin workshop tags", "admin workshop tags add", "admin workshop tags remove"),
                    "This command administers Workshop."),
    **dict.fromkeys(("init nlp", "init nlp list", "init nlp stopall"),
                    "This command manages the Natural Language Training recording program."),
    **dict.fromkeys(("bestiary", "bestiary import", "bestiary update", "bestiary list", "bestiary delete",
                    "bestiary server", "bestiary server list", "bestiary server remove"),
                    "This command manages external bestiaries imported from Bestiary Builder or CritterDB."),
    "techo": "Timed message deletion is outside the simulator scope. Use !echo to send the text.",
}

PARTIAL_GAPS = {}

MISSING_NOTES = {
    "tome editor": "Edit local tomes in Spell Tome. Chat-based editor grants are unavailable.",
    "madd": "The local SRD monster catalog is available through !i madd.",
}


def coverage(path, kind):
    if kind == "prefix" and path in OUT_OF_SCOPE:
        return "out_of_scope", OUT_OF_SCOPE[path]
    if kind == "slash" and path.startswith("lookup ") and path[7:] in EXCLUDED_LOOKUPS:
        return "out_of_scope", EXCLUDED_LOOKUPS[path[7:]]
    if kind != "prefix":
        return "missing", MISSING_NOTES.get(path, "The simulator accepts text commands through its chat composer.")
    if path in LOCAL_BEHAVIOR:
        return ("partial" if path in PARTIAL_GAPS else "implemented"), LOCAL_BEHAVIOR[path]
    if path in MISSING_NOTES:
        return "missing", MISSING_NOTES[path]
    return "missing", "This upstream command has no local route."


def ancestry(command):
    while command is not None:
        yield command
        command = getattr(command, "parent", None)


def prefix_forms(command):
    paths = [[node.name, *node.aliases] for node in reversed(list(ancestry(command)))]
    return sorted({" ".join(tokens) for tokens in itertools.product(*paths)}, key=lambda form: (form.casefold(), form))


def local_forms(status, invocations):
    if status in {"missing", "out_of_scope"}:
        return []
    return invocations


def command_record(command, kind, area, source, cog):
    path = command.qualified_name
    parent_chain = list(ancestry(command))
    callback = command.callback
    try:
        filename = Path(inspect.getsourcefile(callback)).resolve().relative_to(source).as_posix()
        line = inspect.getsourcelines(callback)[1]
    except (TypeError, OSError, ValueError):
        filename, line = "utils/help.py", 259

    if kind == "prefix":
        help_text = command.help
        summary = command.short_doc
        signature = f"{path} {command.signature}".strip()
        aliases = list(command.aliases)
        invocations = prefix_forms(command)
        is_group = hasattr(command, "commands")
    else:
        description = getattr(command, "description", None)
        help_text = description or inspect.getdoc(callback)
        summary = (help_text or "").splitlines()[0] if help_text else ""
        body = getattr(command, "body", None)
        opts = (option for option in getattr(body, "options", ()) if option.type.value > 2)
        signature = " ".join([path, *(f"<{option.name}>" if option.required else f"[{option.name}]"
                                       for option in opts)])
        aliases = []
        invocations = [path]
        is_group = bool(getattr(command, "children", None))

    status, note = coverage(path, kind)
    return {
        "path": path,
        "kind": kind,
        "area": area,
        "cog": cog,
        "aliases": aliases,
        "invocations": invocations,
        "localInvocations": local_forms(status, invocations),
        "signature": signature,
        "summary": summary or "",
        "help": help_text or "",
        "source": filename,
        "line": line,
        "hidden": any(getattr(item, "hidden", False) for item in parent_chain),
        "group": is_group,
        "status": status,
        "note": note,
        **({"gaps": PARTIAL_GAPS[path]} if status == "partial" else {}),
    }


def walk_prefix(command):
    yield command
    if hasattr(command, "walk_commands"):
        yield from command.walk_commands()


def walk_application(command):
    yield command
    for child in getattr(command, "children", {}).values():
        yield from walk_application(child)


def make_inventory(source):
    if set(PARTIAL_GAPS) - LOCAL_BEHAVIOR.keys() or any(not gap.strip() for gap in PARTIAL_GAPS.values()):
        raise ValueError("Each Partial command must have a concrete missing-capability description.")
    sys.path.insert(0, str(source))
    os.environ["TESTING"] = "1"
    os.environ["NO_DICECLOUD"] = "1"
    os.environ["NO_DICECLOUDV2"] = "1"
    # Avrae initializes these models before loading cogs. Importing dbot
    # itself connects to production integrations, so use its COGS declaration.
    import cogs5e.models.automation  # noqa: F401
    import disnake
    from disnake.ext import commands
    from utils.help import help_command

    entries = []
    modules = []
    for cls in get_cogs(source, commands.Cog):
        modules.append(cls.__name__)
        area = AREAS.get(cls.__name__, cls.__name__)
        for parent in cls.__cog_commands__:
            if parent.parent is None:
                entries.extend(command_record(command, "prefix", area, source, cls.__cog_name__)
                               for command in walk_prefix(parent))

        for parent in cls.__cog_app_commands__:
            if getattr(parent, "parent", None) is not None:
                continue
            kinds = (
                (commands.InvokableSlashCommand, "slash"),
                (commands.InvokableMessageCommand, "message"),
                (commands.InvokableUserCommand, "user"),
            )
            kind = next(k for t, k in kinds if isinstance(parent, t))
            entries.extend(command_record(command, kind, area, source, cls.__cog_name__)
                           for command in walk_application(parent))

    intent = disnake.Intents.none()
    intent.message_content = True
    # Registers the injected help command without connecting to a gateway.
    bot = commands.Bot(command_prefix="!", help_command=help_command, intents=intent)
    entries.append(command_record(bot.get_command("help"), "prefix", "Help and tutorials", source, "Tutorials"))
    entries.sort(key=lambda row: (row["kind"], row["path"].casefold()))
    if len(entries) != len({(row["kind"], row["path"]) for row in entries}):
        raise RuntimeError("Duplicate command identities in registry")
    registered = {row["path"] for row in entries if row["kind"] == "prefix"}
    if unknown := (LOCAL_BEHAVIOR.keys() | OUT_OF_SCOPE.keys()) - registered:
        raise RuntimeError(f"Coverage entries missing from the upstream registry: {sorted(unknown)}")
    commit = subprocess.check_output(["git", "-C", str(source), "rev-parse", "HEAD"], text=True).strip()
    return {
        "version": 1,
        "commit": commit,
        "avraeVersion": AVRAE_RELEASES.get(commit),
        "modules": sorted(modules),
        "commands": entries,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="Path to the pinned Avrae checkout")
    parser.add_argument("output", type=Path, help="Output inventory JSON")
    arguments = parser.parse_args()
    inventory = make_inventory(arguments.source.resolve())
    arguments.output.write_text(json.dumps(inventory, ensure_ascii=False, indent=2) + "\n")
    print(Counter((row["kind"], row["status"]) for row in inventory["commands"]))
