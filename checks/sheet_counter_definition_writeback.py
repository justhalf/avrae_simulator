"""Verify counter creation, confirmed replacement, and targeted deletion."""
import asyncio
from copy import deepcopy

from router import Router


async def main():
    anchor = {"name": "Anchor", "value": 1, "max": "2", "desc": "Keep this"}
    hero = {"id": "hero", "ownerId": "player", "name": "Hero", "hp": 10, "maxHp": 10, "counters": [anchor]}
    other = {"id": "other", "ownerId": "other", "name": "Other", "hp": 9, "maxHp": 9,
             "counters": [{"name": "Test Pool", "value": 1, "max": "6"}]}
    ws = {"characters": [hero, other], "channels": [{"id": "replay", "characterScope": "replay"}]}
    ctx = {"serverId": "server", "channelId": "playtest", "userId": "player", "characterId": "hero"}
    router = Router()

    async def command(text, where=None):
        return await router.execute({"text": text, "context": {**ctx, **(where or {})}, "workspace": deepcopy(ws)})

    def apply(result, count):
        assert result["ok"], result["messages"]
        actual = result.get("characterHealthUpdates", [])
        assert len(actual) == (1 if count else 0), actual
        ops = actual[0]["counterDefinitions"] if count else []
        assert len(ops) == count and (not count or actual[0]["id"] == "hero"), actual
        for op in ops:
            matches = [i for i, row in enumerate(hero["counters"]) if row["name"].casefold() == op["name"].casefold()]
            if matches:
                index = matches[0]
                if op["profile"] is None:
                    hero["counters"].pop(index)
                else:
                    hero["counters"][index] = op["profile"]
            else:
                hero["counters"].append(op["profile"])
        return ops

    apply(await command('!cc create Broken -max not_an_expr'), 0)
    r = await command('!cc create "Test Pool" -min 0 -max 3 -value 1 -reset long -desc "Initial uses"')
    row = apply(r, 1)[0]["profile"]
    assert {key: row[key] for key in ["name", "value", "max", "reset", "desc"]} == {
        "name": "Test Pool", "value": 1, "max": "3", "reset": "long", "desc": "Initial uses"}
    router = Router()
    router.runtime.load(r["runtime"])
    pending = await command('!cc create "TEST POOL" -max 4 -value 2')
    assert pending["selection"]["status"] == "pending"
    apply(pending, 0)
    apply(await command("no"), 0)
    assert hero["counters"][1]["max"] == "3"
    pending = await command('!cc create "TEST POOL" -max 4 -value 2')
    assert pending["selection"]["status"] == "pending"
    row = apply(await command("yes"), 1)[0]["profile"]
    assert row["name"] == "TEST POOL" and row["value"] == 2 and row["max"] == "4"
    replay = await command('!cc remove "TEST POOL"', {"channelId": "replay"})
    apply(replay, 0)
    assert len(hero["counters"]) == 2
    bad_owner = await command('!cc delete "TEST POOL"', {"userId": "other"})
    assert not bad_owner["ok"] and not bad_owner.get("characterHealthUpdates")
    r = await command('!cc remove "TEST POOL"')
    assert apply(r, 1)[0]["profile"] is None
    router = Router()
    router.runtime.load(r["runtime"])
    r = await command("!cc list")
    assert hero["counters"] == [anchor] and other["counters"][0]["value"] == 1
    assert [c["name"] for c in r["runtime"]["characters"]["hero"]["consumables"]] == ["Anchor"]
    r = await command("!multiline !cc create Temp -max 3 -value 1\n!cc Temp +1")
    assert apply(r, 1)[0]["profile"]["value"] == 1
    assert r["characterHealthUpdates"][0]["counterValues"] == {"Temp": 2}


if __name__ == "__main__":
    asyncio.run(main())
