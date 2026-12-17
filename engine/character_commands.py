"""Local adapters for Avrae's character-resource commands."""

from contextlib import contextmanager
from hashlib import sha256
from json import dumps
from time import time
from types import SimpleNamespace
from urllib.parse import urlsplit
from unittest.mock import patch

import disnake
import pydantic
import yaml

from automation_common.validation.models import AttackModel
from automation_common.validation.utils import format_validation_error
from cogs5e import gametrack
from cogs5e.gametrack import GameTrack
from cogs5e.initiative.combatant import PlayerCombatant
from cogs5e.utils import actionutils
from initiative_health import (capture_sheet_health, health, player_sheet_for_encounter_edit,
                               player_sheet_for_encounter_target, save_player_health)
from cogs5e.models.character import Character
from cogs5e.models.embeds import EmbedWithCharacter
from cogs5e.models.errors import InvalidArgument
from cogs5e.models.sheet.attack import Attack, AttackList
from cogs5e.models.sheet.player import CustomCounter, DeathSaves
from command_extras import run_game_details
from counter_setup import (confirm_counter_override, counter_from_flags, counter_key, counter_label, counter_matches,
                           current_counter_values, replace_counters, stage_script_counter_definitions)
from localstate import records, spell_from
from local_tomes import visible_spells
from settings_menu import register_settings_menu, settings_menu_state
from utils.argparser import argparse, argsplit
from utils.enums import ActivationType
from utils.functions import confirm


def leading_word(raw):
    tokens = raw.strip().split(maxsplit=1)
    return (tokens[0], tokens[1] if len(tokens) == 2 else "") if tokens else ("", "")


def required_integer(value, label):
    try:
        return int(value)
    except (TypeError, ValueError):
        raise InvalidArgument(f"{label} must be a whole number.") from None


@contextmanager
def native_confirmation(ctx, chooser):
    """Supply a reply only to the local context running a native confirm call."""
    async def wait_for(event, *, check, **_):
        if event != "message":
            raise InvalidArgument("This confirmation expects a message response.")
        choice = await chooser.choose(ctx, ["yes", "no"], label=str.title, kind="confirmation")
        reply = SimpleNamespace(content=choice, author=ctx.author, channel=ctx.channel, delete=ctx.message.delete)
        if not check(reply):
            raise InvalidArgument("That confirmation belongs to a different chat context.")
        return reply

    with patch.object(ctx.bot, "wait_for", wait_for, create=True):
        yield


def rest_resources(character):
    book = character.spellbook
    return health(character), dict(book.slots), book.num_pact_slots


def stage_rest_resources(ctx, character, before):
    if ctx.character_scope:
        return
    old_health, old_slots, old_pact = before
    updates = {key: value for key, value in health(character).items() if value != old_health[key]}
    if updates:
        ctx.stage_sheet_health(**updates)
    save_spell_slot_changes(ctx, character.upstream, ctx.user_key, character.spellbook, old_slots, old_pact)


async def game_resource(router, ctx, subcommand, raw):
    cog = GameTrack(ctx.bot)
    if subcommand in {"longrest", "shortrest"}:
        rest_type = subcommand.removesuffix("rest")
        character = await ctx.get_character()
        before = rest_resources(character)
        before_counters = current_counter_values(character)
        await cog._rest(ctx, rest_type, *argsplit(raw))
        stage_rest_resources(ctx, character, before)
        ctx.stage_sheet_counter_values(character, before_counters)
    elif subcommand in {"hp", "hp max", "hp set", "hp mod"}:
        if subcommand == "hp" and not raw:
            return await GameTrack.game_hp.callback(cog, ctx, hp=None)
        character = await ctx.get_character()
        before_temp = character.temp_hp
        before_counters = current_counter_values(character)
        before_death_saves = character.death_saves.to_dict()
        if subcommand == "hp max":
            await GameTrack.game_hp_max.callback(cog, ctx)
        elif subcommand == "hp set":
            if not raw:
                raise InvalidArgument("Give an HP value or dice expression after `set`.")
            await GameTrack.game_hp_set.callback(cog, ctx, hp=raw)
        else:
            if not raw:
                raise InvalidArgument("Give an HP modifier or dice expression after `mod`.")
            await GameTrack.game_hp.callback(cog, ctx, hp=raw)
        fields = {"hp": character.hp}
        if character.temp_hp != before_temp:
            fields["tempHp"] = character.temp_hp
        after_death_saves = character.death_saves.to_dict()
        if after_death_saves != before_death_saves:
            fields["deathSaves"] = after_death_saves
        ctx.stage_sheet_health(**fields)
        ctx.stage_sheet_counter_values(character, before_counters)
    elif subcommand == "thp":
        await GameTrack.game_thp.callback(cog, ctx, thp=raw or None)
        if raw:
            character = await ctx.get_character()
            ctx.stage_sheet_health(tempHp=character.temp_hp)
    elif subcommand == "spellslot":
        await spell_slots(ctx, raw, cog)
    elif not await run_game_details(router, ctx, subcommand, raw):
        raise InvalidArgument(f"Use `{ctx.prefix}help game` for character resources or `{ctx.prefix}cc` for counters.")


