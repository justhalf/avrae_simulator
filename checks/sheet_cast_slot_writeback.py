"""Save actual native cast usage, including pact, initiative, and no-op cases."""
import asyncio
from copy import deepcopy

from router import Router
from srd import catalog


async def main():
    hero = {"id": "hero", "name": "Hero", "ownerId": "p1", "hp": 12, "edition": "2014",
            "spellSlots": {"1": {"current": 3, "max": 3}, "2": {"current": 2, "max": 2}},
            "pactSlots": {"level": 1, "current": 2, "max": 2}}
    ally = {"id": "ally", "name": "Ally", "ownerId": "p2", "hp": 8, "edition": "2014",
            "spellSlots": {"1": {"current": 2, "max": 2}}}
    sheets = {spec["id"]: spec for spec in (hero, ally)}
    spells = [record for record in catalog("srd51-spells.json") if record["data"]["name"] in {"Bless", "Light"}]
    for sheet in sheets.values():
        sheet["spellIds"] = [row["id"] for row in spells]
    workspace = {"characters": list(sheets.values()), "spells": spells,
                 "channels": [{"id": "copy", "characterScope": "copy"}]}
    ctx = {"serverId": "server", "channelId": "battle", "userId": "p1", "characterId": "hero"}
    friend = {**ctx, "userId": "p2", "characterId": "ally"}
    router = Router()

    async def run(text, expected=None, *, where=None, ok=True):
        result = await router.execute({"text": text, "workspace": deepcopy(workspace), "context": {**ctx, **(where or {})}})
        assert result["ok"] == ok, (text, result["messages"])
        assert result.get("characterHealthUpdates", []) == ([expected] if expected else []), (
            text, result.get("characterHealthUpdates", []), expected)
        if expected:
            spec = sheets[expected["id"]]
            spec["spellSlots"].update(expected.get("spellSlots", {}))
            if "pactSlots" in expected:
                spec["pactSlots"] = expected["pactSlots"]
        return result

    level1 = lambda count: {"spellSlots": {"1": {"current": count, "max": 3}}}
    await run("!cast Light")
    await run("!cast Bless -i")
    await run("!cast Bless -l 10", ok=False)
    await run("!cast Bless -with nope", ok=False)
    baseline = await run("!g ss 1")
    assert baseline["runtime"]["characters"]["hero"]["spellbook"]["slots"]["1"] == 3
    await run("!cast Bless -nopact", {"id": "hero", **level1(2)})
    await run("!cast Bless", {"id": "hero", **level1(1), "pactSlots": {"level": 1, "current": 1, "max": 2}})
    await run("!cast Bless", where={"channelId": "copy"})
    assert hero["pactSlots"]["current"] == 1
    await run("!i begin")
    await run("!i join -p 12")
    await run("!i join -p 9", where=friend)
    await run("!i next")
    await run("!i cast Bless", {"id": "hero", **level1(0), "pactSlots": {"level": 1, "current": 0, "max": 2}})
    failed = await run("!i cast Bless")
    assert "Cannot cast" in failed["messages"][-1]["embed"]["title"]
    await run("!i rc Ally Bless", where={"userId": "guest", "characterId": None}, ok=False)
    result = await run("!i rc Ally Bless", {"id": "ally", "encounterOwnerId": "p2",
                       "spellSlots": {"1": {"current": 1, "max": 2}}})
    router = Router()
    router.runtime.load(result["runtime"])
    r = await run("!g ss", where=friend)
    assert r["runtime"]["characters"]["ally"]["spellbook"]["slots"]["1"] == 1
    assert hero["spellSlots"]["2"]["current"] == 2


if __name__ == "__main__":
    asyncio.run(main())
