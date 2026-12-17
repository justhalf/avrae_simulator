"""Offline character-building lookup cards, privacy, and no gameplay effects."""

import asyncio

from router import Router


async def main():
    router = Router()
    workspace = {"users": [{"id": "player", "name": "Reader", "serverRoles": {"library": "dragonspeaker"}}]}
    public = {"userId": "player", "serverId": "table", "channelId": "chat"}
    private = {**public, "serverId": "library"}
    dm = {"userId": "player", "channelId": "dm:player"}

    async def cmd(command, context=public, *, ok=True):
        result = await router.execute({"text": command, "context": context, "workspace": workspace, "faces": []})
        assert result["ok"] is ok, (command, result["messages"])
        assert result["rolls"] == [] and not result["state"]["active"], result
        assert not result.get("characterHealthUpdates"), result
        return result["messages"][-1]

    background = (await cmd("!background acolyte", dm))["embed"]
    assert background["title"] == "Acolyte" and background["url"].endswith("#page=61")
    fields = {field["name"]: field["value"] for field in background["fields"]}
    assert fields["Skill Proficiencies"] == "Insight, Religion"
    assert "15 gp" in fields["Equipment"]
    assert "material components" in fields["Shelter of the Faithful"]
    assert "CC BY 4.0" in background["footer"]["text"]
    assert "Acolyte" in (await cmd("!background"))["content"]
    assert "No offline background" in (await cmd("!background Guard", ok=False))["content"]
    assert "Implemented" in repr((await cmd("!help background"))["embed"])

    for command in ("item Healing Potion", "pack list", "feat Grappler", "class Fighter", "classfeat Rage"):
        assert "out of scope" in (await cmd("!" + command, ok=False))["content"]
        topic = command.split()[0]
        assert "Out of scope" in repr((await cmd(f"!help {topic}"))["embed"])
        if topic != "pack":
            assert "Out of scope" in repr((await cmd(f"!help /lookup {topic}"))["embed"])

    await cmd("!servsettings lookup_pm_result on", private)
    assert (await cmd("!background Acolyte", private)).get("destination") == "dm"
    assert not (await cmd("!background Acolyte")).get("destination")


if __name__ == "__main__":
    asyncio.run(main())
