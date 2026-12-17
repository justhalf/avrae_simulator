"""Check server tome visibility, permissions, aliases and local persistence."""

import asyncio

from router import Router
from srd import catalog


async def main():
    template = next(row["data"] for row in catalog("srd51-spells.json") if row["data"]["name"] == "Light")

    def record(id, name, tome):
        return {"id": id, "tomeName": tome, "data": {**template, "name": name}}

    workspace = {
        "spells": [record("moon", "Moon Lantern", "Moon Lab"), record("sun", "Sun Lantern", "Sun Lab")],
        "users": [{"id": "a", "serverRoles": {"first": "dragonspeaker"}}, {"id": "b"}],
    }
    speaker = {"userId": "a", "serverId": "first", "serverName": "Campaign", "channelId": "playtest"}
    player = {**speaker, "userId": "b"}
    rules = {**speaker, "serverId": "second", "serverName": "Rules"}
    dm = {"userId": "b", "channelId": "dm:b"}
    copy = {**speaker, "characterScope": "copy"}
    other_copy = {**speaker, "characterScope": "copy-two"}
    router = Router()

    async def verify(text, phrase, ctx=speaker, *, ok=True):
        result = await router.execute({"text": text, "context": ctx, "workspace": workspace, "faces": []})
        assert result["ok"] is ok and phrase in repr(result["messages"]), (text, result["messages"])
        assert not result.get("characterHealthUpdates") and result["rolls"] == []
        return result

    await verify("!tome server list", "No active server tomes", player)
    await verify("!tome server list", "server channel", dm, ok=False)
    await verify("!tome Moon Lab", "Moon Lantern")
    await verify("!tome Moon Lab", "Moon Lantern", player)
    await verify("!tome server", "Dragonspeaker", player, ok=False)
    await verify("!tome server", "Dragonspeaker", rules, ok=False)
    await verify("!tome shared", "No active local tome", player)
    await verify("!spell Moon Lantern", "No local spell", player, ok=False)
    await verify("!tome server", "now active on Campaign")
    await verify("!spell Moon Lantern", "Moon Lantern", player)
    same_tome = await verify("!spell Moon Lantern", "Moon Lantern")
    assert same_tome["messages"][-1]["embed"]["title"] == "Moon Lantern" and not same_tome.get("selection")
    await verify("!spell Moon Lantern", "No local spell", {**rules, "userId": "b"}, ok=False)
    await verify("!spell Moon Lantern", "No local spell", dm, ok=False)
    await verify("!tome Sun Lab", "Sun Lantern")
    await verify("!tome server", "now active on Campaign")
    await verify("!spell Sun Lantern", "Sun Lantern", player)
    await verify("!tome server delete Moon", "no longer active", copy)
    await verify("!spell Moon Lantern", "No local spell", {**copy, "userId": "b"}, ok=False)
    await verify("!spell Moon Lantern", "Moon Lantern", {**other_copy, "userId": "b"})
    await verify("!spell Moon Lantern", "Moon Lantern", player)
    saved = await verify("!tome server list", "Moon Lab", player)
    router = Router()
    router.runtime.load(saved["runtime"])
    await verify("!tome server list", "Sun Lab", player)
    await verify("!tome server", "no longer active", speaker)
    await verify("!spell Sun Lantern", "Sun Lantern", speaker)  # remains personally active
    await verify("!spell Sun Lantern", "No local spell", player, ok=False)
    await verify("!tome server remove Moon Lab", "Dragonspeaker", player, ok=False)
    await verify("!tome server remove Moon Lab", "no longer active")
    await verify("!tome server list", "No active server tomes", player)
    await verify("!help tome server delete", "Implemented")
    print("Server tomes verified: role and DM gates, visibility union, deduplication, replay isolation and reload.")


if __name__ == "__main__":
    asyncio.run(main())
