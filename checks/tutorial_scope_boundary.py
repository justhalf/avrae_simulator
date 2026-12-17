"""Retired tutorial commands leave normal help, old transcripts, and dice untouched."""

from router import Router


async def main():
    router = Router()
    router.runtime.load({**router.runtime.export(), "tutorials": {"test": {"p": ["spellcasting", 1]}}})
    workspace = {"users": [{"id": "p"}]}
    ctx = {"serverId": "s", "channelId": "test", "userId": "p"}

    async def run(text, *, replay=False, faces=None):
        where = {**ctx, **({"channelId": "copy", "characterScope": "copy"} if replay else {})}
        return await router.execute({"workspace": workspace, "context": where, "text": text,
                                     "scenarioReplay": replay, "faces": faces})

    for text in ("!tutorial", "!tutorial list", "!tutorial quickstart", "!tutorial skip", "!tutorial end"):
        result = await run(text)
        assert not result["ok"] and "out of scope" in str(result["messages"]), result
        assert not result.get("selection")
    assert "tutorials" not in router.runtime.export()
    help_result = await run("!help roll")
    assert help_result["ok"] and "dice" in repr(help_result["messages"]).lower()
    retired = await run("!tutorial quickstart", replay=True)
    assert not retired["ok"] and not retired.get("diceMismatch") and not retired.get("rolls")
    mixed = await run("!multiline !tutorial list\n!r 1d20", replay=True, faces=[17])
    assert not mixed.get("diceMismatch") and mixed["rolls"] == [17], mixed
    assert "out of scope" in repr(mixed["messages"]) and "17" in repr(mixed["messages"])