def validate_portrait_url(value):
    try:
        url = urlsplit(value)
        if (url.scheme in {"http", "https"} and url.hostname and url.username is None and url.password is None
                and (url.port is None or 1 <= url.port <= 65535)
                and not any(c.isspace() or ord(c) < 32 or ord(c) == 127 for c in value) and "\\" not in value):
            return value
    except ValueError:
        pass
    raise InvalidArgument("Enter an HTTP or HTTPS image URL without credentials or spaces.")


async def local_sheet_view(ctx, path, raw):
    """Render a local sheet without contacting a sheet provider."""
    if path == "import":
        await ctx.send("This simulator doesn't support importing external sheets. Manage your local sheets in **Characters**.")
        ctx.messages[-1]["openCharacters"] = True
        return
    character = await ctx.get_character()
    if path == "update":
        # Confirmation only. Do not refresh a provider, commit, or change sheet resources.
        return await ctx.send(f"Updated and saved data for {character.name}!")
    command, _, operation = path.partition(" ")
    if command in {"desc", "portrait"} and (operation or raw):
        is_desc = command == "desc"
        label, arg = ("Description", "description") if is_desc else ("Portrait", "url")
        field, key = ("desc", "descriptionOverride") if is_desc else ("image", "portraitOverride")
        if operation == "update" and raw:
            value = raw if is_desc else validate_portrait_url(raw)
            setattr(character.overrides, field, value)
            ctx.stage_sheet_health(**{key: value})
            return await ctx.send(f"{label} updated!")
        if operation == "remove" and not raw:
            setattr(character.overrides, field, None)
            ctx.stage_sheet_health(**{key: None})
            return await ctx.send(f"{label} override removed!")
        raise InvalidArgument(f"Use `{ctx.prefix}{command} update <{arg}>` or `{ctx.prefix}{command} remove`.")
    if command == "sheet":
        embed = character.get_sheet_embed()
        # The local authored copy has no external import to refresh with !update.
        embed.remove_footer()
        for index, field in enumerate(embed.fields):
            if field.name == "Currency":
                counts = "\n".join(f"{value:,} {coin}" for coin, value in character.coinpurse.to_dict().items())
                embed.set_field_at(index, name=field.name, value=counts, inline=field.inline)
    elif command == "desc":
        embed = EmbedWithCharacter(character, name=False)
        embed.title = character.name
        description = character.description or ""
        embed.description = description[:2044] + "..." if len(description) > 2048 else (
            description if len(description) >= 2 else "No description available."
        )
    else:
        if not character.image:
            return await ctx.send("No image available.")
        embed = disnake.Embed(title=character.name, colour=character.get_color())
        embed.set_image(url=character.image)
    return await ctx.send(embed=embed)


