"""Write supported health changes to the corresponding local sheets."""

from cogs5e.initiative.combatant import PlayerCombatant
from cogs5e.models.errors import InvalidArgument
from cogs5e.models.automation.effects.target import Target

from counter_setup import current_counter_values
from localstate import records, snowflake


def player_sheet_for_encounter_target(ctx, actor, *, include_copy=False):
    """Resolve a live initiative target without requiring ownership of that target."""
    if not isinstance(actor, PlayerCombatant) or actor.character is None:
        return None
    character = actor.character
    character_id = character.upstream
    spec = records(ctx.workspace, "characters").get(character_id)
    owner = (spec or {}).get("ownerId")
    if owner is not None and (str(snowflake(owner)) != str(character.owner)
                              or str(character.owner) != str(actor.character_owner)):
        raise InvalidArgument("This combatant belongs to a different sheet owner. Rejoin initiative before updating its resources.")
    if (ctx.character_scope and not include_copy) or not spec or owner is None:
        return None
    return character, spec, owner


def player_sheet_for_encounter_edit(ctx, combat, actor, operation, *, include_copy=False):
    sheet = player_sheet_for_encounter_target(ctx, actor, include_copy=include_copy)
    if isinstance(actor, PlayerCombatant) and actor.character is not None:
        authorized = {actor.controller_id, combat.dm_id, int(actor.character.owner)}
        if ctx.author.id not in authorized:
            raise InvalidArgument(f"Only the player, the combatant's controller, or the combat DM can {operation}.")
    return sheet


def capture_player_health(ctx, combat, actor):
    sheet = player_sheet_for_encounter_edit(ctx, combat, actor, "edit this player's HP")
    return capture_sheet_health(sheet)


def capture_sheet_health(sheet):
    if sheet is None:
        return None
    character, _, owner = sheet
    return character, owner, health(character), current_counter_values(character)


def health(character):
    return {"hp": character.hp, "tempHp": character.temp_hp, "deathSaves": character.death_saves.to_dict()}


def save_player_health(ctx, before, *, promote_legacy=False):
    if before is None:
        return
    character, owner, old_health, old_counters = before
    character_id = character.upstream
    fields = {key: value for key, value in health(character).items() if value != old_health[key]}
    if fields:
        ctx.stage_sheet_health(character_id=character_id, **fields)
    ctx.stage_sheet_counter_values(character, old_counters, character_id=character_id, promote_legacy=promote_legacy)
    pending = ctx.character_health_updates.get(character_id)
    if pending and owner != ctx.user_key:
        pending["encounterOwnerId"] = owner


def effect_button_targets(effect, automation):
    """Resolve only the linked targets this button can actually address.

    Native automation resolves the same direct parent/children from the effect,
    not from textual target args. Do not send these as args to the native runner.
    """
    pending = list(automation.effects)
    scopes = set()
    while pending:
        node = pending.pop()
        if isinstance(node, Target):
            scopes.add(node.target)
        pending.extend(node.children)
    links = []
    if "parent" in scopes and (parent := effect.get_parent_effect()) is not None:
        links.append(parent)
    if "children" in scopes:
        links.extend(effect.get_children_effects())
    return [link.combatant for link in links if link.combatant is not None]
