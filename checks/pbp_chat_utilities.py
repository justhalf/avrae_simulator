"""Verify local play-by-post utilities against the pinned callbacks."""

from router import Router
from cogs5e.pbpUtils import PBPUtils


async def main():
    router = Router()
    workspace = {"users": [{"id": "mark", "name": "Mark"}, {"id": "alicia", "name": "Alicia"}]}
    table = {"serverId": "campaign", "channelId": "table", "userId": "mark"}
    dm = {"channelId": "dm:alicia", "userId": "alicia"}

    async def send(text, context=table, *, ok=True):
        result = await router.execute({"text": text, "context": context, "workspace": workspace, "faces": []})
        assert result["ok"] is ok and not result["rolls"], (text, result)
        assert not result["state"]["active"] and not result.get("characterHealthUpdates"), result
        return result["messages"][-1]

    for context in (table, dm):
        native = router.context({"context": context, "workspace": workspace})
        await PBPUtils.br.callback(None, native)
        assert await send("!br", context) == native.messages[-1]
        for a, b in ((3, 4), (-7, 24), (1, 1), (0, 0)):
            native.messages.clear()
            await PBPUtils.pythag.callback(None, native, a, b)
            quoted = f'!pythag "{a}" {b}'
            assert await send(quoted, context) == native.messages[-1], quoted
    for text in ("!pythag", "!pythag 4", "!pythag 3.5 4", "!pythag up 4", "!pythag 4 " + "9" * 500):
        assert "two integers" in (await send(text, ok=False))["content"]
    for path in ("br", "pythag"):
        assert "Implemented" in repr((await send(f"!help {path}"))["embed"])
    print("Play-by-post scene breaks and diagonals match native replies, including in DMs.")