async def local_character_command(router, ctx, path, raw):
    """Manage sheets already owned by this persona."""
    name = " ".join(argsplit(raw))
    owned = [row for row in records(ctx.workspace, "characters").values() if row.get("ownerId") == ctx.user_key]
    owned_by_id = {row["id"]: row for row in owned}
    supplied = ctx.local.get("characterBindings")
    bindings = {scope: char_id if char_id in owned_by_id else None for scope, char_id in
                (supplied if isinstance(supplied, dict) else
                 {"global": ctx.local.get("characterId")}).items() if scope in {"global", "server", "channel"}}

    def apply_bindings():
        current_id = next((bindings[scope] for scope in ("channel", "server", "global") if bindings.get(scope)), None)
        ctx.local.update(characterId=current_id, characterBindings=bindings)
        return owned_by_id.get(current_id)

    def active_status(current, show_bindings=False):
        if current:
            message = f"Current active character: {current['name']}."
        else:
            message = f"No active character. Use `{ctx.prefix}character list` to see your sheets."
        if show_bindings and (bindings.get("server") or bindings.get("channel")):
            message += "\n" + "\n".join(
                f"{scope.capitalize()}: {owned_by_id[bindings[scope]]['name']}"
                for scope in ("channel", "server", "global") if bindings.get(scope)
            )
        return message

    current = owned_by_id.get(ctx.local.get("characterId"))
    if path == "character list":
        lines = ([f"Active Character: {current['name']}"] if current else [])
        lines += [row["name"] for row in sorted(owned, key=lambda row: row["name"].casefold()) if row is not current]
        if not lines:
            return await ctx.send("You have no characters. Assign a sheet to this persona in Characters.")
        from utils.functions import chunk_text
        for page in chunk_text("\n".join(lines), max_chunk_size=1900):
            await ctx.send(page)
        return
    if path == "character delete":
        if ctx.character_scope:
            return await live_roster_only(ctx, "Scenario copies cannot delete workspace characters.")
        if not name:
            raise InvalidArgument(f"Use `{ctx.prefix}character delete <name>`.")
        selected = await router.choose(ctx, owned, name, lambda row: row["name"], "owned character", fuzzy=False,
                                       label=lambda row: f"{row['name']} · {row['id']}")
        selected_id = selected["id"]
        if sum(row.get("id") == selected_id for row in ctx.workspace["characters"]) != 1:
            raise InvalidArgument("That sheet ID is duplicated. Resolve it in Characters before deleting.")
        if not await ctx.confirm(
            f"Delete {selected['name']} (`{selected_id}`) from Characters? This clears its assignments. "
            "Saved encounters and shared actions and spells are kept."
        ):
            return await ctx.send("Ok, cancelling.")
        ctx.character_deletes.append({"id": selected_id, "ownerId": ctx.user_key, "name": selected["name"]})
        ctx.workspace = {**ctx.workspace, "characters": [
            row for row in ctx.workspace["characters"] if row.get("id") != selected_id
        ]}
        del owned_by_id[selected_id]
        for scope, bound in bindings.items():
            if bound == selected_id:
                bindings[scope] = None
        apply_bindings()
        await ctx.send(f"{selected['name']} has been deleted.")
        return
    if path == "character" and not name:
        return await ctx.send(active_status(current, show_bindings=True))
    scope = "global"
    if path != "character":
        scope, _, operation = path.removeprefix("character ").partition(" ")
        if not ctx.server_key or (scope == "channel" and not ctx.local.get("channelId")):
            raise InvalidArgument("This command needs a server channel.")
        if scope == "resetall":
            if name:
                raise InvalidArgument(f"Use `{ctx.prefix}char resetall` without a character name.")
            bindings.update(server=None, channel=None)
            ctx.scoped_character_changes.append({"scope": scope, "characterId": None})
            reset_scope = "this scenario copy" if ctx.character_scope else "this server and all its channels"
            return await ctx.send(f"Reset character bindings for {reset_scope}. " + active_status(apply_bindings()))
        if operation == "reset":
            if name:
                raise InvalidArgument(f"Use `{ctx.prefix}char {scope} reset` without a character name.")
            bindings[scope] = None
            ctx.scoped_character_changes.append({"scope": scope, "characterId": None})
            return await ctx.send(f"Reset the {scope} character. " + active_status(apply_bindings(), show_bindings=True))
        if not name:
            raise InvalidArgument(f"Use `{ctx.prefix}char {scope} <name>` to set a character.")
    if not owned:
        raise InvalidArgument("You have no characters. Assign a sheet to this persona in Characters.")
    selected = await router.choose(ctx, owned, name, lambda row: row["name"], "owned character",
                                   label=lambda row: f"{row['name']} · {row['id']}")
    selected_id = selected["id"]
    if bindings.get(scope) == selected_id:
        return await ctx.send(active_status(current, show_bindings=True))
    bindings[scope] = selected_id
    if scope == "global":
        ctx.active_character_change = {"userId": ctx.user_key, "characterId": selected_id}
    else:
        ctx.scoped_character_changes.append({"scope": scope, "characterId": selected_id})
    effective = apply_bindings()
    explanation = "" if scope == "global" and effective is selected else f"{scope.capitalize()} character: {selected['name']}. "
    await ctx.send(explanation + active_status(effective, show_bindings=effective is not selected))


