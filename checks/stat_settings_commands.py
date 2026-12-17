"""Test local stat settings through the production parser and native roller."""
from router import Router
from cogs5e.models.errors import InvalidArgument


async def main():
    router = Router()
    ws = {"users": [
        {"id": "keeper", "name": "Keeper", "serverRoles": {"hall": "dragonspeaker"}},
        {"id": "guest", "name": "Guest"},
    ]}
    live = {"userId": "keeper", "serverId": "hall", "channelId": "table"}
    sibling = {**live, "channelId": "other-table"}
    second = {**live, "serverId": "another", "channelId": "elsewhere"}
    dm = {"userId": "keeper", "channelId": "dm:keeper"}
    guest = {**live, "userId": "guest"}
    copy = {**live, "characterScope": "copy", "channelId": "copy"}

    async def cmd(text, ctx=live, faces=None, ok=True):
        result = await router.execute({"text": text, "context": ctx, "workspace": ws, "faces": faces})
        assert result["ok"] is ok, (text, result["messages"])
        assert not result.get("characterHealthUpdates")
        return result

    async def field(name, ctx=live):
        view = (await cmd("!server_settings view stats", ctx))["messages"][-1]["embed"]
        return next(row["value"] for row in view["fields"] if row["name"] == name)

    for ctx in (guest, second, dm):
        await cmd("!servsettings stats dice 1d6", ctx, ok=False)
    assert await field("Dice") == "4d6kh3"
    initial = router.context({"context": live, "workspace": ws}).capture_server_settings()
    await cmd("!servsettings stats dice 1d6")
    await cmd("!servsettings stats sets 2")
    await cmd("!servsettings stats scores 2")
    await cmd("!servsettings stats assign Force, Luck")
    await cmd("!servsettings stats minimum 5")
    await cmd("!servsettings stats maximum 10")
    await cmd("!servsettings stats rules 1>3,1<6")

    for edit in ("dice 1d", "sets 26", "scores 0", "assign default", "assign Force, ",
                 "minimum -1", "minimum 11", "maximum 4", "rules bad", "rules 1>3,2>3", "typo 7"):
        await cmd("!servsettings stats " + edit, ok=False)
    assert await field("Dice", sibling) == "1d6"
    assert await field("Dice", second) == "4d6kh3"
    assert await field("Stat names", guest) == "Force, Luck"
    await cmd("!server_settings stats dice 2d6", ok=False)
    await cmd("!multiline !i begin\n!servsettings stats sets 2")
    await cmd("!multiline !i list\n!servsettings stats scores 1", guest, ok=False)

    # The first 1+2 set fails, then the native roller accepts two valid sets.
    result = await cmd("!rollstats", guest, [1, 2, 4, 2, 5, 4])
    rows = result["messages"][-1]["embed"]["fields"]
    assert len(rows) == 2 and "Force:" in rows[0]["value"] and "Luck:" in rows[1]["value"]
    assert "Total = `6`" in rows[0]["value"] and "Total = `9`" in rows[1]["value"]
    reloaded = Router()
    reloaded.runtime.load(result["runtime"])
    router = reloaded
    assert await field("Dice") == "1d6"
    ctx = router.context({"context": copy, "workspace": ws})
    # A checkpoint predating saved stat rules keeps the existing settings until edited.
    ctx.runtime.scenario_server_settings[ctx.scenario_server_key] = {"lookup_pm_result": True}
    assert await field("Dice", copy) == "1d6"
    await cmd("!servsettings stats sets 3", copy)
    await cmd("!servsettings stats dice default")
    assert await field("Dice", copy) == "1d6" and await field("Sets", copy) == "3"
    assert await field("Sets", sibling) == "2"
    ctx.runtime.scenario_server_settings[ctx.scenario_server_key] = ctx.prepare_server_settings_restore(initial)
    assert await field("Dice", copy) == "4d6kh3" and await field("Sets", copy) == "1"

    for bad in ({"randchar_sets": "2"}, {"randchar_dice": "1d"}, {"randchar_rules": [{"type": "gt"}]},
                {"randchar_straight": True, "randchar_num": 3}):
        try:
            ctx.prepare_server_settings_restore(bad)
        except InvalidArgument:
            continue
        raise AssertionError(f"Accepted an invalid snapshot: {bad}")

    await cmd("!servsettings stats scores 3")
    assert await field("Assign in order") == "Off"
    await cmd("!servsettings stats rules reset")
    await cmd("!servsettings stats minimum reset")
    await cmd("!servsettings stats maximum reset")
    assert await field("Thresholds") == "None"
    assert await field("Minimum total") == await field("Maximum total") == "None"
