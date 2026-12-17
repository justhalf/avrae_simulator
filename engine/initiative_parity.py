"""Pinned initiative commands projected onto the simulator's local transport."""

from collections import deque
from contextlib import ExitStack, contextmanager
from types import SimpleNamespace
from unittest.mock import patch

import disnake
from disnake.ext import commands
from disnake.ext.commands.view import StringView

from cogs5e.initiative import Combat, CombatantGroup, InitTracker
from cogs5e.initiative.combatant import PlayerCombatant
from cogs5e.initiative.utils import InteractionMessageType, combatant_interaction_components
from cogs5e.models.errors import InvalidArgument
from cogs5e.models.sheet.attack import Attack
from cogs5e.utils import checkutils
from embed_media import send_embed
from localstate import discard, snowflake
from initiative_health import capture_player_health, save_player_health
from utils.argparser import argparse, argsplit
from utils.constants import B_INIT_EFFECT, SKILL_NAMES
from utils.functions import camel_to_title


def native_components(ctx, controls, *, refreshable=False):
    """Convert native effect buttons to the worker's stable effect interaction IDs."""
    if not ctx.combat:
        return []
    components = []
    for control in controls or ():
        custom_id = control.custom_id or ""
        if not custom_id.startswith(B_INIT_EFFECT):
            continue
        actor_id, effect_id, button_id, card_type = custom_id[len(B_INIT_EFFECT):].split(":", 3)
        actor = ctx.combat.combatant_by_id(actor_id)
        effect = actor.effect_by_id(effect_id) if actor else None
        if effect is None:
            continue
        index = next((index for index, button in enumerate(effect.buttons) if button.id == button_id), None)
        if index is not None:
            components.append({"id": f"ie:{actor_id}:{effect_id}:{index}", "label": control.label,
                               "style": control.style.name,
                               **({"effectCardType": card_type, "effectButtonId": button_id} if refreshable else {})})
    return components


def refresh_effect_card(ctx, actor, card_type):
    """Repaint only the controls on a clicked native turn or status card.

    The simulator retains the historical text; never reproject private status
    details or change other cards from an interaction.
    """
    message_type = next((kind for kind in InteractionMessageType if kind.value == card_type), None)
    if message_type is None:
        return None
    controls = combatant_interaction_components(
        actor, message_type, promote_to_group=message_type is not InteractionMessageType.STATUS_INDIVIDUAL,
    )
    return {"mode": "replace", "components": native_components(ctx, controls, refreshable=True)}


def effect_controls(actors):
    return [control for actor in dict.fromkeys(actors)
            for control in combatant_interaction_components(actor, InteractionMessageType.STATUS_INDIVIDUAL)][:25]


@contextmanager
def initiative_transport(ctx):
    original_send = ctx.send
    ctx.message.author = ctx.author
    ctx.clean_prefix = ctx.prefix
    ctx.author.trigger_typing = discard

    async def send(content=None, *, components=None, **kwargs):
        count = len(ctx.messages)
        sent = await original_send(content, **kwargs)
        if len(ctx.messages) > count:
            message = ctx.messages[-1]
            projected = native_components(ctx, components, refreshable=True)
            if projected:
                message["components"] = projected

            async def edit(**changes):
                if changes.get("content") is not None:
                    message["content"] = changes["content"]

            sent.edit = edit
        sent.pin = discard
        sent.unpin = discard
        return sent

    with patch.object(ctx, "send", send):
        yield


@contextmanager
def actor_choices(combat, actors):
    """Resolve lookups before entering a pinned callback's selector surface."""
    queue = deque(actors)

    async def select(*_args, **_kwargs):
        return queue.popleft()

    with patch.object(combat, "select_combatant", select):
        yield


async def find_member(ctx, selector):
    """Resolve the same local IDs, mentions and names for every initiative command."""
    supplied = str(selector).removeprefix("<@").removeprefix("!").removesuffix(">")
    members = {str(user["id"]): ctx.get_member(snowflake(user["id"])) for user in ctx.workspace.get("users", [])}
    members[ctx.user_key] = ctx.author
    if supplied in members:
        return members[supplied]
    member = next((member for member in members.values() if str(member.id) == supplied), None)
    return member or await ctx.choose(members.values(), str(selector), lambda choice: choice.name, "persona",
                                      label=lambda choice: f"{choice.name} · {choice.id}")


