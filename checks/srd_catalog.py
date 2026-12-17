"""Verify the local SRD fixtures and representative native spell executions."""

import asyncio
from copy import deepcopy

import d20
from gamedata import Monster

from localstate import spell_from
from router import Router
from srd import catalog


def check_monster_dice(monsters):
    for monster in monsters:
        for action in monster.attacks:
            nodes = action.to_dict()["automation"]
            while nodes:
                node = nodes.pop()
                if node["type"] in ("roll", "damage"):
                    expression = node.get("dice") or node["damage"]
                    d20.parse(expression.replace("{srdDamage}", "10"))
                for key in ("effects", "success", "fail", "hit", "miss", "onTrue", "onFalse"):
                    nodes.extend(node.get(key, []))


async def main():
    spell_records = catalog("srd51-spells.json")
    monster_records = catalog("srd51-monsters.json")
    spells = [spell_from(record["data"]) for record in spell_records]
    monsters = [Monster.from_data(deepcopy(record)) for record in monster_records]
    assert len(spells) == len(monsters) == 319
    assert sum(any(node["type"] != "text" for node in record["data"]["automation"]) for record in spell_records) == 40
    assert all(spell.automation is not None for spell in spells)
    assert next(spell for spell in spells if spell.name == "Eldritch Blast").classes == ["Warlock"]
    assert next(monster for monster in monsters if monster.name == "Horned Devil").hp == 178
    dragon = next(monster for monster in monsters if monster.name == "Adult Red Dragon")
    bite = next(attack for attack in dragon.attacks if attack.name == "Bite")
    bite_target = next(node for node in bite.to_dict()["automation"] if node["type"] == "target")
    assert any("2d6 [fire]" == effect["damage"] for effect in bite_target["effects"][0]["hit"])
    archmage = next(monster for monster in monsters if monster.name == "Archmage")
    assert archmage.spellbook.get_slots(1) == 4 and "Disguise Self" in archmage.spellbook.at_will
    automated_multiattack = {
        monster.name for monster in monsters for attack in monster.attacks
        if attack.name == "Multiattack" and attack.to_dict()["automation"][0]["type"] == "condition"
    }
    assert automated_multiattack == {
        "Black Bear", "Brown Bear", "Dretch", "Ettin", "Gargoyle", "Giant Badger", "Griffon",
        "Harpy", "Hippogriff", "Owlbear", "Polar Bear", "Unicorn", "Vrock", "Bandit Captain", "Centaur",
    }
    check_monster_dice(monsters)

    router = Router()
    context = {"serverId": "2001", "channelId": "3099", "userId": "1001", "characterId": "mage"}
    prepared = {"Fireball", "Cure Wounds", "Magic Missile", "Ice Storm", "Wish", "Eldritch Blast"}
    workspace = {
        "users": [{"id": "1001", "name": "Mage"}],
        "spells": spell_records,
        "characters": [{
            "id": "mage", "name": "Mage", "hp": 18, "maxHp": 18, "ac": 10, "proficiency": 2,
            "spellMod": 3, "spellDc": 13, "spellAttackBonus": 5,
            "spellSlots": {str(level): {"current": 2, "max": 2} for level in range(1, 5)},
            "spellIds": [record["id"] for record in spell_records if record["data"]["name"] in prepared],
        }],
    }

    async def execute(text, faces=(), expected_hp=None):
        reply = await router.execute({"text": text, "faces": list(faces), "context": context, "workspace": workspace})
        assert reply["ok"] and reply["rolls"] == list(faces), (text, reply["messages"], reply["rolls"])
        if expected_hp:
            hp = {actor["name"]: actor["hp"] for actor in reply["state"]["combatants"]}
            assert all(hp[name] == value for name, value in expected_hp.items()), (text, hp, reply["messages"])

    await execute("!i begin")
    await execute("!i join -p 20")
    await execute("!i add 0 Ally -p 10 -ac 10 -hp 40")
    await execute("!i add 0 Enemy -p 9 -ac 10 -hp 40")
    await execute("!i next")
    await execute("!cast Fireball -t Ally -t Enemy", [3] * 8 + [1, 20], {"Ally": 16, "Enemy": 28})
    await execute('!cast "Cure Wounds" -t Ally -l 2', [4, 5], {"Ally": 28})
    await execute('!cast "Magic Missile" -t Enemy', [4], {"Enemy": 13})
    await execute('!cast "Ice Storm" -t Ally -t Enemy', [4, 4, 3, 3, 3, 3, 1, 20], {"Ally": 8, "Enemy": 3})
    await execute("!cast Wish -t Ally -i", expected_hp={"Ally": 8})
    await execute('!cast "Eldritch Blast" -t Ally', [10, 4], {"Ally": 4})
    print("Validated the native SRD catalog, monster dice expressions, and six representative spell casts.")


if __name__ == "__main__":
    asyncio.run(main())
