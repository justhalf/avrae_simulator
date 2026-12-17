"""Supported server switches are captured and copied, not written back."""
import json

from bridge import dispatch
from cogs5e.models.errors import InvalidArgument


async def main():
    live = {"userId": "player", "serverId": "rules", "channelId": "original", "serverName": "Rules"}
    copy = {**live, "characterScope": "copy", "channelId": "copy"}
    other = {**live, "characterScope": "second", "channelId": "second"}
    legacy = {**live, "characterScope": "legacy", "channelId": "legacy"}
    workspace = {"users": [{"id": "player", "serverRoles": {"rules": "dragonspeaker"}}]}

    async def op(operation, context=live, **data):
        return json.loads(await dispatch(operation, json.dumps({"context": context, "workspace": workspace, **data})))

    async def cmd(text, context=live):
        result = await op("execute", context, text=text)
        assert result["ok"], result["messages"]
        return result

    async def private(ctx):
        return (await cmd("!condition Prone", ctx))["messages"][0].get("destination") == "dm"

    initial = (await op("snapshot", scenario=True))["snapshot"]
    await cmd("!servsettings lookup_pm_result on")
    captured = (await op("snapshot", scenario=True))["snapshot"]
    await cmd("!servsettings lookup_pm_result off")
    assert not await private(live)

    await op("restore", copy, snapshot=captured)
    assert await private(copy)
    assert not await private(other)
    assert captured["combat"] is None and captured["serverSettings"]["lookup_pm_result"] is True
    await op("restore", other, snapshot=initial)
    await cmd("!servsettings lookup_pm_result on")
    assert not await private(other)
    saved = await cmd("!servsettings lookup_pm_result off", copy)
    assert not await private(copy) and await private(live)
    await op("loadRuntime", runtime=saved["runtime"])
    assert not await private(copy) and await private(live)
    await op("restore", copy, snapshot=captured)
    assert await private(copy)
    await op("restore", legacy, snapshot=None)
    assert await private(legacy)
    await cmd("!servsettings lookup_pm_result off", legacy)
    assert not await private(legacy) and await private(live)

    try:
        await op("restore", copy, snapshot={**captured, "serverSettings": {"lookup_pm_result": "on"}})
    except InvalidArgument:
        pass
    else:
        raise AssertionError("An invalid switch was accepted")
    assert await private(copy)
    await op("restore", live, snapshot=initial)
    assert await private(live)
    removed = await op("purgePlaytest", channelIds=["copy"], characterScopes=["copy"])
    assert json.dumps(["copy", "rules"], separators=(",", ":")) not in removed["runtime"]["scenarioServerSettings"]
    assert await private(live)
