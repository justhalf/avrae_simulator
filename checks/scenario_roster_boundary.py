"""Live roster changes cannot be replayed or run subsequent commands."""
from copy import deepcopy

from router import Router


async def main():
    router = Router()
    where = {"serverId": "test", "channelId": "copy", "characterScope": "copy",
             "userId": "mark", "characterId": "aster"}
    workspace = {
        "users": [{"id": "mark", "name": "Mark"}, {"id": "alice", "name": "Alicia"}],
        "characters": [{"id": "aster", "name": "Aster", "ownerId": "mark"}],
        "scripts": [{"id": "giveaway", "kind": "alias", "name": "giveaway", "code": "transferchar Alicia",
                     "scope": "personal", "ownerId": "mark"}],
    }
    original = deepcopy(workspace)

    async def run(text, **extra):
        return await router.execute({"text": text, "context": where, "workspace": workspace, **extra})

    for cmd in ("!char delete Aster", "!transferchar Alicia", "!giveaway",
                "!multiline\n!br before\n!transferchar Alicia\n!i begin"):
        result = await run(cmd, scenarioReplay=True)
        assert not result["ok"] and result.get("replayStop"), (cmd, result["messages"])
        assert not result["state"]["active"], cmd
        assert not ({"characterCopies", "characterDeletes", "selection"} & result.keys()), cmd

    manual = await run("!char delete Aster")
    assert not manual["ok"] and "replayStop" not in manual
    regular = await run("!multiline\n!br before\n!i begin", scenarioReplay=True)
    assert regular["ok"] and regular["state"]["active"] and "replayStop" not in regular
    assert workspace == original
