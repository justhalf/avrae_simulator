"""Native spell effects persist only to the involved authored characters."""
import asyncio
from copy import deepcopy

from router import Router


async def main():
    hero = {"id": "hero", "name": "Hero", "ownerId": "p1", "hp": 12, "maxHp": 20,
            "spellIds": ["spark"], "counters": [{"name": "Battery", "value": 3, "max": "3"}]}
    ally = {"id": "ally", "name": "Ally", "ownerId": "p2", "hp": 0, "maxHp": 10,
            "deathSaves": {"successes": 1, "fails": 2},
            "counters": [{"name": "On HP", "value": 0, "max": "2", "reset": "hp"}]}
    idle = {"id": "idle", "name": "Idle", "ownerId": "p2", "hp": 2, "maxHp": 10}
    spark = {"name": "Test Spark", "level": 0, "school": "V", "casttime": "1 action",
             "range": "30 feet", "components": {"verbal": True}, "duration": "Instantaneous",
             "description": "Heal the target and shield the caster.",
             "automation": [
                 {"type": "counter", "counter": "Battery", "amount": "1"},
                 {"type": "target", "target": "self", "effects": [{"type": "temphp", "amount": "3"}]},
                 {"type": "target", "target": "each",
                  "effects": [{"type": "damage", "damage": "-4 [heal]", "fixedValue": True}]},
             ]}
    scorch = {**spark, "name": "Test Scorch", "automation": [
        {"type": "target", "target": "each", "effects": [{"type": "damage", "damage": "5 [fire]"}]},
    ]}
    sheets = {row["id"]: row for row in (hero, ally, idle)}
    ws = {"characters": list(sheets.values()), "channels": [{"id": "copy", "characterScope": "copy"}],
          "spells": [{"id": "spark", "name": "Test Spark", "data": spark},
                     {"id": "scorch", "name": "Test Scorch", "data": scorch}]}
    owner = {"serverId": "s", "channelId": "battle", "userId": "p1", "characterId": "hero"}
    peer = {**owner, "userId": "p2", "characterId": "ally"}
    guest = {**owner, "userId": "p3", "characterId": None}
    router = Router()

    async def cmd(text, expected=(), *, ctx=owner, ok=True):
        result = await router.execute({"text": text, "context": ctx, "workspace": deepcopy(ws)})
        assert result["ok"] == ok, (text, result["messages"])
        updates = result.get("characterHealthUpdates", [])
        assert {u["id"]: u for u in updates} == {u["id"]: u for u in expected}, (
            text, updates, expected, result["messages"])
        for u in updates:
            sheet = sheets[u["id"]]
            sheet.update({key: u[key] for key in ("hp", "tempHp", "deathSaves") if key in u})
            for counter in sheet.get("counters", []):
                counter["value"] = u.get("counterValues", {}).get(counter["name"], counter["value"])
        return result

    await cmd('!cast "Test Spark" -with invalid', ok=False)
    await cmd('!cast "Test Spark"', [{"id": "hero", "tempHp": 3, "counterValues": {"Battery": 2}}])
    await cmd("!i begin")
    await cmd("!i join -p 15")
    await cmd("!i join -p 10", ctx=peer)
    await cmd("!i join -p 8", ctx={**peer, "characterId": "idle"})
    await cmd('!i add 0 "Test NPC" -p 5 -hp 3 -max 10')
    await cmd("!i next")
    await cmd('!i cast "Test Spark" -t Ally', ctx=guest, ok=False)
    result = await cmd('!i cast "Test Spark" -t Ally -t "Test NPC"', [
        {"id": "hero", "counterValues": {"Battery": 1}},
        {"id": "ally", "encounterOwnerId": "p2", "hp": 4,
         "deathSaves": {"successes": 0, "fails": 0}, "counterValues": {"On HP": 2}},
    ])
    assert idle["hp"] == 2
    router = Router()
    router.runtime.load(result["runtime"])
    result = await cmd("!i list", ctx=peer)
    assert next(row for row in result["state"]["combatants"] if row["name"] == "Ally")["hp"] == 4
    await cmd('!i rc "Test NPC" "Test Scorch" -i -t Hero', ctx=guest, ok=False)
    await cmd('!i rc "Test NPC" "Test Scorch" -i -t Hero',
              [{"id": "hero", "hp": 10, "tempHp": 0}])
    # Reassignment invalidates the old initiative binding; never write through it.
    ally["ownerId"] = "other"
    await cmd('!i rc Hero "Test Spark" -i -t Ally', ok=False)
    assert ally["hp"] == 4
    ally["ownerId"] = "p2"
    replay = {**owner, "channelId": "copy"}
    await cmd('!cast "Test Spark"', ctx=replay)
    assert hero["counters"][0]["value"] == 1


if __name__ == "__main__":
    asyncio.run(main())
