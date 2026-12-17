"""Verify scoped native-style edits, rename, clamp, and saved-sheet reset modes."""
import asyncio
from copy import deepcopy

from router import Router


async def main():
    rows = [{"name": "Resolve", "value": 4, "min": "0", "max": "5", "reset": "hp", "desc": "Old"},
            {"name": "Keep", "value": 2, "max": "2", "reset": "short"}]
    sheet = {"id": "hero", "name": "Hero", "ownerId": "player", "hp": 7, "maxHp": 10, "counters": rows}
    workspace = {"characters": [sheet], "channels": [{"id": "replay", "characterScope": "replay"}]}
    ctx = {"serverId": "server", "channelId": "playtest", "userId": "player", "characterId": "hero"}
    router = Router()

    async def run(cmd, *, where=None, ok=True):
        result = await router.execute({"text": cmd, "workspace": deepcopy(workspace),
                                       "context": {**ctx, **(where or {})}})
        assert result["ok"] == ok, (cmd, result["messages"])
        return result

    result = await run('!cc edit Resolve -name Focus -max 2 -desc none')
    updates = result.get("characterHealthUpdates", [])
    assert len(updates) == 1 and updates[0]["id"] == "hero", result["messages"]
    delta, = updates[0]["counterDefinitions"]
    assert delta["name"] == "Resolve" and delta["preserveMetadata"]
    rows[0] = delta["profile"]
    assert [rows[0][key] for key in ["name", "value", "max", "reset", "desc"]] == ["Focus", 2, "2", "hp", None]
    assert "2 overflow" in result["messages"][-1]["content"]
    router = Router()
    router.runtime.load(result["runtime"])

    result = await run('!cc edit Focus -name KEEP')
    assert result["selection"]["status"] == "pending"
    result = await run("no")
    assert not result.get("characterHealthUpdates")
    assert [row["name"] for row in result["runtime"]["characters"]["hero"]["consumables"]] == ["Focus", "Keep"]
    result = await run('!cc edit Focus -max invalid_var')
    assert "Failed to edit" in result["messages"][-1]["content"] and not result.get("characterHealthUpdates")
    result = await run('!cc edit Focus')
    assert not result.get("characterHealthUpdates")
    result = await run('!cc edit Focus -reset short', where={"channelId": "replay"})
    assert not result.get("characterHealthUpdates") and rows[0]["reset"] == "hp"
    assert result["runtime"]["characters"]['["replay","hero"]']["consumables"][0]["reset"] == "short"
    result = await run('!cc edit Focus -reset none')
    assert result["characterHealthUpdates"][0]["counterDefinitions"][0]["profile"]["reset"] is None
    assert rows[1] == {"name": "Keep", "value": 2, "max": "2", "reset": "short"}


if __name__ == "__main__":
    asyncio.run(main())