def _sheet_copy_fingerprint(sheet):
    return sha256(dumps(sheet, sort_keys=True).encode()).hexdigest()


async def live_roster_only(ctx, message):
    if not ctx.scenario_replay:
        raise InvalidArgument(message)
    ctx.replay_stop = message
    await ctx.send(message)


async def offer_character_copy(ctx, raw):
    if ctx.character_scope or ctx.guild is None:
        return await live_roster_only(ctx, "Character copy offers require a live simulated server channel.")
    name = " ".join(argsplit(raw)).removeprefix("@")
    if not name:
        raise InvalidArgument(f"Use `{ctx.prefix}transferchar <player>`.")
    players = records(ctx.workspace, "users")
    recipient = players.get(name)
    if recipient is None:
        recipient = await ctx.choose(players.values(), name, lambda row: row.get("name", "Player"),
                                     "local player", fuzzy=False, label=lambda row: f"{row['name']} · {row['id']}")
    if recipient["id"] == ctx.user_key:
        raise InvalidArgument("Choose another player for the copy.")
    active = ctx.local.get("characterId")
    sheet = records(ctx.workspace, "characters").get(active)
    if not sheet or sheet.get("ownerId") != ctx.user_key:
        raise InvalidArgument("Select one of your own characters first.")
    if sum(row.get("id") == active for row in ctx.workspace["characters"]) != 1:
        raise InvalidArgument("That character ID is duplicated. Resolve it in Characters before copying.")
    offer = register_settings_menu(ctx, "copy", kind="transferchar", owner=recipient["id"],
                                   sender=ctx.user_key, character=active, expires=time() + 300,
                                   fingerprint=_sheet_copy_fingerprint(sheet))
    await ctx.send(f"{recipient['name']}, accept a copy of {sheet['name']} from {ctx.author.display_name}? "
                   "The original and existing copies will stay unchanged.")
    ctx.messages[-1].update(messageId=offer, components=[
        {"id": f"tc:{offer}:accept", "label": "Accept copy"},
        {"id": f"tc:{offer}:decline", "label": "Decline copy"},
    ])


async def respond_character_copy(ctx, component):
    parts = component.split(":")
    if ctx.character_scope or ctx.guild is None or len(parts) != 3 or parts[2] not in {"accept", "decline"}:
        raise InvalidArgument("This character-copy invitation is unavailable.")
    _, offer, response = parts
    state = settings_menu_state(ctx, offer, "copy", "transferchar")
    del ctx.runtime.character_menus[offer]
    if response == "decline":
        text = "Character copy declined. No sheets changed."
    else:
        source = records(ctx.workspace, "characters").get(state["character"])
        unique = sum(row.get("id") == state["character"] for row in ctx.workspace.get("characters", [])) == 1
        if not unique or not source or source.get("ownerId") != state["sender"] or (
            _sheet_copy_fingerprint(source) != state["fingerprint"]
        ):
            text = "The source character changed. Ask the sender to make a new offer."
        elif ctx.user_key not in records(ctx.workspace, "users"):
            text = "The recipient is no longer in this workspace."
        else:
            ctx.character_copies.append({"sourceId": source["id"], "senderId": state["sender"],
                                         "recipientId": ctx.user_key, "id": f"copy-{offer}"})
            text = f"Copied {source['name']} to {ctx.author.display_name}'s characters."
    await ctx.send(text)
    ctx.messages[-1].update(messageId=offer, replaceMessageId=offer, components=[])


async def spell_slots(ctx, raw, cog=None):
    args = argsplit(raw)
    level = required_integer(args[0], "Spell level") if args else None
    value = args[1] if len(args) > 1 else None
    callback = GameTrack.game_spellslot.callback
    if level is None or not 1 <= level <= 9 or value is None:
        return await callback(cog or GameTrack(ctx.bot), ctx, level, value, *args[2:])
    character = await ctx.get_character()
    book = character.spellbook
    before, pact = dict(book.slots), book.num_pact_slots
    await callback(cog or GameTrack(ctx.bot), ctx, level, value, *args[2:])
    if not ctx.character_scope:
        save_spell_slot_changes(ctx, character.upstream, ctx.user_key, book, before, pact, sync_pact=True)


