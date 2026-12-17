"""Exercise explicit HP changes, ownership, reload, and scenario isolation."""
import asyncio
from copy import deepcopy
from router import Router


async def main():
    router = Router()
    active = {"serverId": "server", "channelId": "playtest", "userId": "player", "characterId": "hero"}
    hero = {"id": "hero", "name": "Hero", "ownerId": "player", "hp": 10, "maxHp": 20, "tempHp": 4}
    other = {"id": "other", "name": "Other", "ownerId": "guest", "hp": 9, "maxHp": 15}
    workspace = {"characters": [hero, other], "channels": [{"id": "replay", "characterScope": "replay"}]}
    async def run(text, expected=None, *, ok=True, where=None, dice=()):
        ctx = {**active, **(where or {})}
        value = await router.execute({"text": text, "context": ctx, "workspace": deepcopy(workspace), "faces": list(dice)})
        assert value["ok"] == ok, (text, value["messages"])
        assert value.get("characterHealthUpdates", []) == ([{"id": "hero", **expected}] if expected else []), (text, value)
        assert value["rolls"] == list(dice)
        if expected:
            hero.update(expected)
        assert other["hp"] == 9
        return value

    await run("!g hp")
    await run("!g thp")
    await run("!g hp set 2d6", {"hp": 7}, dice=[3, 4])
    await run("!game hp mod -5", {"hp": 6, "tempHp": 0})
    await run("!g thp 3", {"tempHp": 3})
    await run("!game hp max", {"hp": 20})
    await run("!g hp set no", ok=False)
    await run("!g hp set 4", ok=False, where={"userId": "guest"})
    isolated = await run("!g hp set 2", where={"channelId": "replay"})
    assert isolated["runtime"]["characters"]['["replay","hero"]']["hp"] == 2
    assert hero["hp"] == 20 and hero["tempHp"] == 3
    reload_state = await run("!g hp")
    router = Router()
    router.runtime.load(reload_state["runtime"])
    await run("!game hp +2", {"hp": 22})
    await run("!i begin")
    await run("!i join -p 20")
    encounter = await run("!g hp set 12", {"hp": 12})
    assert encounter["state"]["combatants"][0]["hp"] == 12



if __name__ == "__main__":
    asyncio.run(main())
