"""Check stat rolls against the native roller, without needing a sheet."""

import asyncio

from router import Router


async def main():
    router = Router()
    test_faces = [1, 2, 3, 4, 2, 3, 4, 5, 3, 4, 5, 6, 6, 6, 6, 1, 5, 5, 5, 1, 4, 4, 4, 1]
    campaign = {"userId": "reader", "serverId": "campaign", "channelId": "table"}
    other = {**campaign, "serverId": "other"}
    dm = {"userId": "reader", "channelId": "dm:reader"}

    async def cmd(command, context=campaign, faces=()):
        reply = await router.execute({"text": command, "context": context, "workspace": {}, "faces": list(faces)})
        assert not reply["state"]["active"] and not reply.get("characterHealthUpdates")
        return reply

    async def standard(context):
        result = await cmd("!rollstats", context, test_faces)
        assert result["ok"] and result["rolls"] == test_faces, result
        embed = result["messages"][-1]["embed"]
        assert embed["title"] == "Generating Random Stats", embed
        assert "Total = `81`" in embed["fields"][0]["value"], embed
        assert embed["fields"][0]["value"].count("Stat ") == 6

    await standard(campaign)
    await standard(dm)
    args = await cmd("!rollstats 3d6")
    assert not args["ok"] and "!rollstats" in args["messages"][-1]["content"]
    error = await cmd("!rollstats", faces=test_faces[:-1])
    assert not error["ok"] and error.get("diceMismatch")
    extra = await cmd("!rollstats", faces=[*test_faces, 1])
    assert not extra["ok"] and extra.get("diceMismatch")

    router.runtime.server_settings["campaign"] = {
        "randchar_dice": "1d6", "randchar_sets": 2, "randchar_num": 2,
        "randchar_straight": True, "randchar_stat_names": ["A", "B"],
        "randchar_min": 8, "randchar_rules": [{"type": "gt", "value": 4, "amount": 1}],
    }
    authored = await cmd("!rollstats", faces=[1, 2, 6, 4, 5, 3])
    assert authored["ok"] and authored["rolls"] == [1, 2, 6, 4, 5, 3], authored
    fields = authored["messages"][-1]["embed"]["fields"]
    assert ["`10`" in fields[0]["value"], "`8`" in fields[1]["value"]] == [True, True]
    assert "**A:**" in fields[0]["value"] and "**B:**" in fields[1]["value"]
    await standard(other)
    await standard(dm)
    menu = await cmd("!servsettings view stats")
    assert menu["ok"] and menu["messages"][-1]["embed"]["title"] == "Stat Roll Settings"
    assert "1d6" in repr(menu["messages"][-1]["embed"])
    help_reply = await cmd("!help rollstats")
    assert "Implemented" in repr(help_reply["messages"][-1]["embed"])
    print("Default and configured native stat rolls, deterministic dice and server isolation verified.")


if __name__ == "__main__":
    asyncio.run(main())
