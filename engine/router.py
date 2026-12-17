"""Local command routing through pinned Avrae callbacks and combat models."""

from asyncio import sleep
from copy import deepcopy
from datetime import timedelta
from itertools import islice
from time import monotonic

import disnake

from engine import DiceMismatch, _Dice
from chooser import Chooser, dice_scope
from native_dispatch import PlaytestBot, message_prefix
from initiative_routes import initiative
from sheet_routes import action, resources, spellbook
from initiative_parity import refresh_effect_card
from initiative_health import capture_player_health, effect_button_targets, save_player_health
from character_creation_reference import lookup_character_creation_reference
from conditions import lookup_condition
from local_tomes import group_name, manage_tomes
from monster_favorites import finish_monster_adds, show_monster_favorites
from localstate import (SERVER_SELECTORS, SERVER_SWITCHES, LocalCharacter, LocalContext, LocalEvaluator, Runtime,
                        records, require_dragonspeaker, valid_command_prefix)
from stat_settings import stat_settings_edit
from server_settings_menu import LOOKUP_FLAGS, interact_server_settings, open_server_settings
from settings_menu import interact_settings, open_settings
from srd import attack_srd_monster, cast_srd_monster, include_combat_defaults, lookup_srd_monster, roll_srd_monster
from aliasing import helpers
from aliasing.evaluators import ExecutionScope
from cogs5e.initiative import CombatantGroup
from cogs5e.initiative.combatant import PlayerCombatant
from cogs5e.models.embeds import EmbedPaginator, EmbedWithAuthor
from cogs5e.models.errors import InvalidArgument, NoCharacter
from cogs5e.utils import actionutils
from character_commands import (
    capture_automation_sheets, capture_automation_slots, catalog_spell, catalog_version, leading_word,
    local_character_command, local_sheet_view, local_spells, native_confirmation, offer_character_copy,
    respond_character_copy, save_automation_slots, script_sheet_changes, validate_portrait_url,
)
from command_help import command_inventory, send_command_help
from customization_local import (
    SCRIPT_COMMANDS, VARIABLE_COMMANDS, evaluate_preview, manage_scripts, manage_variables, multiline_commands,
)
from disnake.ext.commands.view import StringView
from gamedata import compendium, Spell
from gamedata.lookuputils import get_version_from_string
from utils.argparser import argparse, argsplit
from utils.functions import confirm, get_positivity, search
from utils.settings.character import CHARACTER_SETTINGS


_RETIRED_GENERATORS = {"randchar", "randname", "name"}


def _command_body(ctx, text):
    prefix = message_prefix(ctx, text)
    return text[len(prefix):] if text.startswith(prefix) else None


async def active_character(ctx):
    try:
        return await ctx.get_character()
    except NoCharacter:
        return None


def component_id(actor, effect, index):
    return f"ie:{actor.id}:{effect.id}:{index}"


def buttons(actor):
    return [{"id": component_id(actor, effect, index), "label": button.label}
            for effect in actor.get_effects()
            for index, button in enumerate(effect.buttons)]


def combat_state(ctx):
    combat = ctx.combat
    if combat is None:
        return {"active": False, "round": 0, "combatants": [], "metadata": {}}
    current = combat.current_combatant
    active_in_group = current.get_combatants() if hasattr(current, "get_combatants") else []
    combatants = []
    for actor in combat.get_combatants():
        character = actor.character if isinstance(actor, PlayerCombatant) else None
        details = actor.to_dict()
        details["stats"] = actor.stats.to_dict()
        details["spellbook"] = actor.spellbook.to_dict()
        if character is not None:
            details["character"] = character.to_dict()
        combatants.append({
            "id": actor.id, "name": actor.name, "hp": actor.hp, "maxHp": actor.max_hp, "tempHp": actor.temp_hp,
            "initiative": actor.init, "ac": actor.ac, "baseAc": actor.base_ac, "note": actor.notes or "",
            "isHidden": actor.is_private, "active": actor is current or actor in active_in_group,
            "effects": [effect.name for effect in actor.get_effects()],
            "actions": [attack.name for attack in actor.attacks], "levelOneSlots": actor.spellbook.get_slots(1),
            "characterId": character.upstream if character is not None else None,
            "controllerId": str(actor.controller_id), "details": details, "components": buttons(actor),
        })
    return {"active": True, "round": combat.round_num, "turn": combat.turn_num,
            "name": combat.options.name, "combatants": combatants, "metadata": combat.metadata}


