"""Contract between the native scripted roller and scenario replay."""
import asyncio

from router import Router


async def main():
    router = Router()
    ctx = {"serverId": "test", "channelId": "copy", "userId": "one", "characterScope": "copy"}

    async def run(text, faces=None, expected=None):
        r = await router.execute({"text": text, "faces": faces, "context": ctx})
        if expected:
            assert not r["ok"] and expected in r.get("diceMismatch", ""), (text, r)
            assert expected in r["messages"][-1]["content"], (text, r)
        else:
            assert r["ok"] and "diceMismatch" not in r, (text, r)
        return r

    assert (await run("!r 2d6", [3, 5]))["rolls"] == [3, 5]
    assert len((await run("!r 1d6"))["rolls"]) == 1
    await run("!echo no dice", [])
    await run("!r 2d6", [3], "requested another die")
    await run("!r 1d6", [7], "Face 7 is invalid")
    await run("!r 1d6", [3, 5], "Unused scripted faces [5]")
    await run("!r 1d6", [], "requested another die")
    multi = await run("!multiline\n!r 2d6\n!echo never after mismatch", [3], "requested another die")
    assert not any("never after mismatch" in m.get("content", "") for m in multi["messages"])
    r = await router.execute({"text": "!not-a-command", "faces": [], "context": ctx})
    assert not r["ok"] and "diceMismatch" not in r, r
    await run("!not-a-command", [4], "Unused scripted faces [4]")
    r = await router.interact({"componentId": "cs:faker:autoconvert_coins", "faces": [6], "context": ctx})
    assert not r["ok"] and "Unused scripted faces [6]" in r.get("diceMismatch", ""), r


if __name__ == "__main__":
    asyncio.run(main())
