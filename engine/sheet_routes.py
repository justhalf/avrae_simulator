"""Local sheet and encounter adapters receiving canonical Disnake command paths."""

from cogs5e.gametrack import GameTrack
from cogs5e.models.embeds import EmbedWithCharacter
from cogs5e.models.errors import InvalidArgument
from cogs5e.models.sheet.attack import Attack
from cogs5e.utils import actionutils, checkutils, targetutils
from character_commands import (
    cast_and_save_resources, counter_command, game_resource, leading_word, list_spellbook,
    manage_actions, native_confirmation, run_action_and_save_resources, spell_request, spell_slots,
)
from command_extras import run_game_details
from embed_media import send_embed
from srd import ensure_unarmed_strike
from utils.argparser import argparse, argsplit
from utils.functions import camel_to_title


def _forwarded_path(router, group, raw):
    """Resolve children of legacy leaf commands against the destination group."""
    first, rest = leading_word(raw)
    child = router.bot.get_command(f"{group} {first.casefold()}") if first else None
    return (child.qualified_name, rest) if child else (group, raw)


async def resources(router, ctx, path, raw):
    root, _, subcommand = path.partition(" ")
    if root == "customcounter":
        await counter_command(ctx, subcommand, raw)
    elif path == "game spellbook":
        # Avrae's hidden !g sb is a leaf. Playtest also accepts !g sb add, etc.
        await spellbook(router, ctx, *_forwarded_path(router, "spellbook", raw))
    else:
        await game_resource(router, ctx, subcommand, raw)


async def spellbook(router, ctx, path, raw):
    character = await ctx.get_character()
    if path == "spellbook":
        option, rest = leading_word(raw)
        option = option.casefold()
        if option in {"", "list", "all"}:
            await list_spellbook(ctx, [option, *argsplit(rest)])
        elif option in {"slots", "slot"}:
            await spell_slots(ctx, rest)
        else:
            raise InvalidArgument(f"Use `{ctx.prefix}help spellbook` for local spellbook commands.")
        return

    before = {spell.name: spell.to_dict() for spell in character.overrides.spells}
    if path == "spellbook add":
        name, flags = spell_request(raw)
        spell = await router.choose_spell(ctx, name)
        character.add_known_spell(spell, *(flags.last(key, type_=int) for key in ("dc", "b", "mod")))
        character.spellbook.spells[-1].prepared = True
        await character.commit(ctx)
        await ctx.send(f"{spell.name} added to known spell list!")
    elif path == "spellbook remove":
        name = " ".join(argsplit(raw))
        if not name:
            raise InvalidArgument("Enter a spell override name.")
        exact_override = any(candidate.name.casefold() == name.casefold() for candidate in character.overrides.spells)
        if (not exact_override and name in character.spellbook) or not character.overrides.spells:
            raise InvalidArgument("Only spell overrides can be removed here. Edit sheet spells in Characters.")
        spell = await router.choose(ctx, character.overrides.spells, name, lambda item: item.name, "spell override")
        character.remove_known_spell(spell)
        await character.commit(ctx)
        await ctx.send(f"{spell.name} removed from spellbook override.")
    elif path == "spellbook remove_all":
        with native_confirmation(ctx, router.chooser):
            await GameTrack.spellbook_remove_all.callback(GameTrack(ctx.bot), ctx)
    ctx.stage_spell_overrides(character, before)


async def action(router, ctx, path, raw):
    if path == "save death":
        # This shortcut inherits !game deathsave's success, fail and reset forms.
        destination, args = _forwarded_path(router, "game deathsave", raw)
        await run_game_details(router, ctx, destination.removeprefix("game "), args)
        return
    if path in {"action add", "action import", "action delete"}:
        await manage_actions(router, ctx, path.removeprefix("action "), raw)
        return

    tokens = argsplit(raw)
    character = await ctx.get_character()
    actor = await targetutils.maybe_combat_caster(ctx, character, combat=ctx.combat)
    if path in {"action", "action list"}:
        ensure_unarmed_strike(actor)
        if not tokens or path == "action list":
            embed = EmbedWithCharacter(character, name=False, title=f"{character.name}'s Actions")
            await actionutils.send_action_list(ctx, actor, attacks=actor.attacks,
                                               actions=character.actions, embed=embed, args=tokens)
            return
    if not tokens:
        raise InvalidArgument("Supply an action, check, save, or spell name.")
    selector, *flags = tokens
    parsed = argparse(await router.parse_snippets(ctx, flags, character, actor, base_args=[selector]))
    hidden = parsed.last("h", type_=bool)
    embed = EmbedWithCharacter(character, name=False, image=not hidden)
    if path in {"check", "save"}:
        if path == "check":
            skill = await router.choose(ctx, actor.skills.skills, selector, camel_to_title, "skill")
            checkutils.update_csetting_args(character, parsed, actor.skills[skill])
            checkutils.run_check(skill, actor, parsed, embed)
        else:
            checkutils.update_csetting_args(character, parsed)
            checkutils.run_save(selector, actor, parsed, embed)
        await send_embed(ctx, embed, parsed)
        return
    if ctx.combat is not None:
        targets = await router.find_targets(ctx, parsed)
    else:
        actor, targets, _ = await targetutils.maybe_combat(ctx, actor, parsed)
    if path == "cast":
        known = None if parsed.last("i", type_=bool) else actor.spellbook
        spell = await router.choose_spell(ctx, selector, known=known)
        result = await cast_and_save_resources(ctx, router.chooser, spell, actor, targets, parsed, ctx.combat)
        result.embed.colour = character.get_color()
        if "thumb" not in parsed and character.options.embed_image and character.image:
            result.embed.set_thumbnail(url=character.image)
        await send_embed(ctx, result.embed, parsed)
    else:
        if "custom" in parsed:
            selected = Attack.new(name=selector, bonus_calc="0", damage_calc="0")
        else:
            abilities = [item for item in character.actions if item.automation is not None]
            selected = await router.choose(ctx, [*actor.attacks, *abilities], selector, lambda item: item.name,
                                           "action", label=router.attack_label)
        await run_action_and_save_resources(ctx, embed, parsed, actor, selected, targets, ctx.combat)
        await send_embed(ctx, embed, parsed)
    router.append_buttons(ctx, *targets, actor)