def capture_automation_sheets(ctx, caster, targets, combat, verb):
    """Capture writable authored resources for a caster and explicit targets."""
    sheet = None
    if isinstance(caster, PlayerCombatant):
        sheet = player_sheet_for_encounter_edit(ctx, combat, caster, f"{verb} for this player", include_copy=True)
    elif isinstance(caster, Character) and caster.upstream == ctx.local.get("characterId"):
        spec = records(ctx.workspace, "characters").get(caster.upstream)
        if spec and spec.get("ownerId") == ctx.user_key:
            sheet = caster, spec, ctx.user_key

    affected = {sheet[0].upstream: capture_sheet_health(sheet)} if sheet else {}
    if combat is not None:
        for target in targets or ():
            target_sheet = player_sheet_for_encounter_target(ctx, target, include_copy=True)
            if target_sheet and target_sheet[0].upstream not in affected:
                affected[target_sheet[0].upstream] = capture_sheet_health(target_sheet)
        if affected and not ctx.character_scope and not isinstance(caster, PlayerCombatant) and sheet is None:
            if ctx.author.id not in {combat.dm_id, getattr(caster, "controller_id", None)}:
                raise InvalidArgument(f"Only the acting combatant's controller or the combat DM can {verb} at a player sheet.")
    return sheet, affected


async def run_action_and_save_resources(ctx, embed, args, caster, attack, targets, combat):
    sheet, affected = capture_automation_sheets(ctx, caster, targets, combat, "attack")
    slots = capture_automation_slots(sheet, caster)
    runner = actionutils.run_attack if isinstance(attack, Attack) else actionutils.run_action
    result = await runner(ctx, embed, args, caster, attack, targets, combat)
    if result is not None:
        for snapshot in affected.values():
            save_player_health(ctx, snapshot, promote_legacy=True)
        save_automation_slots(ctx, slots)
    return result


def capture_automation_slots(sheet, caster):
    if sheet is None:
        return None
    book = caster.spellbook
    return sheet[0].upstream, sheet[2], book, dict(book.slots), book.num_pact_slots


def save_automation_slots(ctx, snapshot):
    if snapshot is not None:
        save_spell_slot_changes(ctx, *snapshot)


async def cast_and_save_resources(ctx, chooser, spell, caster, targets, args, combat):
    """Save the slot charge and resource deltas from a successful native cast."""
    sheet, affected = capture_automation_sheets(ctx, caster, targets, combat, "cast")
    character_id = sheet[0].upstream if sheet else None
    owner = sheet[2] if sheet else None
    book = caster.spellbook
    before = dict(book.slots)
    before_pact = book.num_pact_slots
    try:
        with native_confirmation(ctx, chooser):
            result = await actionutils.cast_spell(spell, ctx, caster, targets, args, combat=combat)
    except Exception:
        # The native callback can consume a slot before validating all arguments.
        book.slots.clear()
        book.slots.update(before)
        book.num_pact_slots = before_pact
        raise
    if not result.success:
        return result
    for snapshot in affected.values():
        save_player_health(ctx, snapshot, promote_legacy=True)
    if character_id is None:
        return result
    save_spell_slot_changes(ctx, character_id, owner, book, before, before_pact)
    return result


def save_spell_slot_changes(ctx, character_id, owner, book, before, before_pact, *, sync_pact=False):
    """Merge changed total slots and their pact subset into the same sheet update."""
    if ctx.character_scope:
        return
    slots = {str(level): {"current": book.get_slots(level), "max": book.get_max_slots(level)}
             for level in range(1, 10) if book.get_slots(level) != before.get(str(level), 0)}
    # Explicit slot edits also report the pact subset for the edited level.
    pact = (book.pact_slot_level is not None and book.max_pact_slots is not None
            and (book.num_pact_slots != before_pact or (sync_pact and str(book.pact_slot_level) in slots)))
    if slots or pact:
        update = ctx.character_health_updates.setdefault(character_id, {"id": character_id})
        if slots:
            update["spellSlots"] = {**update.get("spellSlots", {}), **slots}
        if pact:
            update["pactSlots"] = {"level": book.pact_slot_level, "current": book.num_pact_slots,
                                   "max": book.max_pact_slots}
        if owner != ctx.user_key:
            update["encounterOwnerId"] = owner


