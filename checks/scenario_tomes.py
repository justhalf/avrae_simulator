"""Scenario snapshots preserve pre-command tome selection, including an empty encounter."""

import asyncio
import json

from bridge import dispatch
from srd import catalog


async def main():
    template = next(row["data"] for row in catalog("srd51-spells.json") if row["data"]["name"] == "Light")
    workspace = {
        "users": [{"id": "lead", "serverRoles": {"testing": "dragonspeaker"}}, {"id": "player"}],
        "spells": [{"id": code, "tomeName": f"{code} collection", "data": {**template, "name": f"{code} Lantern"}}
                   for code in ("Moon", "Sun", "Wind")],
    }
    lead = {"userId": "lead", "serverId": "testing", "channelId": "original", "serverName": "Campaign"}
    player = {**lead, "userId": "player"}
    copy = {**lead, "characterScope": "copy", "channelId": "copy"}
    copy_player = {**copy, "userId": "player"}
    empty = {**copy, "characterScope": "empty", "channelId": "empty"}

    async def op(operation, context, **data):
        return json.loads(await dispatch(operation, json.dumps({"context": context, "workspace": workspace, **data})))

    async def cmd(text, context, phrase, *, ok=True):
        result = await op("execute", context, text=text, faces=[])
        assert result["ok"] is ok and phrase in repr(result["messages"]), (text, result["messages"])
        assert not result.get("characterHealthUpdates")
        return result

    before = await op("snapshot", lead, scenario=True)
    assert before["snapshot"]["combat"] is None and before["snapshot"]["tomeState"]["server"] == []
    await cmd("!tome Moon collection", lead, "Moon Lantern")
    await cmd("!tome server", lead, "now active")
    await cmd("!tome Sun collection", player, "Sun Lantern")
    recorded = await op("snapshot", lead, scenario=True)
    assert recorded["snapshot"]["combat"] is None
    assert recorded["snapshot"]["tomeState"] == {
        "personas": {"lead": {"name": "moon collection"}, "player": {"name": "sun collection"}},
        "server": [{"name": "moon collection"}],
    }
    await cmd("!tome server", lead, "no longer active")
    await cmd("!tome Wind collection", player, "Wind Lantern")

    await op("restore", empty, snapshot=before["snapshot"])
    await cmd("!spell Wind Lantern", {**empty, "userId": "player"}, "No local spell", ok=False)
    await op("restore", copy, snapshot=recorded["snapshot"])
    await cmd("!spell Sun Lantern", copy_player, "Sun Lantern")
    await cmd("!spell Moon Lantern", copy_player, "Moon Lantern")
    await cmd("!spell Wind Lantern", copy_player, "No local spell", ok=False)
    await cmd("!spell Wind Lantern", player, "Wind Lantern")
    await cmd("!spell Moon Lantern", player, "No local spell", ok=False)
    await cmd("!tome server delete Moon", copy, "no longer active")
    await op("restore", copy, snapshot=recorded["snapshot"])
    await cmd("!tome server list", copy_player, "Moon collection")
    legacy_tomes = recorded["snapshot"]
    legacy_tomes["tomeState"] = {"personas": {"player": "sun collection"}, "server": ["moon collection"]}
    await op("restore", copy, snapshot=legacy_tomes)
    await cmd("!spell Sun Lantern", copy_player, "Sun Lantern")
    await cmd("!spell Moon Lantern", copy_player, "Moon Lantern")
    await cmd("!spell Wind Lantern", copy_player, "No local spell", ok=False)

    # Older encounter snapshots contain no tome metadata. They still load.
    await op("restore", {**copy, "characterScope": "legacy", "channelId": "legacy"}, snapshot=None)
    await cmd("!spell Wind Lantern", player, "Wind Lantern")
    await cmd("!i begin", lead, "Awaiting combatants")
    full = await op("snapshot", lead, scenario=True)
    assert full["snapshot"]["combat"] is not None
    restored = await op("restore", copy, snapshot=full["snapshot"])
    assert restored["state"]["active"]
    await cmd("!spell Wind Lantern", copy_player, "Wind Lantern")
    print("Scenario tome snapshot before initiative, visibility after replay, repeat restore and legacy compatibility verified.")


if __name__ == "__main__":
    asyncio.run(main())
