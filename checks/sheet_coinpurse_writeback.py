"""Verify local coin conversion prompts and Characters persistence."""
import asyncio
from copy import deepcopy
from router import Router

ONE_GP = {"pp": 0, "gp": 1, "ep": 0, "sp": 0, "cp": 0}
CHANGE = {"pp": 0, "gp": 0, "ep": 1, "sp": 4, "cp": 0}


async def main():
    workspace = {"characters": [{"id": "hero", "name": "Hero", "ownerId": "player",
                                 "hp": 10, "maxHp": 10, "coinpurse": ONE_GP}],
                 "channels": [{"id": "replay", "characterScope": "replay"}]}
    ctx = {"serverId": "server", "channelId": "playtest", "userId": "player", "characterId": "hero"}

    async def execute(router, text, where=None):
        return await router.execute({"text": text, "context": {**ctx, **(where or {})},
                                     "workspace": deepcopy(workspace)})

    router = Router()
    prompt = await execute(router, "!g coins -1sp")
    assert prompt.get("selection") and not prompt.get("characterHealthUpdates")
    for patch in [{"userId": "other"}, {"channelId": "other"}]:
        blocked = await router.interact({"componentId": "choose:" + prompt["selection"]["id"] + ":0",
                                         "context": {**ctx, **patch}, "workspace": deepcopy(workspace)})
        assert not blocked["ok"] and not blocked.get("characterHealthUpdates")
    refused = await execute(router, "no")
    assert not refused.get("characterHealthUpdates")
    assert refused["runtime"]["characters"]["hero"]["coinpurse"] == ONE_GP
    router = Router()
    router.runtime.load(refused["runtime"])
    reloaded = await execute(router, "!g coins")
    assert reloaded["runtime"]["characters"]["hero"]["coinpurse"] == ONE_GP
    assert not reloaded.get("characterHealthUpdates")
    await execute(router, "!g coins -1sp")
    accepted = await execute(router, "yes")
    assert accepted["ok"] and not accepted.get("selection")
    assert accepted.get("characterHealthUpdates") == [{"id": "hero", "coinpurse": CHANGE}]
    assert accepted["runtime"]["characters"]["hero"]["coinpurse"] == CHANGE

    decimal = await execute(Router(), "!g coins -0.10")
    assert decimal["ok"] and not decimal.get("selection")
    assert decimal.get("characterHealthUpdates") == [{"id": "hero", "coinpurse": CHANGE}]

    too_much = await execute(Router(), "!g coins -2gp")
    assert not too_much["ok"] and not too_much.get("selection") and not too_much.get("characterHealthUpdates")
    assert too_much["runtime"]["characters"]["hero"]["coinpurse"] == ONE_GP
    replay = await execute(Router(), "!g coins -0.10", {"channelId": "replay"})
    assert replay["runtime"]["characters"]['["replay","hero"]']["coinpurse"] == CHANGE
    assert not replay.get("characterHealthUpdates")

    workspace["characters"][0]["coinpurse"] = CHANGE
    reloaded = Router()
    reloaded.runtime.load(accepted["runtime"])
    view = await execute(reloaded, "!g coins ep")
    assert view["runtime"]["characters"]["hero"]["coinpurse"] == CHANGE and not view.get("characterHealthUpdates")
    convert = await execute(reloaded, "!g coins convert")
    assert not convert.get("characterHealthUpdates")  # denomination is already canonical
    workspace["characters"][0]["coinpurse"] = {**ONE_GP, "gp": 0, "sp": 10}
    consolidated = await execute(Router(), "!g coins consolidate")
    assert consolidated.get("characterHealthUpdates") == [{"id": "hero", "coinpurse": ONE_GP}]


if __name__ == "__main__":
    asyncio.run(main())
