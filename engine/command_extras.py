"""Browser adapters for native resources, initiative options, and local encounters."""

from unittest.mock import patch

from aliasing import helpers
from cogs5e.gametrack import GameTrack
from cogs5e.initiative import InitTracker
from cogs5e.initiative.group import CombatantGroup
from cogs5e.models.errors import InvalidArgument
from cogs5e.utils import gameutils
from counter_setup import current_counter_values
from embed_media import add_media
from initiative_health import capture_player_health, save_player_health
from initiative_parity import actor_choices, find_member, member_choice
from utils.argparser import argparse, argquote
from utils.enums import CoinsAutoConvert


COIN_TYPES = ("pp", "gp", "ep", "sp", "cp")
INIT_OPTIONS = {"h", "controller", "ac", "p", "group", "name", "max", "hp", "resist", "immune", "vuln", "neutral"}


async def run_with_snippet_media(router, ctx, callback, cog, raw):
    """Keep the thumbnail from the same snippet expansion used by the native roll."""
    parsed = None

    async def snippets(args, context, **kwargs):
        nonlocal parsed
        expanded = await router.parse_snippets(context, args, **kwargs)
        parsed = argparse(expanded)
        return expanded

    before = len(ctx.messages)
    with patch.object(helpers, "parse_snippets", snippets):
        await callback(cog, ctx, args=raw)
    if parsed is not None and len(ctx.messages) > before:
        add_media(ctx.messages[-1], parsed)


async def run_game_details(router, ctx, subcommand, raw):
    name, _, operation = subcommand.partition(" ")
    cog = GameTrack(ctx.bot)
    if name == "status":
        try:
            page = int(raw) if raw else 1
        except ValueError:
            raise InvalidArgument("The status page must be a whole number.") from None
        await GameTrack.game_status.callback(cog, ctx, page)
    elif name == "deathsave":
        character = await ctx.get_character()
        before_hp = character.hp
        before_counters = current_counter_values(character)
        if operation:
            await cog.game_deathsave.get_command(operation).callback(cog, ctx)
        else:
            await run_with_snippet_media(router, ctx, GameTrack.game_deathsave.callback, cog, raw)
        fields = {"deathSaves": character.death_saves.to_dict()}
        if character.hp != before_hp:
            fields["hp"] = character.hp
        ctx.stage_sheet_health(**fields)
        ctx.stage_sheet_counter_values(character, before_counters)
    elif name == "coinpurse":
        character = await ctx.get_character()
        before = character.coinpurse.to_dict()
        if operation == "convert":
            await GameTrack.game_coinpurse_convert.callback(cog, ctx)
        else:
            await manage_coins(router, ctx, cog, raw, character)
        after = character.coinpurse.to_dict()
        if before != after:
            ctx.stage_sheet_health(coinpurse=after)
    else:
        return False
    return True


async def manage_coins(router, ctx, cog, raw, character):
    purse = character.coinpurse
    if raw and raw.casefold() not in COIN_TYPES and character.options.autoconvert_coins == CoinsAutoConvert.ASK:
        change = gameutils.parse_coin_args(raw)
        has_enough = purse.total + change.total >= 0
        need_conversion = any(getattr(purse, coin) + getattr(change, coin) < 0 for coin in COIN_TYPES)
        if change.explicit and has_enough and need_conversion:
            await convert_coins(router, ctx, character, change)
            return
    await GameTrack.game_coinpurse.callback(cog, ctx, args=raw or None)


async def convert_coins(router, ctx, character, change):
    question = "You don't have enough coins in the requested denominations. Convert other coins to continue?"
    accepted = await router.chooser.choose(ctx, [True, False], kind="confirmation", query=question,
                                           label=lambda choice: "Convert coins" if choice else "Cancel transaction")
    if not accepted:
        raise InvalidArgument("You cannot put a currency into negative numbers.")
    purse = character.coinpurse
    deltas = await gameutils.resolve_strict_coins(purse, change, ctx, mode=CoinsAutoConvert.ALWAYS)
    purse.update_currency(deltas)
    await character.commit(ctx)
    await gameutils.send_current_coin(ctx, character, deltas=deltas)


async def initiative_options(router, ctx, combat, name, flags):
    actor = await router.find_actor(ctx, combat, name)
    parsed = argparse(flags)
    health_before = []
    if "hp" in parsed:
        if not isinstance(parsed.last("hp", type_=lambda value: value), str):
            raise InvalidArgument("Specify a whole number after `-hp`.")
        parsed.last("hp", type_=int)
        targets = actor.get_combatants() if isinstance(actor, CombatantGroup) else [actor]
        # Validate every affected player before any option can mutate the group,
        # including a controller change in the same command.
        health_before = [capture_player_health(ctx, combat, target) for target in targets]
    member = None
    if "controller" in parsed:
        name_or_id = parsed.last("controller")
        if not isinstance(name_or_id, str) or not name_or_id:
            raise InvalidArgument("Specify a local persona after `-controller`.")
        member = await find_member(ctx, name_or_id)
    if "note" in parsed:
        actor.notes = parsed.last("note") or ""
        if not any(flag in parsed for flag in INIT_OPTIONS):
            await ctx.send(f"Updated {actor.name}'s note.")
            await combat.final(ctx)
            return

    with actor_choices(combat, [actor]), member_choice(ctx, member):
        await InitTracker.opt.callback(None, ctx, actor.name, args=" ".join(argquote(arg) for arg in flags))
    for before in health_before:
        save_player_health(ctx, before)
