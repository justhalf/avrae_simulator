"""A copied encounter can edit and run scripts without changing the live workspace."""
from copy import deepcopy
from router import Router


async def main():
    router = Router()
    address = "10203040-1234-1234-1234-123456789012"
    workspace = {
        "users": [{"id": "p", "name": "Player", "serverRoles": {"s": "dragonspeaker"}}],
        "channels": [{"id": name, "characterScope": name} for name in ("copy", "other")],
        "scripts": [
            {"id": "a", "kind": "alias", "ownerId": "p", "name": "greet", "code": "echo original"},
            {"id": "g", "kind": "gvar", "ownerId": "p", "address": address, "code": "original"},
        ],
    }

    async def run(text, channel="copy", ok=True):
        result = await router.execute({"context": {"channelId": channel, "userId": "p", "serverId": "s"},
                                       "text": text, "workspace": deepcopy(workspace)})
        assert result["ok"] is ok and not result.get("scriptUpdates") and not result.get("scriptDeletes"), result
        return str(result["messages"])

    for kind in ("uvar", "svar"):
        await run(f"!{kind} mood original", "live")
        await run(f"!{kind} mood copied")
    await run("!alias greet echo copied")
    await run("!snippet boost -b 2")
    await run(f"!gvar edit {address} copied")
    await run('!alias savevar echo <drac2>set_uvar("mood", "scripted")</drac2>ok')
    await run("!savevar")
    saved = router.runtime.export()
    router = Router()
    router.runtime.load(saved)
    assert "copied" in await run("!greet") and "scripted" in await run("!uvar mood")
    assert "copied" in await run(f"!gvar {address}") and "copied" in await run("!svar mood")
    assert "-b 2" in await run("!snippet boost")
    await run("!alias delete greet")
    await run("!greet", ok=False)
    await run(f"!gvar delete {address}")
    await run("yes")
    assert "does not exist" in await run(f"!gvar {address}")
    for channel in ("other", "live"):
        for command in ("!greet", "!uvar mood", "!svar mood", f"!gvar {address}"):
            assert "original" in await run(command, channel), (channel, command)
        assert "boost" not in await run("!snippet list", channel)
    router.runtime.purge_playtest({"copy"}, set(), {"copy"})
    assert "copy" not in router.runtime.export()["scenarioScripts"]
