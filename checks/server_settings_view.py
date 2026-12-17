"""Exercise summaries, server settings controls, access, and reload."""
from router import Router


async def main():
    router = Router()
    ws = {"users": [{"id": "one", "serverRoles": {"campaign": "dragonspeaker"}}, {"id": "two"}]}
    source = {"serverId":"campaign", "serverName":"Campaign Server", "channelId":"one", "userId":"one"}
    rules = {**source, "serverId":"rules", "serverName":"Rules Server", "channelId":"two"}
    dm = {**source, "serverId":None, "channelId":"dm:one"}

    async def command(text, ctx=source):
        return await router.execute({"text":text,"context":ctx,"workspace":ws})

    def control(card, label):
        return next(c["id"] for c in card["components"] if c["label"] == label)

    async def click(card, label, values=(), ctx=source, ok=True):
        result = await router.interact({"context": ctx, "workspace": ws, "componentId": control(card, label),
                                        "values": list(values), "faces": []})
        assert result["ok"] == ok, (label, result["messages"])
        message, = result["messages"]
        if ok:
            assert message["messageId"] == message["replaceMessageId"] == card["messageId"]
        return message

    before = (await command("!server_settings"))["messages"][0]
    assert before["embed"]["title"] == "Server Settings: Campaign Server"
    assert [field["name"] for field in before["embed"]["fields"]] == [
        "Lookup Settings", "Stat Roll Settings", "Miscellaneous Settings",
    ]
    assert all(value in str(before["embed"]) for value in ("Channel", "4d6kh3", "2014"))
    lookup = "!server_settings view lookup"
    lookup_card = await click(before, "Lookup Settings")
    assert lookup_card["embed"]["title"] == "Lookup Settings"
    await click(lookup_card, "Toggle private lookup results", ctx={**source, "userId": "two"}, ok=False)
    await click(lookup_card, "Toggle private lookup results", ctx=rules, ok=False)
    assert router.runtime.server_settings == {}
    assert not (await command("!servsettings lookup_pm_result on", {**source, "userId": "two"}))["ok"]
    assert not (await command("!servsettings lookup_pm_result on", rules))["ok"]
    assert (await command("!servsettings lookup_pm_result on"))["ok"]
    for text in ("!servsettings inline_enabled 2", "!server_settings view inline", "!servsettings crit_type 99", "!server_settings lookup_pm_result off"):
        assert not (await command(text))["ok"], text
    assert router.runtime.server_settings == {"campaign":{"lookup_pm_result":True}}

    def setting(result, label):
        return next(field["value"] for field in result["messages"][0]["embed"]["fields"] if field["name"] == label)

    assert setting(await command(lookup, {**source,"userId":"two"}), "Lookup results") == "Direct message"
    assert setting(await command(lookup, rules), "Lookup results") == "Channel"
    assert not (await command("!server_settings", dm))["ok"]
    assert not (await command("!server_settings view typo"))["ok"]
    saved = (await command("!servsettings"))["runtime"]
    router = Router()
    router.runtime.load(saved)
    assert setting(await command(lookup), "Lookup results") == "Direct message"
    lookup_card = await click(lookup_card, "Toggle private lookup results")
    assert setting({"messages": [lookup_card]}, "Lookup results") == "Channel"
    lookup_card = await click(lookup_card, "Toggle button selection")
    assert setting({"messages": [lookup_card]}, "Button selection") == "Off"
    home = await click(lookup_card, "Back")
    misc = await click(home, "Miscellaneous Settings")
    await click(misc, "Critical hit damage", ["999"], ok=False)
    misc = await click(misc, "Critical hit damage", ["1"])
    assert setting({"messages": [misc]}, "Critical hit damage") == "Add Max Dice Value"
    await click(await click(misc, "Back"), "Exit")

    copy = {**source, "channelId": "copy", "characterScope": "copy"}
    stats = (await command("!servsettings stats", copy))["messages"][0]
    dice = await click(stats, "Set dice", ctx=copy)
    await click(dice, "Save dice", ["not dice"], ctx=copy, ok=False)
    stats = await click(dice, "Save dice", ["3d6"], ctx=copy)
    assert setting({"messages": [stats]}, "Dice") == "3d6"
    rule = await click(stats, "Add over/under rule", ctx=copy)
    stats = await click(rule, "Save over/under rule", ["1>12"], ctx=copy)
    assert setting({"messages": [stats]}, "Thresholds") == "1 above 12"
    stats = await click(stats, "Remove over/under rule", ["1>12"], ctx=copy)
    assert setting({"messages": [stats]}, "Thresholds") == "None"
    assert setting(await command("!servsettings stats"), "Dice") == "4d6kh3"

    player = {**source, "userId": "two"}
    player_card = (await command("!servsettings", player))["messages"][0]
    player_lookup = await click(player_card, "Lookup Settings", ctx=player)
    assert [c["label"] for c in player_lookup["components"]] == ["Back"]
