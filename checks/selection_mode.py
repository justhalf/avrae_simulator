"""Server choice presentation does not change private routing or reply semantics."""
from router import Router


async def main():
    router = Router()
    workspace = {"users": [{"id": "mark", "serverRoles": {"s": "dragonspeaker"}}, {"id": "alicia"}]}
    live = {"serverId": "s", "channelId": "table", "userId": "mark"}
    other = {**live, "serverId": "other", "channelId": "other"}
    sister = {**live, "channelId": "annex"}
    player = {**live, "userId": "alicia"}
    dm = {"serverId": None, "channelId": "dm:mark", "userId": "mark"}
    copy = {**live, "channelId": "copy", "characterScope": "copy"}

    async def call(text, ctx=live, *, ok=True, source=None):
        result = await router.execute({"context": ctx, "workspace": workspace, "text": text, "selectionOrigin": source})
        assert bool(result["ok"]) is ok, (text, result["messages"])
        return result

    async def view(ctx=live):
        result = await call("!server_settings view lookup", ctx)
        return next(field["value"] for field in result["messages"][-1]["embed"]["fields"]
                    if field["name"] == "Button selection")

    def context(where):
        return router.context({"workspace": workspace, "context": where})

    for where in (player, other, dm):
        await call("!servsettings enable_button_selection off", where, ok=False)
    await call("!servsettings enable_button_selection maybe", ok=False)
    await call("!multiline !i begin\n!servsettings enable_button_selection off")
    await call("!multiline !i list\n!servsettings enable_button_selection on", player, ok=False)
    assert await view() == await view(sister) == "Off"
    assert await view(other) == "On"

    choice = await call("!i madd dragon -name TextDragon -p 17")
    prompt, = choice["messages"]
    assert prompt["destination"] == "dm" and prompt["userId"] == "mark"
    assert prompt["selectionOrigin"] == {"serverId": "s", "channelId": "table"}
    assert "Type" in prompt["embed"]["description"]
    assert prompt["components"] and all(control["hidden"] for control in prompt["components"])
    for reply in (await call("1", live), await call("1", dm, source={**live, "channelId": "annex"})):
        assert not reply["messages"] and not reply["state"]["combatants"]
    page = await call("n", dm, source=live)
    assert page["messages"][0]["replaceMessageId"] == prompt["messageId"]
    assert "Page 2" in page["messages"][0]["embed"]["description"]
    await call("p", dm, source=live)
    result = await call("1", dm, source=live)
    assert result["originContext"] == live and result["privateChoice"]["text"].startswith("1.")
    assert result["state"]["combatants"][0]["name"] == "TextDragon"

    await call("!monster -h dragon", sister)
    canceled = await call("c", dm, ok=False, source=sister)
    assert "canceled" in canceled["messages"][0]["embed"]["description"]
    assert not canceled["messages"][0]["components"]

    await call("!monster dragon", dm)
    found = router.chooser.prompts[(context(dm).conversation, dm["userId"])]
    assert not any(control.get("hidden") for control in found.message()["components"])
    await call("c", dm, ok=False)

    pending = await call("!monster -h dragon", other)
    assert not any(control.get("hidden") for control in pending["messages"][0]["components"])
    await call("c", dm, source=other, ok=False)

    before = context(live).capture_server_settings()
    await call("!servsettings enable_button_selection on")
    restored = context(copy)
    restored.runtime.scenario_server_settings[restored.scenario_server_key] = restored.prepare_server_settings_restore(before)
    assert await view(copy) == "Off" and await view() == "On"
    await call("!servsettings enable_button_selection off")
    assert await view(copy) == "Off"
    updated = await call("!servsettings enable_button_selection on", copy)
    fresh = Router()
    fresh.runtime.load(updated["runtime"])
    router = fresh
    assert await view(copy) == "On" and await view() == "Off" and await view(other) == "On"
