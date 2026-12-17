"""Exercise native command suspension with local transcript choices."""

import asyncio
from copy import deepcopy

from router import Router


def fixture():
    attack = {
        "_v": 2, "name": "Ember Strike",
        "automation": [{"type": "target", "target": "each", "effects": [{
            "type": "attack", "attackBonus": "5",
            "hit": [{"type": "damage", "damage": "1d6+3 [fire]"}], "miss": [],
        }]}],
    }
    spark = {
        "name": "Mending Spark", "level": 1, "school": "V", "casttime": "1 action", "range": "30 feet",
        "components": {"verbal": True}, "duration": "2 rounds", "description": "Grants Spark Ward.",
        "automation": [{"type": "target", "target": "each", "effects": [
            {"type": "ieffect2", "name": "Spark Ward", "duration": 2, "attacks": [{"attack": {
                "_v": 2, "name": "Release Spark", "verb": "uses", "proper": True,
                "automation": [{"type": "target", "target": "self", "effects": [
                    {"type": "temphp", "amount": "3"}, {"type": "remove_ieffect"},
                ]}],
            }}]},
        ]}],
    }
    ward = deepcopy(spark)
    ward["name"] = "Mending Word"
    ward["automation"][0]["effects"][0]["name"] = "Word Ward"
    return {
        "channels": [{"id": "battle"}, {"id": "lobby"}],
        "characters": [
            {"id": "aster", "name": "Aster", "hp": 24, "maxHp": 24, "ac": 14,
             "spellSlots": {"1": {"current": 2, "max": 2}},
             "automationIds": ["strike"], "spellIds": ["spark", "word"]},
            {"id": "sentinel", "name": "Sentinel", "hp": 16, "maxHp": 16, "ac": 12},
        ],
        "automations": [{"id": "strike", "data": attack}],
        "spells": [{"id": "spark", "data": spark}, {"id": "word", "data": ward}],
        "scripts": [],
    }


def controls(result):
    assert result.get("selection"), result
    return {button["label"]: button["id"] for button in result["messages"][-1]["components"]}


def actor(result, name):
    return next(value for value in result["state"]["combatants"] if value["name"] == name)


async def main():
    workspace = fixture()
    context = {"serverId": "lab", "channelId": "battle", "userId": "player", "characterId": "aster"}
    other_player = {**context, "userId": "guest", "characterId": "sentinel"}
    other_channel = {**context, "channelId": "lobby"}
    router = Router()

    async def command(text, faces=None, scope=None):
        return await router.execute({
            "text": text, "faces": faces, "context": scope or context, "workspace": workspace,
        })

    async def click(component, scope=None, faces=None):
        return await router.interact({
            "componentId": component, "faces": faces, "context": scope or context, "workspace": workspace,
        })

    for text in ("!init begin", "!init join -p 20", '!init add 0 "Guard North" -p 11 -ac 12 -hp 20',
                 '!init add 0 "Guard South" -p 10 -ac 12 -hp 20', "!init next"):
        result = await command(text)
        assert result["ok"], result["messages"]

    pending = await command('!init a "Ember Strike" -t Guard', [16, 4])
    pick = controls(pending)["2. Guard South · initiative 10"]
    assert not (await click(pick, other_player))["ok"]
    assert not (await click(pick, other_channel))["ok"]
    assert (await command("!r 1d20", [3], other_channel))["rolls"] == [3]
    result = await click(pick)
    assert result["ok"] and result["rolls"] == [16, 4]
    assert actor(result, "Guard North")["hp"] == 20 and actor(result, "Guard South")["hp"] == 13
    assert result["messages"][0]["components"] == []
    assert result["messages"][0]["replaceMessageId"] == pending["selection"]["id"]
    assert not (await click(pick))["ok"]

    await command('!init a "Ember Strike" -t Guard', [16, 4])
    canceled = await command("c")
    assert not canceled["ok"] and actor(canceled, "Guard North")["hp"] == 20
    stale = controls(await command('!init a "Ember Strike" -t Guard', [16, 4]))
    await command("!init next")
    invalidated = await click(stale["1. Guard North · initiative 11"])
    assert not invalidated["ok"] and invalidated["rolls"] == []
    assert actor(invalidated, "Guard North")["hp"] == 20
    await command("!init move Aster")

    spells = controls(await command("!init cast Mending -t Guard", []))
    assert "2. Mending Word · level 1" in spells
    targets = controls(await command("2"))
    assert "1. Guard North · initiative 11" in targets
    cast = await command("1")
    assert cast["ok"] and cast["messages"][-1]["embed"]["title"] == "Aster casts Mending Word!"
    assert "Word Ward" in actor(cast, "Guard North")["effects"]
    assert actor(cast, "Aster")["levelOneSlots"] == 1

    await command('!init cast "Mending Spark" -t "Guard North"', [])
    await command('!init move "Guard North"')
    duplicate = controls(await command('!init a "Release Spark"', []))
    spark = next(control for label, control in duplicate.items() if "Spark Ward" in label)
    spent = await click(spark)
    guard = actor(spent, "Guard North")
    assert spent["ok"] and guard["tempHp"] == 3 and guard["effects"] == ["Word Ward"]

    spell_lookup = controls(await command("!spell Mending"))
    spell_detail = await click(spell_lookup["1. Mending Spark · level 1"])
    assert spell_detail["ok"] and spell_detail["messages"][-1]["embed"]["title"] == "Mending Spark"
    original = await command('!sb remove "Mending Spark"')
    assert not original["ok"] and "Edit sheet spells in Characters" in original["messages"][-1]["content"]
    # Unlink from Characters before testing an add through the Playtest chooser.
    workspace["characters"][0]["spellIds"].remove("spark")
    spellbook = controls(await command("!spellbook add Mending"))
    added = await click(spellbook["1. Mending Spark · level 1"])
    assert added["ok"] and "Mending Spark" in str(added["messages"][-1]), added["messages"]
    assert "Mending Spark" in added["characterHealthUpdates"][0]["spellOverrideChanges"]

    await command("!init move Aster")
    replay = controls(await command('!init a "Ember Strike" -t Guard', []))
    complete = await click(replay["1. Guard North · initiative 11"], faces=[16, 4])
    assert complete["ok"] and complete["rolls"] == [16, 4]
    split = controls(await command('!init a "Ember Strike" -t Guard'))
    invalid = await click(split["1. Guard North · initiative 11"], faces=[])
    assert not invalid["ok"] and "requested another die" in invalid.get("diceMismatch", "")

    workspace["scripts"].append({
        "id": "alias-strike", "kind": "alias", "name": "alias-strike", "scope": "user",
        "ownerId": "player", "code": 'a <drac2>\nset_uvar("democount", get_uvar("democount", "") + "x")\n'
                                      'return \'"Ember Strike" -t Guard -d \' + str(roll("1d4"))\n</drac2>',
    })
    input_alias = await command("!alias-strike", [2, 16, 4])
    assert input_alias["rolls"] == [2] and input_alias["runtime"]["uvars"]["player"]["democount"] == "x"
    result_alias = await click(controls(input_alias)["1. Guard North · initiative 11"])
    assert result_alias["ok"] and result_alias["rolls"] == [16, 4]
    assert result_alias["runtime"]["uvars"]["player"]["democount"] == "x"
    print("Target, spell, linked action, cancellation, stale state and replay choices passed.")


if __name__ == "__main__":
    asyncio.run(main())
