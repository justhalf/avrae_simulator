"""Verify scoped value writes without replacing counter definitions."""
import asyncio
from copy import deepcopy
from router import Router


async def main():
    router = Router()
    resolve = {"name": "Resolve", "value": 1, "min": "0", "max": "3", "reset": "hp",
               "resetTo": "2", "desc": "Keep the original text.", "title": "Resolve test"}
    focus = {"name": "Focus", "value": 1, "min": "0", "max": "4", "reset": "long"}
    hero = {"id": "hero", "name": "Hero", "ownerId": "player", "hp": 0, "maxHp": 20,
            "counters": [resolve, focus]}
    workspace = {"characters": [hero], "channels": [{"id": "trial", "characterScope": "trial"}]}
    ctx = {"serverId": "server", "channelId": "playtest", "userId": "player", "characterId": "hero"}

    async def run(text, *, values=None, where=None, **fields):
        result = await router.execute({"text": text, "context": {**ctx, **(where or {})},
                                       "workspace": deepcopy(workspace)})
        assert result["ok"], (text, result["messages"])
        update = {"id": "hero", **fields}
        if values:
            update["counterValues"] = values
        assert result.get("characterHealthUpdates", []) == ([update] if fields or values else []), (
            text, result.get("characterHealthUpdates", []), update)
        for row in hero["counters"]:
            if row["name"] in (values or {}):
                row["value"] = values[row["name"]]
        hero.update(fields)
        return result

    await run("!cc Resolve")
    await run("!g hp set 1", hp=1, values={"Resolve": 2})
    await run("!cc focus +2", values={"Focus": 3})
    await run("!cc reset Focus", values={"Focus": 4})
    await run("!cc Focus -3", values={"Focus": 1})
    trial = await run("!cc Focus +1", where={"channelId": "trial"})
    assert next(c for c in trial["runtime"]["characters"]['["trial","hero"]']["consumables"]
                if c["name"] == "Focus")["value"] == 2
    assert focus["value"] == 1
    assert resolve["desc"] == "Keep the original text." and resolve["resetTo"] == "2"
    result = await run("!cc list")
    router = Router()
    router.runtime.load(result["runtime"])
    await run("!cc Focus +1", values={"Focus": 2})

    # The other sheet-only reset mode is also accepted and can be used.
    hero["counters"].append({"name": "Manual", "value": 0, "max": "2", "reset": "reset"})
    await run("!cc reset Manual", values={"Manual": 2})


if __name__ == "__main__":
    asyncio.run(main())
