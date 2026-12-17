"""Local 5.1 compendium hooks. No network clients are used for these selections."""

from copy import deepcopy
from functools import cache
import json
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from cogs5e.initiative import Combat, InitTracker
from cogs5e.initiative.combatant import PlayerCombatant
from cogs5e.models.character import Character
from cogs5e.models.errors import InvalidArgument
from cogs5e.models.sheet.attack import Attack
from cogs5e.utils import actionutils, checkutils, targetutils
from disnake import Embed
from embed_media import send_embed
from gamedata import Monster
from monster_favorites import stage_monster_add
from utils.argparser import argparse, argquote, argsplit
from utils.functions import camel_to_title, chunk_text


SRD_PDF = "https://media.wizards.com/2023/downloads/dnd/SRD_CC_v5.1.pdf"


@cache
def catalog(name):
    here = Path(__file__).resolve().parent
    bundled = here / name
    path = bundled if bundled.is_file() else here.parent / "dist" / "fixtures" / name
    return json.loads(path.read_text(encoding="utf-8"))


@cache
def default_unarmed():
    return next(item["data"] for item in catalog("srd51-actions.json") if item["id"] == "srd51-action-unarmed-strike")


def ensure_unarmed_strike(actor):
    if isinstance(actor, PlayerCombatant):
        actor = actor.character
    if any(attack.name.casefold() == "unarmed strike" for attack in actor.attacks):
        return
    action = Attack.from_dict(deepcopy(default_unarmed()))
    if isinstance(actor, Character):
        actor.overrides.attacks.append(action)
    else:
        actor._attacks.append(action)
        actor._cache.pop("attacks", None)


def include_combat_defaults(combat):
    if combat is not None:
        for actor in combat.get_combatants():
            ensure_unarmed_strike(actor)


def split_monster_request(raw):
    tokens = argsplit(raw)
    # Accept both quoted and unquoted multiword names. Bare control flags follow the name.
    flags = {"adv", "dis", "rollhp", "initscore"}
    boundary = next((index for index, token in enumerate(tokens) if index > 0
                     and (token.startswith("-") or token.casefold() in flags)), len(tokens))
    name = " ".join(tokens[:boundary])
    if not name or name.startswith("-"):
        raise InvalidArgument('Use `!init madd "Monster Name"` to add a monster from SRD 5.1.')
    return name, " ".join(argquote(argument) for argument in tokens[boundary:])


async def find_monster(ctx, name, *, private=False):
    candidates = catalog("srd51-monsters.json")
    selected = await ctx.choose(candidates, name, lambda item: item["name"], "monster",
                                label=lambda item: f"{item['name']} · CR {item['cr']} · SRD 5.1", private=private)
    return Monster.from_data(deepcopy(selected))


async def roll_srd_monster(router, ctx, command, raw):
    """Run a check or save from a fresh local SRD monster, not a player or encounter."""
    is_check = command in {"mc", "moncheck", "monster_check"}
    terms = argsplit(raw)
    if len(terms) < 2:
        operation, field = ("moncheck", "skill") if is_check else ("monsave", "ability")
        raise InvalidArgument(f'Provide a monster name and a {field}: `{ctx.prefix}{operation} "Monster" <{field}>`.')
    name, stat, *flags = terms
    monster = await find_monster(ctx, name)
    args = argparse(await router.parse_snippets(ctx, flags, statblock=monster, base_args=[name, stat]))
    embed = Embed()
    if is_check:
        skill = await router.choose(ctx, monster.skills.skills, stat, camel_to_title, "skill")
        checkutils.run_check(skill, monster, args, embed)
    else:
        checkutils.run_save(stat, monster, args, embed)
    add_srd_footer(embed)
    await send_embed(ctx, embed, args)


def add_srd_footer(embed):
    footer = embed.footer.text
    embed.set_footer(text=f"{footer} · SRD 5.1 · 2014 rules" if footer else "SRD 5.1 · 2014 rules")


async def attack_srd_monster(router, ctx, raw, *, list_only=False):
    from character_commands import run_action_and_save_resources

    tokens = argsplit(raw)
    list_only = list_only or len(tokens) < 2 or tokens[1].casefold() == "list"
    if not tokens:
        raise InvalidArgument(f'Provide a monster name: `{ctx.prefix}monattack list "Monster"`.')
    name, *rest = tokens
    monster = await find_monster(ctx, name)
    embed = Embed(color=monster.get_color())
    if list_only:
        embed.title = f"{monster.get_title_name()}'s Actions"
        add_srd_footer(embed)
        # These bundled descriptions are literal SRD text, not character annotations.
        monster.evaluate_annostr = lambda description: description
        await actionutils.send_action_list(ctx, caster=monster, attacks=monster.attacks, embed=embed)
        return []
    selector, *flags = rest
    attack = await router.choose(ctx, monster.attacks, selector, lambda item: item.name, "action")
    args = argparse(await router.parse_snippets(ctx, flags, statblock=monster, base_args=[name, selector]))
    targets = await monster_targets(router, ctx, monster, args)
    await run_action_and_save_resources(ctx, embed, args, monster, attack, targets, ctx.combat)
    add_srd_footer(embed)
    await send_embed(ctx, embed, args)
    return targets


async def monster_targets(router, ctx, monster, args):
    if ctx.combat is not None:
        return await router.find_targets(ctx, args)
    _, targets, _ = await targetutils.maybe_combat(ctx, monster, args)
    return targets


