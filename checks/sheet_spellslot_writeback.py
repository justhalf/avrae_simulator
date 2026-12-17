"""Verify sheet spell-slot writes and preservation of an unrelated live pool."""
import asyncio
from copy import deepcopy

from router import Router
from srd import catalog


async def main():
    hero = {"id": "hero", "name": "Hero", "ownerId": "player", "hp": 10, "maxHp": 10,
            "spellSlots": {"1": {"current": 3, "max": 3}, "2": {"current": 2, "max": 2}},
            "pactSlots": {"level": 1, "current": 2, "max": 2}}
    bless = next(row for row in catalog("srd51-spells.json") if row["data"]["name"] == "Bless")
    hero["spellIds"] = [bless["id"]]
    workspace = {"characters": [hero], "spells": [bless], "channels": [
        {"id": "replay", "characterScope": "replay"},
    ]}
    ctx = {"serverId": "server", "channelId": "playtest", "userId": "player", "characterId": "hero"}

    async def run(router, text, *, expected=None, where=None, ok=True):
        result = await router.execute({"text": text, "context": {**ctx, **(where or {})},
                                       "workspace": deepcopy(workspace)})
        assert result["ok"] == ok, (text, result["messages"])
        assert result.get("characterHealthUpdates", []) == ([{"id": "hero", **expected}] if expected else []), (
            text, result.get("characterHealthUpdates", []), expected)
        if expected:
            hero["spellSlots"].update(expected.get("spellSlots", {}))
            if "pactSlots" in expected:
                hero["pactSlots"] = expected["pactSlots"]
        return result

    router = Router()
    await run(router, "!g ss")
    await run(router, "!sb slots 1")
    await run(router, "!g ss 1 999", ok=False)
    await run(router, "!g ss 1 -1", where={"userId": "guest"}, ok=False)
    # A level-two cast updates that sheet pool; the explicit level-one editor must not undo it.
    cast = await run(router, "!cast Bless -l 2",
                     expected={"spellSlots": {"2": {"current": 1, "max": 2}}})
    assert cast["runtime"]["characters"]["hero"]["spellbook"]["slots"]["2"] == 1
    await run(router, "!g ss 1 -1 nopact",
              expected={"spellSlots": {"1": {"current": 2, "max": 3}},
                        "pactSlots": {"level": 1, "current": 2, "max": 2}})
    result = await run(router, "!sb slots 1 -1",
                       expected={"spellSlots": {"1": {"current": 1, "max": 3}},
                                 "pactSlots": {"level": 1, "current": 1, "max": 2}})
    assert result["runtime"]["characters"]["hero"]["spellbook"]["slots"]["2"] == 1
    reloaded = Router()
    reloaded.runtime.load(result["runtime"])
    state = await run(reloaded, "!g ss")
    book = state["runtime"]["characters"]["hero"]["spellbook"]
    assert book["slots"]["1"] == 1 and book["num_pact_slots"] == 1 and book["slots"]["2"] == 1
    isolated = await run(reloaded, "!g ss 1 0", where={"channelId": "replay"})
    assert isolated["runtime"]["characters"]['["replay","hero"]']["spellbook"]["slots"]["1"] == 0
    assert hero["spellSlots"]["1"]["current"] == 1 and hero["pactSlots"]["current"] == 1


if __name__ == "__main__":
    asyncio.run(main())