@contextmanager
def member_choice(ctx, member):
    native = commands.MemberConverter.convert

    async def convert(self, context, argument):
        if context is ctx:
            return member
        return await native(self, context, argument)

    with patch.object(commands.MemberConverter, "convert", convert):
        yield


def split_word(raw):
    view = StringView(raw)
    view.skip_ws()
    first = view.get_quoted_word()
    return first, view.read_rest().lstrip()


class InitiativeParity:
    def __init__(self, router):
        self.router = router

    async def begin(self, ctx, raw):
        if ctx.guild is None:
            raise InvalidArgument("Initiative needs a server channel.")
        if ctx.combat is not None:
            raise InvalidArgument("This channel is already in initiative.")

        async def unique(_ctx):
            return None

        def create(channel_id, message_id, dm_id, options, ctx):
            combat = self.router.runtime.new_combat(ctx, options)
            combat.summary_message_id = message_id
            return combat

        with ExitStack() as scope:
            scope.enter_context(patch.object(Combat, "ensure_unique_chan", staticmethod(unique)))
            scope.enter_context(patch.object(Combat, "new", staticmethod(create)))
            ctx.bot.ldclient = SimpleNamespace(variation=discard)
            await InitTracker.begin.callback(None, ctx, args=raw)

    async def move(self, ctx, combat, raw):
        target = " ".join(argsplit(raw)) or None
        if target and not target.lstrip("+-").isdigit() and combat.get_combatants():
            actor = await self.router.find_actor(ctx, combat, target)
            with actor_choices(combat, [actor]):
                await InitTracker.init_move.callback(None, ctx, target)
        else:
            await InitTracker.init_move.callback(None, ctx, target)

    async def reroll(self, ctx, combat, raw):
        summary = SimpleNamespace(unpin=discard)
        with patch.object(combat, "get_summary_msg", return_value=summary):
            await InitTracker.reroll.callback(None, ctx, args=raw)

    async def meta(self, ctx, combat, raw):
        selector = argparse(raw).last("combatdm")
        member = await find_member(ctx, selector) if selector else None
        with patch.object(combat, "commit", discard), member_choice(ctx, member):
            await InitTracker.metasetting.callback(None, ctx, settings=raw)

    async def confirm(self, ctx, query, positive):
        return await self.router.chooser.choose(ctx, [True, False], kind="confirmation", query=query,
                                                label=lambda accepted: positive if accepted else "Keep current state")

    async def end(self, ctx, combat):
        if not await self.confirm(ctx, "End combat?", "End combat"):
            await ctx.send("OK, cancelling.")
            return
        await ctx.send_dm(f"End of combat report: {combat.round_num} rounds {combat.get_summary(True)}")
        for actor in list(combat.combatants):
            actor.on_remove()
        self.router.runtime.combats.pop(ctx.conversation, None)
        self.router.runtime.raw_combats.pop(ctx.conversation, None)
        await ctx.send("Combat ended.")

    async def add(self, ctx, raw):
        modifier, tail = split_word(raw)
        name, flags = split_word(tail)
        if not modifier or not name:
            raise InvalidArgument("Use `!init add <modifier> <name>`.")
        selector = argparse(flags).last("controller")
        member = await find_member(ctx, selector) if selector else None
        with member_choice(ctx, member):
            await InitTracker.add.callback(None, ctx, int(modifier), name, args=flags)

    async def selection_command(self, ctx, combat, command, operation, raw):
        """Read or modify one combatant through the pinned callback."""
        name, tail = split_word(raw)
        if command == "hp" and not operation:
            # Avrae also accepts "hp Mira set 8". Disnake has already resolved
            # "hp set Mira 8", including the operation, before this adapter.
            maybe_mode, rest = split_word(tail)
            if maybe_mode and maybe_mode.casefold() in {"set", "mod", "max"}:
                operation, tail = maybe_mode.casefold(), rest
        if command == "remove":
            name = " ".join(argsplit(raw)) or None
        if command == "status" and (name is None or name == "private"):
            await InitTracker.status.callback(None, ctx, name, *argsplit(tail))
            return
        if not name:
            raise InvalidArgument("Supply a combatant name.")
        actor = await self.router.find_actor(ctx, combat, name, groups=command in {"status", "remove"})
        changes_health = (command == "thp" and bool(tail)
                          or command == "hp" and (bool(tail) or operation in {"max", "set"}))
        before = capture_player_health(ctx, combat, actor) if changes_health else None
        with actor_choices(combat, [actor]):
            if command == "note":
                if operation == "remove":
                    await InitTracker.note_remove.callback(None, ctx, name)
                else:
                    await InitTracker.note.callback(None, ctx, name, note=tail)
            elif command == "status":
                await InitTracker.status.callback(None, ctx, name, *argsplit(tail))
            elif command == "remove":
                await InitTracker.remove_combatant.callback(None, ctx, name=name)
            elif command == "thp":
                if not tail:
                    raise InvalidArgument("Supply a temporary HP value.")
                await InitTracker.thp.callback(None, ctx, name, thp=tail)
            elif operation == "max":
                await InitTracker.init_hp_max.callback(None, ctx, name, hp=tail or None)
            elif operation == "set":
                if not tail:
                    raise InvalidArgument("Supply an HP value.")
                await InitTracker.init_hp_set.callback(None, ctx, name, hp=tail)
            else:
                await InitTracker.hp.callback(None, ctx, name, hp=tail or None)
        save_player_health(ctx, before)

    async def effect(self, ctx, combat, raw):
        target, remaining = split_word(raw)
        effect_name, flags = split_word(remaining)
        if not target or not effect_name:
            raise InvalidArgument("Use `!init effect <combatant> <effect name>`.")
        parsed = argparse(flags)
        actors = [await self.router.find_actor(ctx, combat, name) for name in [target, *parsed.get("t")]]
        if tickon := parsed.last("tickon"):
            actors.append(await self.router.find_actor(ctx, combat, tickon, groups=False))
        parent_actor = parent_effect = None
        if parent := parsed.last("parent"):
            parent_name, separator, parent_effect_name = parent.partition("|")
            if not separator or not parent_name or not parent_effect_name:
                raise InvalidArgument("`parent` arg must be formatted `COMBATANT|EFFECT_NAME`")
            parent_actor = await self.router.find_actor(ctx, combat, parent_name, groups=False)
            actors.append(parent_actor)
            parent_effect = await self.router.choose(ctx, parent_actor.get_effects(), parent_effect_name,
                                                       lambda effect: effect.name, "parent effect")
        targets = [member for actor in actors[:1 + len(parsed.get("t"))]
                   for member in (actor.get_combatants() if isinstance(actor, CombatantGroup) else [actor])]
        async def select_parent(*_args, **_kwargs):
            return parent_effect

        with ExitStack() as scope:
            scope.enter_context(actor_choices(combat, actors))
            if parent_actor is not None:
                scope.enter_context(patch.object(parent_actor, "select_effect", select_parent))
            await InitTracker.effect.callback(None, ctx, target, effect_name, args=flags)
        choices = native_components(ctx, effect_controls(targets))
        if choices:
            ctx.messages[-1]["components"] = choices

    async def remove_effect(self, ctx, combat, raw):
        name, tail = split_word(raw)
        if not name:
            raise InvalidArgument("Supply a combatant or group name.")
        actor = await self.router.find_actor(ctx, combat, name)
        targets = actor.get_combatants() if isinstance(actor, CombatantGroup) else [actor]
        effect_name = " ".join(argsplit(tail))
        plans = []
        for target in targets:
            effects = target.get_effects()
            if not effects:
                plans.append((target, None, False))
            elif not effect_name:
                confirmed = await self.confirm(ctx, f"Remove all effects ({len(effects)}) from {target.name}?",
                                               "Remove all effects")
                plans.append((target, None, confirmed))
            else:
                selected = await self.router.choose(ctx, effects, effect_name, lambda effect: effect.name, "effect")
                confirmed = (selected.name.casefold() == effect_name.casefold() or
                             await self.confirm(ctx, f"Remove {selected.name} from {target.name}?", "Remove effect"))
                plans.append((target, selected, confirmed))

        messages = []
        for target, effect, confirmed in plans:
            if not target.get_effects():
                messages.append(f"{target.name} has no effects to remove.")
            elif effect is None:
                if confirmed:
                    target.remove_all_effects()
                    messages.append(f"All effects removed from {target.name}.")
                else:
                    messages.append(f"No effects removed from {target.name}.")
            elif confirmed:
                children = len(effect.children)
                effect.remove()
                messages.append(f"Effect {effect.name} removed from {target.name}.")
                if children:
                    messages.append(f"Also removed {children} child effects.")
            else:
                messages.append(f"{effect.name} not removed from {target.name}.")
        await ctx.send("\n".join(messages))
        await combat.final(ctx)

    async def action(self, ctx, combat, command, raw):
        actor = combat.current_combatant
        named = None
        if command.startswith("offturn"):
            named, raw = split_word(raw)
            if not named:
                raise InvalidArgument("Specify a combatant name.")
            actor = await self.router.find_actor(ctx, combat, named)
            command = command.removeprefix("offturn")
        if actor is None:
            await ctx.send(f"You must start combat with `{ctx.prefix}init next` first.")
            return
        selector, flags = split_word(raw)
        if command == "attack" and (not selector or selector.casefold() == "list"):
            await InitTracker._attack_list(ctx, actor, *argsplit(flags))
        elif not selector:
            raise InvalidArgument(f"Supply a {command} name.")
        elif command in {"check", "save"}:
            await self._check(ctx, actor, command, selector, flags, named)
        else:
            await self._attack_or_cast(ctx, combat, actor, command, selector, flags)

    async def _check(self, ctx, actor, command, selector, flags, named):
        if isinstance(actor, CombatantGroup):
            await ctx.send(f"Groups cannot make {'checks' if command == 'check' else 'saves'}.")
            return
        if command == "check":
            key = await self.router.choose(
                ctx, SKILL_NAMES, selector, camel_to_title, "skill", label=camel_to_title,
            )
        parsed = argparse(await self.router.parse_snippets(ctx, flags, base_args=[named, selector]))
        embed = disnake.Embed(color=actor.get_color())
        if command == "check":
            checkutils.run_check(key, actor, parsed, embed)
        else:
            checkutils.run_save(selector, actor, parsed, embed)
        await send_embed(ctx, embed, parsed)

    async def _attack_or_cast(self, ctx, combat, actor, command, selector, flags):
        if isinstance(actor, CombatantGroup) and command == "cast":
            members = actor.get_combatants()
            if len(members) == 1:
                actor = members[0]
            else:
                actor = await self.router.chooser.choose(ctx, members, kind="caster", label=lambda member: member.name)
        readable_character = (actor.character if isinstance(actor, PlayerCombatant)
                              and actor.character_owner == str(ctx.author.id) else None)
        parsed = argparse(await self.router.parse_snippets(
            ctx, flags, character=readable_character, statblock=actor, base_args=[actor.name, selector],
        ))
        if command == "cast":
            await self._cast(ctx, combat, actor, selector, parsed)
        else:
            await self._attack(ctx, combat, actor, selector, parsed)

    async def _cast(self, ctx, combat, actor, name, parsed):
        known = None if parsed.last("i", type_=bool) else actor.spellbook
        try:
            spell = await self.router.choose_spell(ctx, name, known=known)
        except InvalidArgument:
            if known is None:
                raise
            await ctx.send(f"No matching spells found in {actor.name}'s spellbook. Cast again "
                           "with the `-i` argument to ignore restrictions!")
            return
        ctx.nlp_caster = actor
        targets = await self.router.find_targets(ctx, parsed)
        from character_commands import cast_and_save_resources
        result = await cast_and_save_resources(ctx, self.router.chooser, spell, actor, targets, parsed, combat)
        result.embed.colour = actor.get_color()
        await send_embed(ctx, result.embed, parsed, components=effect_controls([actor, *targets]))

    async def _attack(self, ctx, combat, actor, name, parsed):
        caster = actor
        if "custom" in parsed:
            if isinstance(actor, CombatantGroup):
                caster = actor.get_combatants()[0]
            attack = Attack.new(name=name, bonus_calc="0", damage_calc="0")
        elif isinstance(actor, CombatantGroup):
            choices = [(member, attack) for member in actor.get_combatants() for attack in member.attacks]
            caster, attack = await self.router.choose(ctx, choices, name, lambda item: f"{item[1].name} ({item[0].name})",
                                                      "action", label=lambda item: f"{self.router.attack_label(item[1])} · {item[0].name}")
        else:
            actions = [action for action in actor.character.actions if action.automation is not None] if isinstance(
                actor, PlayerCombatant
            ) else []
            attack = await self.router.choose(ctx, [*actor.attacks, *actions], name, lambda item: item.name, "action",
                                              label=self.router.attack_label)
        ctx.nlp_caster = caster
        targets = await self.router.find_targets(ctx, parsed)
        embed = disnake.Embed(color=actor.get_color())
        from character_commands import run_action_and_save_resources
        await run_action_and_save_resources(ctx, embed, parsed, caster, attack, targets, combat)
        await send_embed(ctx, embed, parsed, components=effect_controls([caster, *targets]))