class Router:
    def __init__(self):
        self.started = monotonic()
        self.runtime = Runtime()
        self.chooser = Chooser()
        self.progress = None
        self.bot = PlaytestBot(self.adapters())

    def context(self, payload):
        ctx = LocalContext(self.runtime, payload.get("context", {}), payload.get("workspace", {}))
        self.runtime.load_context(ctx)

        async def choose(items, name, key, kind, **kwargs):
            return await self.choose(ctx, items, name, key, kind, **kwargs)

        async def confirm_change(query, **kwargs):
            include_combat_defaults(ctx.combat)
            return await self.chooser.choose(ctx, [True, False], label=lambda accepted: "Yes" if accepted else "No",
                                             kind="confirmation", query=query, **kwargs)

        ctx.choose = choose
        ctx.confirm = confirm_change
        return ctx

    def result(self, ctx, *, rolls=None, ok=True):
        include_combat_defaults(ctx.combat)
        result = {"ok": ok, "messages": ctx.messages, "state": combat_state(ctx), "runtime": self.runtime.export(ctx)}
        if rolls is not None:
            result["rolls"] = rolls
        if ctx.active_character_change is not None:
            result["activeCharacterChange"] = ctx.active_character_change
            ctx.active_character_change = None
        if ctx.scoped_character_changes:
            result["scopedCharacterChanges"] = ctx.scoped_character_changes.copy()
            ctx.scoped_character_changes.clear()
        if ctx.initial_characters:
            result["initialCharacters"] = ctx.initial_characters
            ctx.initial_characters = {}
        if ctx.character_health_updates:
            result["characterHealthUpdates"] = list(ctx.character_health_updates.values())
            ctx.character_health_updates.clear()
        if ctx.character_copies:
            result["characterCopies"] = ctx.character_copies.copy()
            ctx.character_copies.clear()
        if ctx.replay_stop:
            result["replayStop"] = ctx.replay_stop
        if ctx.character_deletes:
            result["characterDeletes"] = ctx.character_deletes.copy()
            ctx.character_deletes.clear()
        if ctx.script_updates:
            result["scriptUpdates"] = list(ctx.script_updates.values())
            ctx.script_updates.clear()
        if ctx.script_deletes:
            result["scriptDeletes"] = sorted(ctx.script_deletes)
            ctx.script_deletes.clear()
        return result

    async def execute(self, payload):
        ctx = self.context(payload)
        ctx.scenario_replay = bool(ctx.character_scope and payload.get("scenarioReplay") is True)
        text = str(payload.get("text", "")).strip()
        component = self.chooser.text_choice(ctx, text)
        if not component:
            prompt = self.chooser.private_prompt(ctx, payload.get("selectionOrigin"))
            if prompt:
                component = self.chooser.text_choice(ctx, text, prompt)
        if component:
            return await self.resolve_choice(ctx, payload, component)

        async def command():
            if len(text) > 16384:
                raise InvalidArgument("This local command exceeds 16,384 characters.")
            ok = await self.dispatch(ctx, text)
            if ctx.pending_counter_overrides and not ctx.replay_stop:
                dice.check()
                await ctx.confirm_counter_changes()
            return ok

        # Older recordings may include die faces for ordinary messages and retired generators.
        faces = payload.get("faces")
        ctx.legacy_replay_faces = bool(ctx.scenario_replay and faces and payload.get("currentDice") is not True)
        if faces:
            command_text = _command_body(ctx, text)
            if command_text is None or leading_word(command_text)[0].casefold() in _RETIRED_GENERATORS | {"tutorial"}:
                faces = None
        dice = _Dice(faces, self.runtime.rng)
        return self.choice_result(await self.chooser.start(ctx, dice, command))

    def choice_result(self, response):
        if not response.prompt:
            finish_monster_adds(response.ctx, valid_dice=not response.dice_mismatch)
        result = self.result(response.ctx, rolls=response.rolls, ok=response.ok)
        result["messages"] = response.messages
        if response.dice_mismatch:
            result["diceMismatch"] = response.dice_mismatch
            result.pop("characterHealthUpdates", None)
            result.pop("characterDeletes", None)
        if response.prompt:
            result["selection"] = {"id": response.prompt, "status": "pending"}
        return result

    def adapters(self):
        """Bind simulator services once, before Disnake resolves user input."""
        def simple(callback):
            return lambda request, raw: callback(request.local, raw)

        def family(callback):
            return lambda request, raw: callback(self, request.local, request.command.qualified_name, raw)

        def scoped(callback):
            return lambda request, raw: callback(request.local, request.command.qualified_name, raw)

        return {
            **dict.fromkeys(SCRIPT_COMMANDS, family(manage_scripts)),
            **dict.fromkeys(VARIABLE_COMMANDS, family(manage_variables)),
            **dict.fromkeys(("action", "check", "save", "cast"), family(action)),
            **dict.fromkeys(("game", "customcounter"), family(resources)),
            **dict.fromkeys(("sheet", "desc", "portrait", "import", "update"), scoped(local_sheet_view)),
            **dict.fromkeys(("test", "tembed"), family(evaluate_preview)),
            **dict.fromkeys(("moncheck", "monsave"), family(roll_srd_monster)),
            **dict.fromkeys(("ping", "about"), scoped(self.diagnostics)),
            "init": family(initiative),
            "character": family(local_character_command),
            "transferchar": simple(offer_character_copy),
            "spellbook": family(spellbook),
            "tome": scoped(manage_tomes),
            "multiline": self.multiline,
            "moncast": self.monster_action,
            "monattack": self.monster_action,
            "mfav": lambda request, raw: show_monster_favorites(request.local),
            "monster": simple(lookup_srd_monster),
            "spell": simple(self.lookup_spell),
            "condition": simple(lookup_condition),
            "background": simple(lookup_character_creation_reference),
            "prefix": simple(self.server_prefix),
            "csettings": simple(self.character_settings),
            "server_settings": lambda request, raw: self.server_settings(
                request.local, raw, legacy_write=request.invoked_with.casefold() == "servsettings"),
            "lookup_settings": simple(self.lookup_settings),
            "avatar": simple(self.player_avatar),
            "commandstats": simple(self.command_stats),
            "help": simple(self.help),
        }

    async def monster_action(self, request, raw):
        ctx = request.local
        path = request.command.qualified_name
        if path == "moncast":
            targets = await cast_srd_monster(self, ctx, raw)
        else:
            targets = await attack_srd_monster(self, ctx, raw, list_only=path == "monattack list")
        self.append_buttons(ctx, *targets)

    async def dispatch(self, ctx, text, depth=0):
        if depth > 8:
            raise InvalidArgument("Local alias expansion exceeded eight commands.")
        return await self.bot.process_local(ctx, text, depth, self.alias)

    async def multiline(self, request, raw):
        ctx, depth, command = request.local, request.depth, request.invoked_with
        if not raw:
            raise InvalidArgument(f"Enter commands to run after `{ctx.prefix}{command}`.")
        ok = True
        for index, line in enumerate(islice(multiline_commands(ctx, raw), 20)):
            if index:
                if self.progress is not None:
                    self.progress(ctx)
                await sleep(1)
            try:
                ok = await self.dispatch(ctx, line, depth + 1) and ok
                if ctx.replay_stop:
                    return False
            except DiceMismatch:
                raise
            except Exception as error:
                ok = False
                await ctx.send(str(error) or type(error).__name__)
        return ok

    async def alias(self, ctx, name, raw, depth):
        command = name.casefold()
        if depth and ctx.legacy_replay_faces and command in _RETIRED_GENERATORS:
            # A legacy alias or multiline step stored all its dice in one list. No
            # safe offset identifies which faces belong to this retired command.
            ctx.replay_stop = (f"`{ctx.prefix}{name}` is no longer supported and this older recording may mix "
                               "its dice with other commands. Remove the retired call and review or clear this step’s dice.")
            await ctx.send(ctx.replay_stop)
            return False
        if command in _RETIRED_GENERATORS or command in {"item", "pack", "feat", "class", "classfeat",
                                                           "rule", "reference", "playertoken", "tutorial"}:
            await ctx.send(f"`{ctx.prefix}{name}` is out of scope for the simulator.")
            return False
        item = ctx.script("alias", name)
        if item is None:
            await ctx.send(f'The local simulator has no command named `{ctx.prefix}{name}`. Try `{ctx.prefix}help`.')
            return False
        try:
            ctx.view = StringView(raw)
            code = str(item.get("code", "")).removeprefix("!")
            expanded = await helpers.handle_alias_arguments(code, ctx)
            scope = ExecutionScope.SERVER_ALIAS if item.get("scope") == "server" else ExecutionScope.PERSONAL_ALIAS
            expanded = await self.evaluate(ctx, expanded, scope)
            if expanded.strip() in {"", ctx.prefix}:
                return True
            return await self.dispatch(ctx, expanded, depth + 1)
        except DiceMismatch:
            raise
        except Exception as error:
            await ctx.send_dm(f"Alias `{ctx.prefix}{name}` raised {type(error).__name__}:\n{error}")
            if ctx.guild:
                await ctx.send(f"Alias `{ctx.prefix}{name}` stopped. Details were sent to your local DM.")
            return False

    @staticmethod
    async def evaluate(ctx, code, scope):
        character = await active_character(ctx)
        is_alias = scope in {ExecutionScope.PERSONAL_ALIAS, ExecutionScope.SERVER_ALIAS}
        if character is not None and scope == ExecutionScope.COMMAND_TEST:
            # Preview the character API on a copy so a later real alias cannot
            # accidentally persist resource edits made by a test expression.
            character = LocalCharacter.from_dict(deepcopy(character.to_dict()))
        evaluator = await LocalEvaluator.configure(ctx, character)
        try:
            with script_sheet_changes(ctx, character if is_alias else None):
                return evaluator.transformed_str(code, execution_scope=scope)
        finally:
            evaluator.save_local()
            await helpers.send_warnings(ctx, evaluator.warnings)

    async def parse_snippets(self, ctx, arguments, character=None, statblock=None, base_args=None, **_):
        args = argsplit(arguments) if isinstance(arguments, str) else list(arguments)
        if not args:
            return []
        evaluator = await LocalEvaluator.configure(ctx, character or statblock)
        prepared = []
        try:
            with script_sheet_changes(ctx, character):
                for arg in args:
                    item = ctx.script("snippet", arg)
                    if item:
                        code = str(item.get("code", "")).replace("&ARGS&", str((base_args or []) + args))
                        scope = ExecutionScope.SERVER_SNIPPET if item.get("scope") == "server" else ExecutionScope.PERSONAL_SNIPPET
                        prepared.extend(argsplit(evaluator.transformed_str(code, execution_scope=scope)))
                    else:
                        prepared.append(evaluator.transformed_str(arg, execution_scope=ExecutionScope.PERSONAL_SNIPPET))
        finally:
            evaluator.save_local()
        return prepared

    async def player_avatar(self, ctx, raw):
        players = records(ctx.workspace, "users")
        if not raw:
            player = players.get(ctx.user_key, {"name": ctx.author.display_name})
        else:
            name = " ".join(argsplit(raw))
            player = players.get(name.removeprefix("@"))
            if player is None:
                player = await self.choose(ctx, players.values(), name.removeprefix("@"),
                                           lambda row: row.get("name", "Player"), "local player", fuzzy=False,
                                           label=lambda row: f"{row.get('name', 'Player')} · {row['id']}")
        name = player.get("name", "Player")
        value = player.get("avatarUrl")
        if not isinstance(value, str) or not value:
            return await ctx.send(f"{name} is using the default avatar.")
        try:
            url = validate_portrait_url(value)
        except InvalidArgument:
            return await ctx.send(f"{name}'s saved avatar URL is unavailable.")
        # Discord previews the avatar link; Playtest uses an explicit image embed.
        embed = disnake.Embed(title=f"{name}'s avatar", url=url)
        embed.set_image(url=url)
        await ctx.send(embed=embed)

    async def command_stats(self, ctx, raw):
        try:
            limit = int(raw or "20")
        except ValueError:
            raise InvalidArgument(f"Use `{ctx.prefix}commandstats [limit]` with a whole number.") from None
        counts = self.runtime.command_counts[ctx.conversation]
        # Match the native top/bottom ordering; a zero limit shows all entries.
        ranked = counts.most_common(limit) if limit > 0 else counts.most_common()[limit:]
        width = max((len(path) for path, _ in ranked), default=0)
        rows = [f"{path:<{width}}: {count}" for path, count in ranked]
        output = "\n".join([*rows, f"{sum(counts.values())} total"])
        await ctx.send(f"Built-in commands in this conversation for the current browser session.\n```\n{output}\n```")

    async def diagnostics(self, ctx, command, raw):
        if raw:
            raise InvalidArgument(f"Use `{ctx.prefix}{command}` without arguments.")
        if command == "ping":
            await ctx.send("Pong.")
            ctx.messages[-1]["localWorkerPong"] = True
            return

        inventory = command_inventory()
        linked = "https://github.com/avrae/avrae/tree/" + inventory["commit"]
        version = inventory.get("avraeVersion") or "Pinned build"
        embed = disnake.Embed(title="Avrae Simulator", description=(
            "Avrae runs in a browser worker using an offline 2014 rules catalog. No live Discord connection."
        ))
        embed.add_field(name="Bundled Avrae", value=f"[{version} · `{inventory['commit'][:8]}`]({linked})", inline=False)
        embed.add_field(name="Worker uptime", value=str(timedelta(seconds=int(monotonic() - self.started))))
        counts = []
        for key, label in (("servers", "server"), ("users", "player"), ("characters", "character")):
            count = len(ctx.workspace.get(key) or [])
            counts.append(f"{count} {label}{'' if count == 1 else 's'}")
        embed.add_field(name="Local workspace", value=" · ".join(counts))
        await ctx.send(embed=embed)

    @staticmethod
    def append_buttons(ctx, *actors):
        # A target can be named more than once for multiple hits. Its controls
        # should still appear only once on this reply.
        unique = dict.fromkeys(actor for actor in actors if hasattr(actor, "get_effects"))
        controls = [button for actor in unique for button in buttons(actor)]
        if ctx.messages and controls:
            ctx.messages[-1]["components"] = controls

    async def choose(self, ctx, items, name, key, kind, *, label=None, fuzzy=True, missing=None, private=False, **options):
        items = list(items)
        exact = [item for item in items if name.casefold() == key(item).casefold()]
        matches = exact or [item for item in items if name.casefold() in key(item).casefold()]
        if not matches and fuzzy:
            found, single = search(items, name, key)
            matches = [found] if single else found
        if len(matches) == 1:
            return matches[0]
        if not matches:
            raise InvalidArgument(missing or f"No local {kind} matched {name!r}.")
        include_combat_defaults(ctx.combat)
        return await self.chooser.choose(ctx, matches, label=label or key, kind=kind, query=name,
                                         private=private, **options)

    async def choose_spell(self, ctx, name, *, known=None, version=None, known_error=None):
        if not name.strip():
            raise InvalidArgument("Enter a spell name or part of its name.")
        candidates = local_spells(ctx)
        exact_name = name.casefold()
        if not any(row["data"]["name"].casefold() == exact_name for row in candidates) and any(
            group_name(row) and str(row["data"].get("name") or "").casefold() == exact_name
            for row in ctx.workspace.get("spells", []) if isinstance(row, dict) and isinstance(row.get("data"), dict)
        ):
            raise InvalidArgument(f"No local spell matched {name!r} in the active tome or shared catalog.")
        if version is not None:
            candidates = [record for record in candidates if catalog_version(record) == version]
        if known is not None:
            candidates = [record for record in candidates if record["data"]["name"] in known]
            if not candidates:
                raise InvalidArgument(known_error or f"No matching spells found in your spellbook. Use `{ctx.prefix}spellbook` or cast with `-i`.")

        def label(record):
            item = record["data"]
            level = item["level"]
            source = group_name(record) or item.get("source") or record.get("source") or item.get("rulesVersion")
            qualifier = f" · {source}" if source else ""
            return f'{item["name"]} · {f"level {level}" if level else "cantrip"}{qualifier}'

        record = await self.choose(ctx, candidates, name, lambda item: item["data"]["name"], "spell", label=label,
                                   missing=known_error if known is not None else None)
        return catalog_spell(record)

    async def lookup_spell(self, ctx, name):
        version, name = get_version_from_string(name)
        spell = await self.choose_spell(ctx, name.strip(' "'), version=version)
        school = spell.get_school().lower()
        school_level = f"{spell.get_level()} {school}" if spell.level else f"{school} cantrip"
        spell_classes = ", ".join([*spell.classes, *spell.subclasses])
        classes = f" ({spell_classes})" if spell_classes else ""
        embed = EmbedWithAuthor(ctx, title=spell.name, description=f"*{school_level}.{classes}*")
        time = f"{spell.time} (ritual)" if spell.ritual else spell.time
        embed.add_field(name="Meta", value=f"**Casting Time**: {time}\n**Range**: {spell.range}\n"
                        f"**Components**: {spell.components}\n**Duration**: {spell.duration}")
        pages = EmbedPaginator(embed)
        if spell.description:
            pages.add_field("Description", spell.description)
        if spell.higherlevels:
            pages.add_field("At Higher Levels", spell.higherlevels)
        pages.set_footer(value="Local spell tome" if spell.homebrew else spell.source)
        embeds = pages.embeds
        if spell.image:
            embeds[0].set_thumbnail(url=spell.image)
        destination = ctx.author if ctx.guild and (await ctx.get_server_settings()).lookup_pm_result else ctx
        for page in embeds:
            await destination.send(embed=page)

    async def find_actor(self, ctx, combat, name, *, groups=True):
        name = name.strip()
        if not name:
            raise InvalidArgument("Supply a combatant name.")
        actors = combat.get_combatants(groups=groups)
        actor_id = name.casefold()
        by_id = next((actor for actor in actors if actor.id.casefold() == actor_id), None)
        if by_id is not None:
            return by_id
        # Follow Avrae's ranked combatant search, including fuzzy candidates
        # alongside ambiguous partial names. Never auto-pick from multiple matches.
        matches, single = search(actors, name, lambda actor: actor.name)
        if single:
            return matches
        if not matches:
            raise InvalidArgument(f"No local target matched {name!r}.")
        include_combat_defaults(ctx.combat)
        return await self.chooser.choose(ctx, matches, kind="target", query=name,
                                         label=lambda actor: f"{actor.name} · initiative {actor.init}")

    async def find_targets(self, ctx, args):
        targets = []
        for token in args.get("t"):
            name, separator, flags = token.partition("|")
            selected = await self.find_actor(ctx, ctx.combat, name)
            matched = selected.get_combatants() if isinstance(selected, CombatantGroup) else [selected]
            if separator:
                per_target = argparse(flags)
                for actor in matched:
                    args.add_context(actor, per_target)
            targets.extend(matched)
        ctx.nlp_targets = targets
        return targets

    @staticmethod
    def attack_label(attack):
        effect = getattr(attack, "__run_automation_kwargs__", {}).get("ieffect")
        if effect is None:
            return attack.name
        parent = effect.get_parent_effect()
        source = f" · {parent.combatant.name}" if parent and parent.combatant else ""
        return f"{attack.name} · {effect.name}{source}"

    async def resolve_choice(self, viewer, payload, component):
        source = payload.get("selectionOrigin")
        _, prompt_id, _ = component.split(":", 2)
        prompt = self.chooser.private_prompt(viewer, source, prompt_id)
        ctx = self.context({**payload, "context": source}) if prompt else viewer
        selected = await self.chooser.respond(ctx, component, payload.get("faces"), from_dm=prompt is not None)
        result = self.choice_result(selected)
        if not selected.ok and ctx is not selected.ctx:
            result["state"] = combat_state(ctx)
        if prompt:
            result["originContext"] = {"serverId": ctx.server_key, "channelId": ctx.channel_key, "userId": ctx.user_key}
            if selected.ok:
                choice = component.rsplit(":", 1)[1]
                if choice in ("next", "prev"):
                    label = "Next choices" if choice == "next" else "Previous choices"
                elif choice.isdecimal() and int(choice) < len(prompt.labels):
                    label = f"{int(choice) + 1}. {prompt.labels[int(choice)]}"
                else:
                    label = None
                if label:
                    result["privateChoice"] = {"componentId": component, "text": label}
        return result

    async def interact(self, payload):
        ctx = self.context(payload)
        component_id = payload["componentId"]
        if component_id.startswith("choose:"):
            return await self.resolve_choice(ctx, payload, component_id)
        dice = _Dice(payload.get("faces"), self.runtime.rng)
        refresh = None
        try:
            if component_id.startswith("tc:"):
                dice.check()
                await respond_character_copy(ctx, component_id)
                return self.result(ctx, rolls=dice.rolled)
            if component_id.startswith("cs:"):
                dice.check()
                await interact_settings(ctx, component_id, payload.get("values", []))
                return self.result(ctx, rolls=dice.rolled)
            if component_id.startswith("ss:"):
                dice.check()
                await interact_server_settings(ctx, component_id, payload.get("values", []))
                return self.result(ctx, rolls=dice.rolled)
            tag, actor_id, effect_id, index = component_id.split(":")
            if tag != "ie":
                raise InvalidArgument("This initiative component is unavailable.")
            if not ctx.combat:
                refresh = {"mode": "all"}
                raise InvalidArgument("This channel is no longer in initiative.")
            actor = ctx.combat.combatant_by_id(actor_id)
            if actor is None:
                refresh = {"mode": "actor", "actorId": actor_id}
                raise InvalidArgument("This combatant is no longer in the referenced initiative.")
            if ctx.author.id not in {actor.controller_id, ctx.combat.dm_id}:
                raise InvalidArgument("Only the combatant's controller and the combat DM may use this effect button.")
            effect = actor.effect_by_id(effect_id)
            button_index = int(index)
            expected_id = payload.get("effectButtonId")
            if (not effect or not 0 <= button_index < len(effect.buttons)
                    or (expected_id is not None and effect.buttons[button_index].id != expected_id)):
                refresh = refresh_effect_card(ctx, actor, payload.get("effectCardType")) or {
                    "mode": "button", "componentId": component_id,
                }
                raise InvalidArgument("This initiative effect has expired or was removed.")
            button = effect.buttons[button_index]
            targets = effect_button_targets(effect, button.automation)
            sheet, affected = capture_automation_sheets(ctx, actor, targets, ctx.combat, "use this effect")
            slots = capture_automation_slots(sheet, actor)
            embed = disnake.Embed(title=f"{actor.get_title_name()} {button.verb or f'uses {button.label}'}!")
            spell = compendium.lookup_entity(Spell.entity_type, button.granting_spell_id) if button.granting_spell_id else None
            with dice_scope(dice):
                await actionutils.run_automation(
                    ctx, embed, argparse(""), actor, button.automation, [], ctx.combat, ieffect=effect,
                    allow_caster_ieffects=False, ab_override=button.override_default_attack_bonus,
                    dc_override=button.override_default_dc, spell_override=button.override_default_casting_mod,
                    spell=spell, spell_level_override=button.granting_spell_cast_level, from_button=True,
                    original_choice=button.original_choice,
                )
                dice.check()
            for snapshot in affected.values():
                save_player_health(ctx, snapshot, promote_legacy=True)
            save_automation_slots(ctx, slots)
            await ctx.send(embed=embed)
            self.append_buttons(ctx, actor)
            refresh = refresh_effect_card(ctx, actor, payload.get("effectCardType"))
        except Exception as error:
            mismatch = dice.failure or (error if isinstance(error, DiceMismatch) else None)
            await ctx.send(str(mismatch or error) or type(error).__name__)
            result = self.result(ctx, rolls=dice.rolled, ok=False)
            if mismatch:
                result["diceMismatch"] = str(mismatch)
            if refresh is not None:
                result["effectControlRefresh"] = refresh
            return result
        if ctx.pending_counter_overrides:
            async def confirm_counters():
                await ctx.confirm_counter_changes()
                return True

            result = self.choice_result(await self.chooser.start(ctx, dice, confirm_counters))
        else:
            result = self.result(ctx, rolls=dice.rolled)
        if refresh is not None:
            result["effectControlRefresh"] = refresh
        return result

    @staticmethod
    async def character_settings(ctx, raw):
        character = await ctx.get_character()
        tokens = argsplit(raw)
        if not tokens:
            await open_settings(ctx, character)
            return
        indexes = [index for index, token in enumerate(tokens) if token.casefold() in CHARACTER_SETTINGS]
        if not indexes or indexes[0] != 0:
            raise InvalidArgument("Unknown character setting. Use `!csettings` to list them.")
        before = character.options.dict()
        replies = []
        for start, stop in zip(indexes, [*indexes[1:], len(tokens)]):
            item = CHARACTER_SETTINGS[tokens[start].casefold()]
            replies.append(item.run(ctx, character, " ".join(tokens[start + 1:stop]) or None))
        await character.commit(ctx)
        ctx.stage_sheet_settings(character, before)
        await ctx.send("\n".join(replies))

    async def server_prefix(self, ctx, raw):
        if not ctx.guild:
            raise InvalidArgument("The server prefix can only be used in a server channel.")
        current = ctx.prefix
        if not raw:
            return await ctx.send(f"My current prefix is: `{current}`. Try `{current}roll 1d20` or use `@Avrae`.")
        require_dragonspeaker(ctx, "the command prefix")
        args = argsplit(raw)
        if len(args) != 1 or not valid_command_prefix(args[0]):
            raise InvalidArgument("Use one prefix of 1–16 printable characters, without spaces or backticks.")
        value = args[0]
        warning = " A leading slash can conflict with Discord slash commands." if value.startswith("/") else ""
        with native_confirmation(ctx, self.chooser):
            accepted = await confirm(
                ctx, f"Set the prefix to `{value}` for everyone on this server?{warning} Reply yes or no."
            )
        if not accepted:
            return await ctx.send("Ok, cancelling.")
        # The chooser also invalidates the prompt if roles or server settings changed.
        if ctx.prefix != current:
            raise InvalidArgument("The prefix changed while you were confirming. Run the command again.")
        ctx.set_server_setting("command_prefix", value)
        await ctx.send(f"Prefix set to `{value}`. Use `{value}roll` now, or `@Avrae prefix !` to reset.")

    async def lookup_settings(self, ctx, raw):
        if ctx.guild is None:
            raise InvalidArgument("Lookup settings need a server channel.")
        require_dragonspeaker(ctx, "lookup settings")
        settings = await ctx.get_server_settings()
        if not raw:
            return await open_server_settings(ctx)

        action, key = leading_word(raw)
        if action.casefold() == "toggle" and key in LOOKUP_FLAGS:
            field = LOOKUP_FLAGS[key]
            ctx.set_server_setting(field, not getattr(settings, field))
            return await open_server_settings(ctx, "lookup")

        args = argparse(raw)
        usage = f"Use `{ctx.prefix}lookup_settings` or set `-req_dm_monster`, `-pm_dm`, or `-pm_result`."
        if not args or set(args) - LOOKUP_FLAGS.keys():
            raise InvalidArgument(usage)
        changes = {}
        replies = []
        for flag, field in LOOKUP_FLAGS.items():
            if flag not in args:
                continue
            enabled = get_positivity(args.last(flag, type_=lambda value: value))
            if enabled is None:
                raise InvalidArgument(f"Set `-{flag}` to on or off.")
            changes[field] = enabled
            replies.append(f"{flag} set to {enabled}!")
        ctx.set_server_settings(changes)
        await ctx.send("Lookup settings set:\n" + "\n".join(replies))

    async def server_settings(self, ctx, raw, *, legacy_write=False):
        if ctx.guild is None:
            raise InvalidArgument("Server settings need a server channel.")
        settings = await ctx.get_server_settings()
        key, value = leading_word(raw)
        key = key.casefold()
        if not key or key == "view":
            return await open_server_settings(ctx, value.casefold() or "home")
        if key == "stats":
            if value:
                if not legacy_write:
                    raise InvalidArgument(f"Edit stat rolls with `{ctx.prefix}servsettings stats`.")
                require_dragonspeaker(ctx, "stat roll settings")
                field, setting = leading_word(value)
                ctx.set_server_settings(stat_settings_edit(settings, field, setting))
            return await open_server_settings(ctx, "stats")
        if key in {"inline", "inline_enabled"}:
            raise InvalidArgument("Inline rolling is outside the simulator scope.")
        if not legacy_write:
            raise InvalidArgument(f"This view is read-only. Run `{ctx.prefix}server_settings` to view settings.")
        if key not in SERVER_SWITCHES | SERVER_SELECTORS:
            raise InvalidArgument("Use `!servsettings` to list editable local server settings.")
        if value:
            require_dragonspeaker(ctx, "server settings")
            parsed = value
            if key in SERVER_SWITCHES:
                parsed = value.casefold()
                if parsed not in {"true", "false", "on", "off", "yes", "no", "1", "0"}:
                    raise InvalidArgument(f"Set {key} to on or off.")
                parsed = parsed in {"true", "on", "yes", "1"}
            elif key == "crit_type":
                kind = type(getattr(settings, key))
                try:
                    parsed = kind(int(value))
                except ValueError:
                    options = ", ".join(str(option.value) for option in kind)
                    raise InvalidArgument(f"Set {key} to one of: {options}.") from None
            elif key == "version" and value not in {"2014", "2024"}:
                raise InvalidArgument("Version must be 2014 or 2024.")
            setattr(settings, key, parsed)
            ctx.set_server_setting(key, getattr(settings, key))
        await ctx.send(f"`{key}` = {getattr(settings, key)}")

    @staticmethod
    async def help(ctx, raw=""):
        topic = raw.strip()
        if topic == "-here":
            topic = ""
        elif topic.endswith(" -here"):
            topic = topic.removesuffix(" -here").rstrip()
        await send_command_help(ctx, topic)

    def edit(self, payload):
        ctx = self.context(payload)
        combat = ctx.combat
        if combat is None:
            raise InvalidArgument("This channel has no initiative.")
        if "metadata" in payload:
            item = payload["metadata"]
            if item["value"] is None:
                combat.metadata.pop(item["key"], None)
            else:
                combat.metadata[str(item["key"])] = str(item["value"])
            return self.result(ctx)
        actor = combat.combatant_by_id(str(payload["id"]))
        if actor is None:
            raise InvalidArgument("Combatant not found.")
        updates = payload.get("patch", {})
        accepted = {"name", "hp", "maxHp", "tempHp", "ac", "initiative", "note", "notes", "isHidden", "private"}
        values = {}
        for key, value in updates.items():
            if key not in accepted:
                continue
            if key == "name" and not str(value).strip():
                raise InvalidArgument("A combatant needs a name.")
            if key == "name":
                match = combat.get_combatant(value, strict=True)
                if match is not None and match is not actor:
                    raise InvalidArgument(f"{value!r} is already in initiative.")
            prop = {"maxHp": "max_hp", "tempHp": "temp_hp", "initiative": "init", "note": "notes",
                    "isHidden": "is_private", "private": "is_private"}.get(key, key)
            if key in {"hp", "maxHp", "tempHp", "ac", "initiative"} and value is not None:
                value = int(value)
            values[prop] = value
        changes_health = bool({"hp", "temp_hp", "max_hp"} & values.keys())
        before = capture_player_health(ctx, combat, actor) if changes_health else None
        for prop, value in values.items():
            setattr(actor, prop, value)
        save_player_health(ctx, before)
        if "initiative" in updates:
            combat.sort_combatants()
        return self.result(ctx)