async def cast_srd_monster(router, ctx, raw):
    from character_commands import cast_and_save_resources

    tokens = argsplit(raw)
    if len(tokens) < 2:
        raise InvalidArgument(f'Provide both names: `{ctx.prefix}moncast "Monster" "Spell"`.')
    name, selector, *flags = tokens
    monster = await find_monster(ctx, name)
    args = argparse(await router.parse_snippets(ctx, flags, statblock=monster, base_args=[name, selector]))
    known = None if args.last("i", type_=bool) else monster.spellbook
    spell = await router.choose_spell(
        ctx, selector, known=known,
        known_error="No matching spells found in the creature's spellbook. Use `-i` to ignore restrictions.",
    )
    targets = await monster_targets(router, ctx, monster, args)
    result = await cast_and_save_resources(ctx, router.chooser, spell, monster, targets, args, ctx.combat)
    embed = result.embed
    embed.colour = monster.get_color()
    # Catalog stat blocks are fresh for each command; no per-instance usage is charged.
    if result.success:
        for index, field in enumerate(embed.fields):
            if field.name == "Spell Slots" and field.value.endswith(" (-1)"):
                embed.set_field_at(index, name=field.name, value=f"{field.value[:-5]} (not tracked)", inline=field.inline)
    add_srd_footer(embed)
    await send_embed(ctx, embed, args)
    return targets if result.success else []


def monster_lookup_dm(ctx, settings):
    return (ctx.combat is not None and ctx.combat.dm_id == ctx.author.id) or settings.is_dm(ctx.author)


def hidden_monster_embed(monster, *, hide_name):
    def bucket(value, thresholds, labels):
        return next((label for threshold, label in zip(thresholds, labels) if value < threshold), labels[-1])

    hp = bucket(monster.hp, (10, 50, 100, 200, 400), ("Very Low", "Low", "Medium", "High", "Very High", "Ludicrous"))
    ac = bucket(monster.ac, (6, 9, 15, 17, 22), ("Very Low", "Low", "Medium", "High", "Very High", "Untouchable"))
    embed = Embed(title=None if hide_name else monster.name,
                  description=f"*{monster.size} {monster.creature_type}*\n"
                  f"**AC** {ac}\n**HP** {hp}\n**Speed** {monster.speed}\n"
                  f"{monster.get_hidden_stat_array()}\n**Languages** {len(monster.languages)}")
    for title, entries in (("Special Abilities", monster.traits), ("Actions", monster.actions),
                           ("Bonus Actions", monster.bonus_actions), ("Reactions", monster.reactions),
                           ("Legendary Actions", monster.legactions)):
        if entries:
            embed.add_field(name=title, value=str(len(entries)))
    embed.set_footer(text="SRD 5.1 · 2014 rules")
    return embed


async def lookup_srd_monster(ctx, raw):
    tokens = argsplit(raw)
    hide_name = "-h" in tokens
    name = " ".join(token for token in tokens if token != "-h")
    if not name:
        raise InvalidArgument("Provide a monster name from SRD 5.1.")
    settings = await ctx.get_server_settings() if ctx.guild is not None else None
    pm = bool(settings and settings.lookup_pm_result)
    restricted = bool(settings and settings.lookup_dm_required)
    visible = not hide_name and (not restricted or monster_lookup_dm(ctx, settings))
    destination = ctx.author if pm or (visible and restricted and settings.lookup_pm_dm) else ctx
    try:
        monster = await find_monster(ctx, name, private=hide_name or destination is ctx.author)
    except InvalidArgument as error:
        if hide_name or destination is ctx.author:
            await ctx.author.send(str(error))
            return
        raise
    first = (Embed(title=monster.name, description=monster.get_upper_meta()) if visible
             else hidden_monster_embed(monster, hide_name=hide_name))
    if image := monster.get_image_url():
        first.set_thumbnail(url=image)
    if not visible:
        await destination.send(embed=first)
        return
    first.add_field(name="Physical", value=monster.get_physical_stat_table(), inline=True)
    first.add_field(name="Mental", value=monster.get_mental_stat_table(), inline=True)
    first.add_field(name="Senses and defenses", value=monster.get_lower_meta(), inline=False)
    first.set_footer(text="SRD 5.1 · 2014 rules")
    embeds = [first]
    for title, traits in (("Traits", monster.traits), ("Actions", monster.actions),
                          ("Bonus Actions", monster.bonus_actions), ("Reactions", monster.reactions),
                          ("Legendary Actions", monster.legactions), ("Mythic Actions", monster.mythic_actions)):
        if not traits:
            continue
        description = "\n\n".join(f"**{item.name}**\n{item.desc}" if item.name else item.desc for item in traits)
        for field in chunk_text(description, max_chunk_size=1000):
            if len(embeds[-1]) + len(title) + len(field) > 5900:
                embeds.append(Embed(title=monster.name))
            embeds[-1].add_field(name=title, value=field, inline=False)
    for embed in embeds:
        await destination.send(embed=embed)


async def add_srd_monsters(ctx, combat, raw):
    from initiative_parity import find_member, member_choice

    name, args = split_monster_request(raw)
    monster = await find_monster(ctx, name, private=True)
    controller_name = argparse(args).last("controller")
    controller = await find_member(ctx, controller_name) if controller_name else None
    original_lookup = Combat.from_ctx

    async def local_combat(_cls, context):
        return combat if context is ctx else await original_lookup(context)

    tracked = False

    async def track_add(*_args, **_kwargs):
        nonlocal tracked
        tracked = True

    ctx.bot.mdb.analytics_monster_usage = SimpleNamespace(update_one=track_add)
    with patch.object(Combat, "from_ctx", classmethod(local_combat)), member_choice(ctx, controller):
        await InitTracker._madd_impl(None, ctx, monster, args)
    if tracked:
        stage_monster_add(ctx, monster)
    include_combat_defaults(combat)
