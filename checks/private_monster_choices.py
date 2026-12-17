"""An ambiguous monster selection stays in the requesting persona's local DM."""
from router import Router


async def main():
    router = Router()
    workspace = {"users": [{"id":"mark"}, {"id":"alicia"}]}
    origin = {"serverId":"s", "channelId":"test", "userId":"mark"}
    dm = {"serverId":None, "channelId":"dm:mark", "userId":"mark"}
    async def command(text, ctx=origin):
        return await router.execute({"text":text, "context":ctx, "workspace":workspace})
    async def pick(button, ctx=dm, source=origin):
        return await router.interact({"context":ctx, "workspace":workspace,
                                      "selectionOrigin":source, "componentId":button})

    begin = await command("!i begin")
    assert begin["ok"], begin
    pending = await command("!i madd dragon -name TestDragon -p 17")
    assert pending.get("selection"), pending
    prompt, = pending["messages"]
    assert prompt["destination"] == "dm" and prompt["userId"] == "mark"
    assert prompt["selectionOrigin"] == {"serverId":"s", "channelId":"test"}
    control = prompt["components"][0]["id"]
    assert not (await pick(control, origin))["ok"]
    assert not (await pick(control, {**dm, "channelId":"dm:alicia", "userId":"alicia"}))["ok"]
    assert not (await pick(control, source={**origin, "channelId":"other"}))["ok"]
    result = await pick(control)
    assert result["ok"] and result["originContext"] == origin, result
    assert result["messages"][0]["destination"] == "dm"
    assert "TestDragon" in result["messages"][-1]["content"]
    assert result["state"]["combatants"][0]["name"] == "TestDragon"

    pending = await command("!monster -h dragon")
    assert pending["messages"][0]["destination"] == "dm"
    pages = pending["messages"][0]["components"]
    result = await pick(pages[0]["id"])
    assert result["ok"] and result["messages"][-1]["embed"].get("title") is None, result

    pending = await command("!i madd dragon -name PrivateCancel -p 18")
    msg = pending["messages"][0]
    controls = msg["components"]
    next_page = await pick(next(button["id"] for button in controls if button["label"] == "Next choices"))
    assert next_page["messages"][0]["replaceMessageId"] == msg["messageId"]
    assert next_page["messages"][0]["destination"] == "dm"
    canceled = await router.execute({"text":"c", "context":dm, "workspace":workspace,"selectionOrigin":origin})
    assert canceled["messages"][0]["destination"] == "dm"
    assert "canceled" in canceled["messages"][0]["embed"]["description"]
    assert [actor["name"] for actor in canceled["state"]["combatants"]] == ["TestDragon"]
    await command("!monster Goblin", dm)

    pending = await command("!i madd dragon -p 18")
    control = pending["messages"][0]["components"][0]["id"]
    assert (await command("!i note TestDragon changed"))["ok"]
    stale = await pick(control)
    assert not stale["ok"] and stale["messages"][0]["destination"] == "dm", stale
    assert "changed" in stale["messages"][0]["embed"]["description"]
