"""Older saved flags load without reactivating retired inline rolling."""
from router import Router


async def main():
    router = Router()
    context = {"serverId": "campaign", "channelId": "playtest", "userId": "mark"}
    workspace = {"users": [{"id": "mark", "serverRoles": {"campaign": "dragonspeaker"}}]}
    router.runtime.server_settings["campaign"] = {"inline_enabled": 2, "lookup_pm_result": True}

    async def execute(text, ctx=context, faces=()):
        return await router.execute({"text": text, "context": ctx, "workspace": workspace, "faces": list(faces)})

    saved = (await execute("!servsettings"))["runtime"]
    router = Router()
    router.runtime.load(saved)
    for ctx in (context, {**context, "serverId": None, "channelId": "dm:mark"}):
        for faces in ((), (14,)):
            result = await execute("Check [[1d20]]", ctx, faces)
            assert result["ok"] and not result["rolls"] and not result["messages"], result["messages"]
        assert (await execute("!r 1d20", ctx, (9,)))["rolls"] == [9]
        mismatch = await execute("!r 1d20", ctx, (9, 14))
        assert not mismatch["ok"] and mismatch["diceMismatch"]
    assert not (await execute("!servsettings view inline"))["ok"]
    assert "outside the simulator scope" in (await execute("!servsettings inline_enabled 0"))["messages"][0]["content"]
    result = await router.interact({"context": context, "workspace": workspace,
                                    "componentId": "ss:old-card:home:go_inline"})
    assert not result["ok"] and "outside the simulator scope" in result["messages"][0]["content"]
    assert router.runtime.server_settings["campaign"]["inline_enabled"] == 2
    copied = router.context({"context": {**context, "characterScope": "example"}, "workspace": workspace})
    assert copied.prepare_server_settings_restore({"inline_enabled": 2}) == {"inline_enabled": 2}
    assert "inline_enabled" not in copied.capture_server_settings()
