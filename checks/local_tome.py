"""Activating one local tome filters spell lookups without editing the sheets."""

import asyncio

from router import Router
from srd import catalog


async def main():
    template = next(row["data"] for row in catalog("srd51-spells.json") if row["data"]["name"] == "Light")

    def record(id, name, tome=None):
        return {"id": id, "tomeName": tome, "data": {**template, "name": name}}

    workspace = {"spells": [record("shared", "Shared Light"), record("a", "Moon Lantern", "Moon Lab"),
                            record("b", "Sun Lantern", "Sun Lab"),
                            next(row for row in catalog("srd51-spells.json") if row["data"]["name"] == "Mage Hand")]}
    user = {"userId": "a", "serverId": "first", "channelId": "playtest"}
    dm = {"userId": "a", "channelId": "dm:a"}
    other = {**user, "userId": "b"}
    replay = {**user, "characterScope": "copy"}
    router = Router()

    async def verify(text, phrase, ctx=user, *, ok=True):
        result = await router.execute({"text": text, "context": ctx, "workspace": workspace, "faces": []})
        assert result["ok"] is ok and phrase in repr(result["messages"]), (text, result["messages"])
        assert not result.get("characterHealthUpdates") and result["rolls"] == []
        return result

    await verify("!tome list", "Moon Lab")
    await verify("!tome", "No active local tome")
    await verify("!spell Shared Light", "Shared Light")
    await verify("!spell Moon Lantern", "No local spell", ok=False)
    await verify("!tome moon", "Moon Lantern")
    await verify("!spell Moon Lantern", "Moon Lantern", dm)
    await verify("!spell Mage Hand", "Mage Hand")
    await verify("!spell Sun Lantern", "No local spell", ok=False)
    await verify("!spell Moon Lantern", "No local spell", other, ok=False)
    await verify("!tome Sun Lab", "Sun Lantern", replay)
    await verify("!spell Sun Lantern", "Sun Lantern", replay)
    await verify("!spell Moon Lantern", "Moon Lantern")
    saved = await verify("!tome", "Moon Lab")
    router = Router()
    router.runtime.load(saved["runtime"])
    await verify("!tome", "Moon Lab")
    await verify("!help tome", "Implemented")
    await verify("!help tome list", "Implemented")
    await verify("!help tome editor", "Unavailable")
    await verify("!help tome subscribe", "Out of scope")
    await verify("!help tome unsub", "Out of scope")
    await verify("!tome sub external", "out of scope", ok=False)
    await verify("!tome unsubscribe", "out of scope", ok=False)
    await verify("!tome", "Moon Lab")
    await verify("!tome shared", "No active local tome")
    await verify("!spell Moon Lantern", "No local spell", ok=False)
    print("Local tome switch, shared and SRD visibility, persona and scenario isolation and reload verified.")


if __name__ == "__main__":
    asyncio.run(main())
