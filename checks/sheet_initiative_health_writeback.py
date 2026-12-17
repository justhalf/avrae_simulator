"""Cover explicit initiative HP changes, authorization, and scenario isolation."""
import asyncio
from copy import deepcopy

from cogs5e.models.errors import InvalidArgument
from router import Router


async def main():
    hero = {"id": "hero", "name": "Hero", "ownerId": "p1", "hp": 10, "maxHp": 20, "tempHp": 2,
            "deathSaves": {"successes": 1, "fails": 0},
            "counters": [{"name": "On HP", "value": 0, "max": "2", "reset": "hp"}]}
    ally = {"id": "ally", "name": "Ally", "ownerId": "p2", "hp": 5, "maxHp": 12}
    sheets = {row["id"]: row for row in [hero, ally]}
    ws = {"characters": list(sheets.values()), "channels": [{"id": "copy", "characterScope": "copy"}]}
    owner = {"serverId": "server", "channelId": "battle", "userId": "p1", "characterId": "hero"}
    peer = {**owner, "userId": "p2", "characterId": "ally"}
    guest = {**owner, "userId": "p3", "characterId": None}
    router = Router()

    def apply(result, expected=None, ok=True):
        assert result["ok"] == ok, result["messages"]
        changes = result.get("characterHealthUpdates", [])
        wanted = expected if isinstance(expected, list) else ([expected] if expected else [])
        assert changes == wanted, (changes, wanted, result["messages"])
        for entry in changes:
            sheet = sheets[entry["id"]]
            for key in ("hp", "tempHp", "deathSaves"):
                if key in entry:
                    sheet[key] = entry[key]
            for row in sheet.get("counters", []):
                row["value"] = entry.get("counterValues", {}).get(row["name"], row["value"])
        return result

    async def cmd(text, expected=None, *, ctx=owner, ok=True):
        return apply(await router.execute({"text": text, "context": ctx, "workspace": deepcopy(ws)}), expected, ok)

    def actor(result, name):
        return next(c for c in result["state"]["combatants"] if c["name"] == name)

    await cmd("!i begin")
    await cmd("!i join -p 12")
    await cmd("!i join -p 9", ctx=peer)
    await cmd('!i add 0 "Test NPC" -p 8 -hp 9')
    await cmd("!i hp Hero")
    await cmd("!i opt Hero -hp invalid -note unchanged", ok=False)
    await cmd("!i opts Hero -hp", ok=False)
    await cmd("!i opt Hero -hp 3", {"id": "hero", "hp": 3,
              "deathSaves": {"successes": 0, "fails": 0}, "counterValues": {"On HP": 2}})
    await cmd("!i hp Hero mod -3", {"id": "hero", "hp": 2, "tempHp": 0})
    await cmd("!i hp set Hero 2")
    await cmd("!i thp Hero 4", {"id": "hero", "tempHp": 4})
    r = await cmd("!i hp max Hero 28")
    assert actor(r, "Hero")["maxHp"] == 28 and hero["maxHp"] == 20
    await cmd("!i hp Hero max", {"id": "hero", "hp": 28})
    r = await cmd("!i hp set Ally 8", {"id": "ally", "hp": 8, "encounterOwnerId": "p2"})
    await cmd("!i hp set Ally 1", ctx=guest, ok=False)
    await cmd('!i hp set "Test NPC" 6', ctx=guest)
    edit = {"id": actor(r, "Ally")["id"], "patch": {"hp": 7, "tempHp": 2}, "workspace": deepcopy(ws)}
    try:
        router.edit({**edit, "context": guest})
    except InvalidArgument:
        pass
    else:
        raise AssertionError("Inspector must deny an unrelated persona's player HP edit")
    r = apply(router.edit({**edit, "context": owner}),
              {"id": "ally", "hp": 7, "tempHp": 2, "encounterOwnerId": "p2"})
    router = Router()
    router.runtime.load(r["runtime"])
    state = await cmd("!i list")
    assert actor(state, "Ally")["hp"] == 7 and actor(state, "Ally")["tempHp"] == 2
    await cmd("!i opt Ally -max 19")
    assert ally["maxHp"] == 12
    await cmd("!i opt Ally -hp +2", {"id": "ally", "hp": 9}, ctx=peer)
    await cmd("!i opt Ally -hp 9")
    await cmd('!i opt "Test NPC" -hp 4', ctx=guest)
    await cmd("!i opt Hero -group Pair")
    await cmd("!i opt Ally -group Pair", ctx=peer)
    await cmd("!i opt Pair -hp 4 -note blocked", ctx=peer, ok=False)
    r = await cmd("!i opt Pair -hp 4 -max 30", [
        {"id": "hero", "hp": 4},
        {"id": "ally", "hp": 4, "encounterOwnerId": "p2"},
    ])
    assert all(actor(r, name)["maxHp"] == 30 for name in ("Hero", "Ally"))
    assert hero["maxHp"] == 20 and ally["maxHp"] == 12

    replay = {**owner, "channelId": "copy"}
    await cmd("!i begin", ctx=replay)
    await cmd("!i join -p 10", ctx=replay)
    state = await cmd("!i opt Hero -hp 1", ctx=replay)
    assert actor(state, "Hero")["hp"] == 1 and hero["hp"] == 4


if __name__ == "__main__":
    asyncio.run(main())
