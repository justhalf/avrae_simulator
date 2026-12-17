"""Verify coupled HP/death-save writes from local native commands."""
import asyncio
from copy import deepcopy
from router import Router

ZERO = {"successes": 0, "fails": 0}
SEED = {"successes": 1, "fails": 1}


async def main():
    hero = {"id": "hero", "name": "Hero", "ownerId": "player", "hp": 0, "maxHp": 20, "deathSaves": SEED}
    workspace = {"characters": [hero], "channels": [{"id": "trial", "characterScope": "trial"}]}
    ctx = {"serverId": "server", "channelId": "playtest", "userId": "player", "characterId": "hero"}

    async def execute(router, text, *, dice=(), where=None, expected=None, ok=True):
        result = await router.execute({"text": text, "context": {**ctx, **(where or {})},
                                       "workspace": deepcopy(workspace), "faces": list(dice)})
        assert result["ok"] == ok, (text, result["messages"])
        assert result["rolls"] == list(dice)
        assert result.get("characterHealthUpdates", []) == ([{"id": "hero", **expected}] if expected else []), (
            text, result.get("characterHealthUpdates", []), expected)
        return result

    await execute(Router(), "!g ds", dice=[20], expected={"hp": 1, "deathSaves": ZERO})
    await execute(Router(), "!save death", dice=[1], expected={"deathSaves": {"successes": 1, "fails": 3}})
    await execute(Router(), "!g hp set 1", expected={"hp": 1, "deathSaves": ZERO})
    await execute(Router(), "!g ds success", expected={"deathSaves": {"successes": 2, "fails": 1}})
    await execute(Router(), "!save death fail extra", expected={"deathSaves": {"successes": 1, "fails": 2}})
    await execute(Router(), "!g ds reset", expected={"deathSaves": ZERO})
    await execute(Router(), "!g ds reset", where={"userId": "guest"}, ok=False)
    trial = await execute(Router(), "!g ds", dice=[20], where={"channelId": "trial"})
    assert trial["runtime"]["characters"]['["trial","hero"]']["death_saves"] == ZERO
    assert trial["runtime"]["characters"]['["trial","hero"]']["hp"] == 1
    assert hero["deathSaves"] == SEED and hero["hp"] == 0

    result = await execute(Router(), "!save death", dice=[20], expected={"hp": 1, "deathSaves": ZERO})
    hero.update({"hp": 1, "deathSaves": ZERO})
    router = Router()
    router.runtime.load(result["runtime"])
    fresh = await execute(router, "!g hp")
    assert fresh["runtime"]["characters"]["hero"]["death_saves"] == ZERO
    assert fresh["runtime"]["characters"]["hero"]["hp"] == 1


if __name__ == "__main__":
    asyncio.run(main())