@contextmanager
def script_sheet_changes(ctx, character):
    """Keep script mutations on the acting sheet and undo failed evaluations in place."""
    if character is None:
        yield
        return
    character_id = character.upstream
    spec = records(ctx.workspace, "characters").get(character_id)
    if spec and spec.get("ownerId", ctx.user_key) != ctx.user_key:
        raise InvalidArgument("This character belongs to another player. Rejoin initiative before using it.")
    snapshot = capture_sheet_health((character, spec, ctx.user_key))
    book = character.spellbook
    slots, pact = dict(book.slots), book.num_pact_slots
    cvars = dict(character.cvars)
    coins = character.coinpurse.to_dict()
    counters = [counter.to_dict() for counter in character.consumables]
    try:
        yield
    except Exception:
        # Do not invoke the HP setter again: it resets death saves and can roll counters.
        old = snapshot[2]
        character._hp, character.temp_hp = old["hp"], old["tempHp"]
        character.death_saves = DeathSaves.from_dict(character, old["deathSaves"])
        character.consumables = [CustomCounter.from_dict(character, row) for row in counters]
        character.coinpurse.set_currency(**coins)
        character.cvars = cvars
        book.slots, book.num_pact_slots = slots, pact
        raise
    if ctx.character_scope or not spec or spec.get("ownerId") != ctx.user_key:
        return
    save_player_health(ctx, snapshot)
    stage_script_counter_definitions(ctx, character, counters)
    save_spell_slot_changes(ctx, character_id, ctx.user_key, book, slots, pact)
    new_coins = character.coinpurse.to_dict()
    if coins != new_coins:
        ctx.stage_sheet_health(character_id=character_id, coinpurse=new_coins)
    if cvars != character.cvars:
        changes = {key: character.cvars.get(key) for key in cvars.keys() | character.cvars.keys()
                   if cvars.get(key) != character.cvars.get(key)}
        ctx.stage_sheet_cvars(changes, character_id=character_id)


async def counter_command(ctx, subcommand, raw):
    tokens = argsplit(raw)
    cog = GameTrack(ctx.bot)
    if subcommand == "summary" or (not subcommand and not tokens):
        page = required_integer(tokens[0], "Counter page") if tokens else 1
        return await GameTrack.customcounter_summary.callback(cog, ctx, page)
    character = await ctx.get_character()
    before_counters = current_counter_values(character)
    if subcommand == "reset" and (not tokens or tokens[0] == "-h"):
        before = rest_resources(character)
        await GameTrack.customcounter_reset.callback(cog, ctx, *tokens)
        stage_rest_resources(ctx, character, before)
        return ctx.stage_sheet_counter_values(character, before_counters, promote_legacy=True)
    if subcommand in {"create", "edit", "delete"}:
        if not tokens:
            raise InvalidArgument("Give the counter's name.")
        counter_name, *flags = tokens
        if subcommand == "create":
            return await create_counter(ctx, character, counter_name, flags)
        if subcommand == "edit":
            return await edit_counter(ctx, character, counter_name, flags)
        counter = await character.select_consumable(ctx, counter_name)
        keys = {counter_key(counter.name)}
        live, saved = counter_matches(ctx, character, keys)
        multiple = len(live) > 1 or len(saved) > 1
        if multiple and not await confirm_counter_override(ctx, live, saved, "Delete all matching counters?"):
            return await ctx.send("Deletion canceled.")
        await replace_counters(ctx, character, keys, counter.name, overwrite=multiple)
        return await ctx.send(f"Deleted counter {counter.name}." if not multiple else
                              f"Deleted all counters matching {counter.name!r}.")

    target, *rest = tokens
    reset = subcommand == "reset" or len(rest) == 1 and rest[0].casefold() == "reset"
    if not rest and not reset:
        return await GameTrack.customcounter.callback(cog, ctx, target, modifier=None)
    counter = await character.select_consumable(ctx, target)
    keys = {counter_key(counter.name)}
    live, saved = counter_matches(ctx, character, keys)
    multiple = len(live) > 1 or len(saved) > 1
    if multiple and not await confirm_counter_override(
            ctx, live, saved, f"Change {counter_label(counter)} and replace the other matching counters?"):
        return await ctx.send("Overwrite unconfirmed. Cancelling.")
    ctx.selected_counter = counter
    try:
        if reset:
            await GameTrack.customcounter_reset.callback(cog, ctx, target)
        else:
            await GameTrack.customcounter.callback(cog, ctx, target, modifier=" ".join(rest))
    finally:
        ctx.selected_counter = None
    if multiple and counter.value != before_counters[counter]:
        await replace_counters(ctx, character, keys, counter.name, counter, overwrite=True)
    else:
        ctx.stage_sheet_counter_values(character, before_counters, promote_legacy=True)


