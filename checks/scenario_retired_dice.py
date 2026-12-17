"""Retired nested generators cannot shift a legacy step's later rolls."""
from router import Router


async def main():
    router = Router()
    ctx = {"serverId": "server", "channelId": "copy", "characterScope": "copy", "userId": "mark"}
    workspace = {"scripts": [{"id": "old", "kind": "alias", "name": "old",
                              "code": "multiline\n!name\n!roll 1d20", "ownerId": "mark"}]}

    async def run(text, faces=None, **payload):
        return await router.execute({"context": ctx, "workspace": workspace, "text": text, "faces": faces,
                                     "scenarioReplay": True, **payload})

    mixed = "!multiline\n!randname\n!roll 1d20\n!i begin"
    for text in (mixed, "!old"):
        blocked = await run(text, [1, 2, 3, 17])
        assert not blocked["ok"] and "older recording" in blocked.get("replayStop", ""), blocked
        assert not blocked["rolls"] and not blocked["state"]["active"] and "diceMismatch" not in blocked
        assert not any("1d20" in message.get("content", "") for message in blocked["messages"])
    fixed = await run(mixed, [17], currentDice=True)
    assert not fixed["ok"] and "replayStop" not in fixed and fixed["rolls"] == [17], fixed
    assert fixed["state"]["active"]
    first = await run("!multiline\n!roll 1d20\n!name\n!roll 1d20", [7, 1, 2, 3, 17])
    assert first["rolls"] == [7] and first.get("replayStop")
    for text, faces in (("!randchar", [3] * 24), ("!name", [3, 2, 1])):
        skipped = await run(text, faces)
        assert not skipped["rolls"] and "replayStop" not in skipped and "diceMismatch" not in skipped
    assert (await run("!roll 1d20", [17]))["rolls"] == [17]
