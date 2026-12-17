"""Deprecated lookup flags and local controls update only their simulated server."""

from router import Router


async def main():
    router = Router()
    workspace = {"users": [{"id": "mark", "serverRoles": {"first": "dragonspeaker"}},
                           {"id": "alicia", "roles": ["DM"]}]}
    ctx = {"serverId": "first", "channelId": "table", "userId": "mark", "serverName": "First"}
    other = {**ctx, "serverId": "second"}
    player = {**ctx, "userId": "alicia"}
    dm = {"channelId": "dm:mark", "userId": "mark"}

    async def send(command, context=ctx, ok=True):
        result = await router.execute({"text": command, "context": context, "workspace": workspace, "faces": []})
        assert result["ok"] is ok and not result["rolls"], (command, result)
        assert not result.get("characterHealthUpdates") and not result["state"]["active"]
        return result

    def first(result):
        return result["messages"][0]

    assert first(await send("!lookup_settings"))["embed"]["title"] == "Server Settings: First"
    assert router.runtime.server_settings == {}
    assert "Dragonspeaker" in first(await send("!lookup_settings -pm_result on", player, False))["content"]
    assert "Dragonspeaker" in first(await send("!lookup_settings -pm_result on", other, False))["content"]
    assert "server channel" in first(await send("!lookup_settings", dm, False))["content"]
    await send("!lookup_settings -req_dm_monster -pm_result f -pm_dm y")
    assert router.runtime.server_settings == {"first": {
        "lookup_dm_required": True, "lookup_pm_result": False, "lookup_pm_dm": True,
    }}
    await send("!lookup_settings -req_dm_monster off -pm_result typo", ok=False)
    await send("!lookup_settings -pm_result on -unknown on", ok=False)
    assert router.runtime.server_settings["first"]["lookup_dm_required"] is True
    assert router.runtime.server_settings["first"]["lookup_pm_result"] is False

    controls = first(await send("!server_settings view lookup"))["components"]
    toggle = "!lookup_settings toggle pm_result"
    assert any(c["label"] == "Toggle private lookup results" for c in controls)
    assert not any(c["label"].startswith("Toggle") for c in first(
        await send("!server_settings view lookup", player))["components"])
    await send(toggle, player, False)
    await send(toggle, other, False)
    await send(toggle)
    assert first(await send("!condition Prone")).get("destination") == "dm"
    assert first(await send("!condition Prone", other)).get("destination") is None
    initial = await send("!server_settings view lookup")
    router = Router()
    router.runtime.load(initial["runtime"])
    assert first(await send("!condition Prone")).get("destination") == "dm"
    copy = {**ctx, "channelId": "copy", "characterScope": "copy"}
    await send(toggle, copy)
    assert first(await send("!condition Prone", copy)).get("destination") is None
    assert first(await send("!condition Prone")).get("destination") == "dm"

    legacy = first(await send("!lookup_settings -pm_result off"))["content"]
    assert "pm_result set to False!" in legacy
    assert "Implemented" in repr(first(await send("!help lookup_settings"))["embed"])
    sequence = await router.execute({
        "text": "!multiline !i begin\n!lookup_settings -pm_result on", "context": ctx,
        "workspace": workspace, "faces": [],
    })
    assert sequence["ok"] and sequence["state"]["active"], sequence
    assert "pm_result set to True!" in sequence["messages"][-1]["content"]
    assert router.runtime.server_settings["first"]["lookup_pm_result"] is True
    print("Legacy lookup flags and local controls are atomic, scoped, and persist through reload.")