async def create_counter(ctx, character, name, flags):
    try:
        counter = counter_from_flags(character, name, flags)
    except InvalidArgument as error:
        await ctx.send(f"Failed to create counter: {error}")
        return
    keys = {counter_key(counter.name)}
    live, saved = counter_matches(ctx, character, keys)
    if (live or saved) and not await confirm_counter_override(
            ctx, live, saved, f"Replace the matching counters with {counter_label(counter)}?"):
        return await ctx.send("Overwrite unconfirmed. Cancelling.")
    await replace_counters(ctx, character, keys, counter.name, counter, overwrite=bool(live or saved))
    await ctx.send(f"Custom counter created.\n**{name}**\n{counter.full_str()}")


async def edit_counter(ctx, character, name, flags):
    counter = await character.select_consumable(ctx, name)
    args = argparse(flags)
    new_name = str(args.last("name", counter.name))
    old_key, new_key = counter_key(counter.name), counter_key(new_name)
    if not new_key:
        raise InvalidArgument("Give the counter a nonempty name.")
    def field(flag, old):
        if flag not in args:
            return old
        value = args.last(flag)
        return value if value and str(value).casefold() != "none" else None

    reset = field("reset", counter.reset_on)
    # These persisted sheet modes are valid on an existing counter but are not
    # accepted as new public chat arguments by the pinned constructor.
    sheet_reset = reset if "reset" not in args and reset in {"hp", "reset"} else None
    try:
        edited = CustomCounter.new(
            character, name=new_name, minv=field("min", counter.min), maxv=field("max", counter.max),
            reset="long" if sheet_reset else reset, display_type=field("type", counter.display_type),
            reset_to=field("resetto", counter.reset_to), reset_by=field("resetby", counter.reset_by),
            title=field("title", counter.title), desc=field("desc", counter.desc),
        )
        if sheet_reset:
            edited.reset_on = sheet_reset
        edited.live_id = counter.live_id
        edited.ddb_source_feature_type = counter.ddb_source_feature_type
        edited.ddb_source_feature_id = counter.ddb_source_feature_id
        new_value = edited.set(counter.value)
    except InvalidArgument as error:
        return await ctx.send(f"Failed to edit counter: {error}")
    keys = {old_key, new_key}
    live, saved = counter_matches(ctx, character, keys)
    multiple = len(live) > 1 or len(saved) > 1 or any(counter_key(name) != old_key for name in saved)
    if multiple and not await confirm_counter_override(
            ctx, live, saved, f"Save the edit as {counter_label(edited)} and replace the other matching counters?"):
        return await ctx.send("Overwrite unconfirmed. Cancelling.")
    if multiple or edited.to_dict() != counter.to_dict():
        await replace_counters(ctx, character, keys, counter.name, edited, overwrite=multiple, preserve_metadata=True)
    overflow = f" ({abs(new_value - counter.value)} overflow)" if counter.value != new_value else ""
    await ctx.send(f"Custom counter edited{overflow}.\n**{edited.name}**\n{edited.full_str()}")


def local_spells(ctx):
    return visible_spells(ctx)


def catalog_version(record):
    return "2014" if record.get("source") == "SRD 5.1" else "Homebrew"


def catalog_spell(record):
    spell = spell_from(record["data"])
    source = record.get("source")
    if catalog_version(record) == "2014":
        spell.source = source
        spell.homebrew = False
        spell.rulesVersion = "2014"
    return spell


async def list_spellbook(ctx, flags):
    character = await ctx.get_character()

    async def choices(_ctx):
        return [catalog_spell(record) for record in local_spells(ctx) if record["data"]["name"] in character.spellbook]

    async def available(_ctx, spells, *_args):
        return spells

    with patch.object(gametrack, "get_spell_choices", choices), patch.object(gametrack, "filter_spells_by_version", available):
        await GameTrack.spellbook.callback(GameTrack(ctx.bot), ctx, *flags)


def spell_request(raw):
    words = argsplit(raw)
    option = next((index for index, word in enumerate(words) if word.startswith("-") and word[1:2].isalpha()), len(words))
    return " ".join(words[:option]), argparse(words[option:])


