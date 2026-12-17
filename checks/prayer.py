"""Compare the Prayer of Mending homebrew through native and simulator commands."""

import argparse
import asyncio
from copy import deepcopy
import json
from pathlib import Path

from engine import Battle
from cogs5e.models.sheet.spellcasting import SpellbookSpell
from cogs5e.utils.actionutils import cast_spell
from gamedata import Spell
from utils.argparser import argparse as avrae_args

from bridge import dispatch
from srd import ensure_unarmed_strike


SPELL = "Prayer of Mending"
WARD = f"{SPELL} Ward [Cleric]"
MEND = f"Mend ({SPELL})"
CHARACTERS = ("Cleric", "First Ally", "Second Ally")


def summarize(names, read):
    return {name: read(name) for name in names}


def describe_effects(actors):
    """Compare each ward's parent and child links without comparing generated IDs."""
    locations = {(actor_id, effect["id"]): f'{name}: {effect["name"]}'
                 for actor_id, name, effects in actors for effect in effects}

    def locate(reference):
        if reference is None:
            return None
        return locations[(reference["combatant_id"], reference["effect_id"])]

    return {name: [
        {"name": effect["name"], "description": effect["desc"], "duration": effect["duration"],
         "parent": locate(effect["parent"]), "children": [locate(child) for child in effect["children"]]}
        for effect in effects
    ] for _, name, effects in actors}


def native_steps(definition, level, dice):
    battle = Battle()
    cleric = battle.actor("Cleric", hp=24, spell_mod=3, spell_slots={3: 2, 4: 1}, initiative=20)
    first = battle.actor("First Ally", hp=12, max_hp=80, initiative=19)
    second = battle.actor("Second Ally", hp=10, max_hp=80, initiative=18)
    players = dict(zip(CHARACTERS, (cleric, first, second)))
    for actor in players.values():
        ensure_unarmed_strike(actor)

    def view(name):
        actor = players[name]
        return {
            "hp": actor.hp,
            "slots": actor.spellbook.get_slots(level),
            "effects": [effect.name for effect in actor.get_effects()],
            "actions": [attack.name for attack in actor.attacks],
        }

    def capture(embed):
        actors = [(actor.id, name, actor.to_dict()["effects"]) for name, actor in players.items()]
        return summarize(CHARACTERS, view), describe_effects(actors), embed

    steps = []
    battle.advance_turn()
    spell = Spell.from_homebrew(deepcopy(definition), source="Local tome")
    cleric.spellbook.spells.append(SpellbookSpell(spell.name, level=spell.level))
    args = avrae_args("" if level == 3 else f"-l {level}")
    cast = asyncio.run(cast_spell(spell, battle.ctx, cleric, [first], args, battle.combat))
    assert cast.success
    steps.append(capture(cast.embed.to_dict()))
    for index, faces in enumerate(dice):
        former, later = (first, second) if index % 2 == 0 else (second, first)
        targets = [] if index == len(dice) - 1 else [later]
        outcome = battle.action(former, MEND, targets=targets, args="-d 12", dice=[faces])
        steps.append(capture(outcome.embed))
    return steps


async def simulator_steps(definition, level, dice):
    workspace = {
        "channels": [{"id": f"prayer-{level}", "characterScope": f"prayer-{level}"}],
        "characters": [
            {"id": "cleric", "name": "Cleric", "hp": 24, "maxHp": 24, "spellMod": 3,
             "spellSlots": {"3": {"current": 2, "max": 2}, "4": {"current": 1, "max": 1}},
             "spellIds": ["prayer"]},
            {"id": "first", "name": "First Ally", "hp": 12, "maxHp": 80},
            {"id": "second", "name": "Second Ally", "hp": 10, "maxHp": 80},
        ],
        "users": [
            {"id": "1001", "name": "Cleric", "characterId": "cleric"},
            {"id": "1002", "name": "First Ally", "characterId": "first"},
            {"id": "1003", "name": "Second Ally", "characterId": "second"},
        ],
        "spells": [{"id": "prayer", "data": definition}],
    }

    async def invoke(op, data):
        return json.loads(await dispatch(op, json.dumps(data)))

    validated = await invoke("validate", {"text": json.dumps(definition), "kind": "spell", "format": "json"})
    assert validated["data"] == definition

    async def execute(text, actor=0, faces=()):
        user = workspace["users"][actor]
        context = {
            "serverId": "2001", "channelId": f"prayer-{level}", "userId": user["id"],
            "characterId": user["characterId"], "userName": user["name"],
        }
        result = await invoke("execute", {"text": text, "workspace": workspace, "context": context, "faces": faces})
        assert result["ok"], (text, result["messages"])
        assert result["rolls"] == list(faces), (text, result["rolls"])
        return result

    def extract(result):
        actors = {actor["name"]: actor for actor in result["state"]["combatants"]}

        def view(name):
            actor = actors[name]
            return {
                "hp": actor["hp"],
                "slots": actor["details"]["spellbook"]["slots"].get(str(level), 0),
                "effects": actor["effects"],
                "actions": actor["actions"],
            }
        embeds = [message["embed"] for message in result["messages"] if message.get("embed")]
        assert len(embeds) == 1, result["messages"]
        effect_states = [(actor["id"], name, actor["details"]["effects"]) for name, actor in actors.items()]
        return summarize(CHARACTERS, view), describe_effects(effect_states), embeds[0]

    await execute("!init begin")
    for actor, initiative in enumerate((20, 19, 18)):
        await execute(f"!init join -p {initiative}", actor)
    await execute("!init next")
    upcast = "" if level == 3 else f" -l {level}"
    cast = await execute(f'!cast "{SPELL}" -t "First Ally"{upcast}')
    steps = [extract(cast)]
    for index, die in enumerate(dice):
        actor = index % 2 + 1
        target = "" if index == len(dice) - 1 else f' -t "{CHARACTERS[3 - actor]}"'
        steps.append(extract(await execute(f'!a "{MEND}"{target} -d 12', actor, [die])))
    return steps


def embed_content(embed):
    return embed["title"], embed["fields"], embed["footer"]["text"]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("spell", type=Path, help="Dashboard JSON export for Prayer of Mending")
    args = parser.parse_args()
    definition = json.loads(args.spell.read_text(encoding="utf-8"))
    for level, dice in ((3, [4, 1, 8, 2, 6]), (4, [4, 1, 8, 2, 6, 5])):
        native = native_steps(definition, level, dice)
        simulator = asyncio.run(simulator_steps(definition, level, dice))
        for index, ((expected_state, expected_effects, expected_embed), (state, effects, embed)) in enumerate(
            zip(native, simulator, strict=True)
        ):
            assert state == expected_state, (level, index, expected_state, state)
            assert effects == expected_effects, (level, index, expected_effects, effects)
            assert embed_content(embed) == embed_content(expected_embed), (level, index, expected_embed, embed)
        first = simulator[1][0]
        assert first["First Ally"]["hp"] == 19
        assert first["Second Ally"]["effects"] == [WARD]
        assert set(first["Second Ally"]["actions"]) == {"Unarmed Strike", MEND}
        final, _, _ = simulator[-1]
        assert all(not actor["effects"] for actor in final.values())
        print(f"Level {level}: slot, {len(dice)} heals, ward state and native embed content match. Final HP:",
              {name: final[name]["hp"] for name in CHARACTERS})


if __name__ == "__main__":
    main()
