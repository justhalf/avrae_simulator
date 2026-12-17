"""Validate the archived !addAttack catalog and run representative local assignments."""

import asyncio
from pathlib import Path
import json
import re

from localstate import attack_from
from router import Router


async def main():
    fixture = Path(__file__).resolve().parents[1] / "dist" / "fixtures" / "er-addattack-actions.json"
    records = json.loads(fixture.read_text(encoding="utf-8"))
    assert len(records) == len({record["id"] for record in records}) == 82
    assert len({record["compendium"]["entry"] for record in records}) == 63
    assert all(re.fullmatch(r"[0-9a-f]{64}", record["compendium"]["sha256"]) for record in records)
    assert sum(bool(record["compendium"]["setup"]["counters"]) for record in records) == 50
    assert sum(bool(record["compendium"]["dependencies"]["spellIds"]) for record in records) == 11
    assert sum(bool(record["compendium"]["dependencies"]["textEntities"]) for record in records) == 3
    for record in records:
        assert attack_from(record["data"]).name == record["data"]["name"]

    action = {record["data"]["name"]: record for record in records}
    assert action["Wand of Magic Missiles"]["compendium"]["dependencies"]["spellIds"] == [2176]
    assert action["Acid"]["compendium"]["setup"]["counters"][0]["name"] == "Acid (vial)"
    assert action["Bag of Ball Bearings"]["compendium"]["setup"] == {"counters": [], "cvars": []}

    router = Router()
    workspace = {
        "automations": records,
        "characters": [{
            "id": "alchemist", "name": "Alchemist", "hp": 20, "maxHp": 20, "ac": 13,
            "stats": {"dexterity": 16}, "proficiency": 2,
            "automationIds": [action["Acid"]["id"], action["Bag of Ball Bearings"]["id"]],
            "counters": [{"name": "Acid (vial)", "min": 0, "max": 5, "value": 1}],
        }],
        "users": [{"id": "1001", "name": "Tester", "characterId": "alchemist"}],
    }
    context = {"userId": "1001", "serverId": "2001", "channelId": "3001", "characterId": "alchemist"}

    async def execute(text, faces=()):
        reply = await router.execute({"text": text, "workspace": workspace, "context": context, "faces": list(faces)})
        assert reply["ok"] and reply["rolls"] == list(faces), (text, reply)
        return reply

    await execute("!i begin")
    await execute("!i join -p 20")
    await execute("!i add 0 Dummy -p 10 -ac 10 -hp 25")
    await execute("!i next")
    acid = await execute("!a Acid -t Dummy", [15, 3, 4])
    assert next(combatant for combatant in acid["state"]["combatants"] if combatant["name"] == "Dummy")["hp"] == 18
    assert "0/5" in repr(acid["messages"])
    bearings = await execute('!a "Bag of Ball Bearings" -t Dummy -dc 10', [1])
    assert "Prone" in next(combatant for combatant in bearings["state"]["combatants"] if combatant["name"] == "Dummy")["effects"]
    print("All 82 ER actions validated. Acid and Ball Bearings ran from locally assigned archived action records.")


if __name__ == "__main__":
    asyncio.run(main())