async def manage_actions(router, ctx, command, raw):
    character = await ctx.get_character()
    attacks = character.overrides.attacks
    rows, linked = ctx.action_sheet_sources()
    authored = {counter_key(row["name"]): row["name"] for row in rows}
    # Links and generated Unarmed Strike also run through the native attack
    # list, but only explicit overrides may be changed with these commands.
    base = {counter_key(attack.name) for attack in character._attacks}
    protected = (base | linked | {"unarmed strike"}) - authored.keys()

    if command == "delete":
        terms = argsplit(raw)
        if not terms:
            raise InvalidArgument("Give the action's name.")
        name = " ".join(terms)
        editable = [attack for attack in attacks if counter_key(attack.name) not in protected]
        if counter_key(name) in protected or not editable:
            raise InvalidArgument("Only action overrides can be deleted here. Edit sheet actions and links in Characters.")
        attack = await router.choose(ctx, editable, name, lambda action: action.name, "action override")
        with native_confirmation(ctx, router.chooser):
            accepted = await confirm(ctx, f"Delete {attack.name}?")
        if not accepted:
            await ctx.send("Okay, cancelling delete.")
            return
        attacks.remove(attack)
        await character.commit(ctx)
        ctx.stage_action_overrides([{"name": authored.get(counter_key(attack.name), attack.name), "value": None}])
        await ctx.send(f"Okay, deleted attack {attack.name}.")
        return

    imported = command == "import"
    new_attacks = imported_attacks(raw) if imported else AttackList([new_attack(raw)])
    incoming = {counter_key(attack.name): attack for attack in new_attacks}
    if "" in incoming or len(incoming) != len(new_attacks):
        raise InvalidArgument("Give each imported action a unique nonempty name.")
    if protected.intersection(incoming):
        raise InvalidArgument("A sheet, linked, or default action already uses that name. Rename the override or edit the action in Characters.")
    conflicts = [attack for attack in attacks if counter_key(attack.name) in incoming]
    existing = {counter_key(attack.name): attack.name for attack in conflicts}
    existing.update({name: authored[name] for name in incoming if name in authored})
    if existing:
        names = ", ".join(existing.values())
        with native_confirmation(ctx, router.chooser):
            accepted = await confirm(ctx, f"Replace {names} with the new action data?")
        if not accepted:
            await ctx.send("Okay, cancelling.")
            return
        for attack in conflicts:
            attacks.remove(attack)
    attacks.extend(new_attacks)
    await character.commit(ctx)
    ctx.stage_action_overrides([{"name": authored.get(name, attack.name), "value": attack.to_dict()}
                                for name, attack in incoming.items()])
    if imported:
        await ctx.send(f"Imported {len(new_attacks)} attacks:\n{new_attacks.build_str(character)}")
    else:
        note = " Removed a duplicate attack." if existing else ""
        await ctx.send(f"Created attack {new_attacks[0].name}!{note}")


def new_attack(raw):
    tokens = argsplit(raw)
    if not tokens:
        raise InvalidArgument("Give a name for the action.")
    name, *flags = tokens
    args = argparse(flags)
    activation = args.last("activation", type_=int)
    try:
        activation = ActivationType(activation) if activation is not None else None
    except ValueError:
        raise InvalidArgument("Choose a supported action activation type.") from None
    return Attack.new(
        name, bonus_calc=args.join("b", "+"), damage_calc=args.join("d", "+"), details=args.join("desc", "\n"),
        verb=args.last("verb"), proper=args.last("proper", False, bool), criton=args.last("criton", type_=int),
        phrase=args.join("phrase", "\n"), thumb=args.last("thumb"), extra_crit_damage=args.last("c"),
        activation_type=activation,
    )


def imported_attacks(raw):
    if raw.startswith(("```\n", "```json\n", "```yaml\n", "```yml\n", "```py\n")) and raw.endswith("```"):
        raw = raw.split("\n", 1)[1].removesuffix("```").rstrip()
    try:
        entries = yaml.safe_load(raw)
    except yaml.YAMLError:
        raise InvalidArgument("This is not a valid attack: invalid data.") from None
    if not isinstance(entries, list):
        entries = [entries]
    if not entries:
        raise InvalidArgument("The import must contain at least one action.")
    try:
        normalized = pydantic.parse_obj_as(list[AttackModel], entries, type_name="AttackList")
    except pydantic.ValidationError as error:
        raise InvalidArgument(f"This is not a valid attack: ```py\n{format_validation_error(error)}\n```") from None
    return AttackList.from_dict([attack.dict() for attack in normalized])
