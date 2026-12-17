"""Run canonical command counts against the packaged Avrae router."""

from copy import deepcopy

from router import Router


async def main():
    router = Router()
    workspace = {
        "users": [{"id": "mark", "serverRoles": {"table": "dragonspeaker"}}, {"id": "alicia"}],
        "characters": [{"id": "hero", "ownerId": "mark", "name": "Hero", "hp": 16, "maxHp": 20}],
    }
    ctx = {"serverId": "table", "channelId": "room", "userId": "mark", "characterId": "hero"}
    dm = {"channelId": "dm:mark", "userId": "mark"}

    async def run(text, context=ctx, *, ok=True, **options):
        result = await router.execute({"text": text, "context": context, "workspace": workspace, **options})
        assert result["ok"] is ok, (text, result["messages"])
        return result

    def report(result):
        content = result["messages"][-1]["content"]
        assert "this conversation" in content and "current browser session" in content, content
        body = content.split("```")[1].strip().splitlines()
        return [(name.strip(), int(count)) for name, count in (line.split(":") for line in body[:-1])], body[-1]

    first = await router.execute({"text": "!commandstats", "context": ctx, "workspace": workspace})
    assert first["ok"], first["messages"]
    assert report(first) == ([("commandstats", 1)], "1 total")
    await run("!r 1d6", faces=[4])
    await run("!RoLl 1d6", faces=[5])
    await run("!i begin")
    baseline = await run("!i join -p 12")
    await run("hello")
    await run("!unrecognized", ok=False)
    await run("!test !roll 1d6")
    await run("!multi\n!echo marker\n!r 1d6", faces=[2])
    await run("!commandstats nope", ok=False)
    top = await run("!commandstats 2")
    assert report(top) == ([("commandstats", 3), ("roll", 3)], "11 total"), report(top)
    assert top["state"] == baseline["state"]
    assert top["runtime"]["characters"] == baseline["runtime"]["characters"]
    assert "commandCounts" not in top["runtime"]
    saved_runtime = deepcopy(top["runtime"])
    rows, _ = report(await run("!commandstats -2"))
    assert rows == [("multiline", 1), ("echo", 1)], rows
    rows, _ = report(await run("!commandstats 0", {**ctx, "userId": "alicia"}))
    assert dict(rows) == {"commandstats": 5, "roll": 3, "init begin": 1, "init join": 1, "test": 1, "multiline": 1, "echo": 1}, rows

    for sibling in ({**ctx, "channelId": "sibling"}, dm, {**ctx, "serverId": "other"},
                    {**ctx, "channelId": "copy", "characterScope": "copy"}):
        assert report(await run("!commandstats", sibling)) == ([("commandstats", 1)], "1 total")

    # The same parser works after prefix changes and picks canonical subcommands.
    assert (await run("!prefix ~"))["selection"]
    await run("yes")
    await run("!r 1d6")
    await run("~r 1d6", faces=[6])
    rows, _ = report(await run("@Avrae commandstats 0"))
    assert dict(rows)["roll"] == 4 and dict(rows)["prefix"] == 1, rows

    # A new worker can restore game state without importing the old session analytics.
    router = Router()
    router.runtime.load(saved_runtime)
    restored = await run("!commandstats")
    assert report(restored) == ([("commandstats", 1)], "1 total")
    assert restored["state"] == baseline["state"]
    router.runtime.purge_playtest({"room"}, set(), set())
    assert report(await run("!commandstats")) == ([("commandstats", 1)], "1 total")
