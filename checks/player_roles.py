"""Player/Dragonspeaker privileges stay within the simulated server."""
from unittest.mock import AsyncMock, patch

from router import Router


async def main():
    router = Router()
    player = {"id": "p", "name": "P"}
    dragon = {"id": "d", "name": "D", "serverRoles": {"one": "dragonspeaker"}}
    ws = {
        "users": [player, dragon],
        "scripts": [
            {"id": "shared", "kind": "alias", "scope": "server", "serverId": "one", "name": "shared", "code": "echo original"},
            {"id": "snippet", "kind": "snippet", "scope": "server", "serverId": "one", "name": "boost", "code": "-b 2"},
            {"id": "personal", "kind": "alias", "scope": "user", "ownerId": "d", "name": "shared", "code": "echo replacement"},
        ],
    }

    async def run(command, who="p", server="one", ok=True, **untrusted_context):
        context = {"userId": who, "serverId": server, "channelId": "chat", **untrusted_context}
        reply = await router.execute({"text": command, "workspace": ws, "context": context, "faces": []})
        assert reply["ok"] is ok, (command, reply["messages"])
        return reply

    assert "original" in str((await run("!shared"))["messages"])
    assert "original" in str((await run("!servalias shared"))["messages"])
    assert "boost" in str((await run("!serversnippet list"))["messages"])
    for command in ("!servalias shared echo changed", "!servalias rename shared changed", "!servalias remove shared",
                    "!servalias deleteall", "!servsnippet boost -b 3", "!servsnippet rename boost other",
                    "!servsnippet remove boost", "!servsnippet deleteall", "!alias serve shared",
                    "!snippet serve boost", "!servervar data value", "!svar remove data"):
        denied = await run(command, ok=False, role="dragonspeaker")
        assert "Dragonspeaker" in str(denied["messages"]), denied
        assert not denied.get("scriptUpdates") and not denied.get("scriptDeletes"), denied

    assert (await run("!servalias new echo hello", who="d"))["scriptUpdates"][0]["serverId"] == "one"
    await run("!servalias new echo hello", who="d", server="two", ok=False)
    await run("!servalias list", who="d", server=None, ok=False)
    await run("!svar data dragon", who="d")
    assert "dragon" in str((await run("!svar data"))["messages"])
    await run("!svar remove data", who="d")
    assert "not defined" in str((await run("!svar data"))["messages"])
    # A preceding initiative command must not replace server-specific permissions
    # with an imported legacy role, even inside the same invocation.
    player["roles"] = ["Dragonspeaker"]
    with patch("router.sleep", new_callable=AsyncMock):
        await run("!multiline !i begin\n!svar note allowed", who="d")
        denied = await run("!multiline !i list\n!svar note blocked", ok=False)
        assert "Dragonspeaker" in str(denied["messages"]), denied
        assert "allowed" in str((await run("!svar note"))["messages"])
        await run("!multiline !i begin\n!svar note blocked", who="d", server="two", ok=False)
    assert "not defined" in str((await run("!svar note", server="two"))["messages"])

    pending = await run("!alias serve shared", who="d")
    control = next(c for m in pending["messages"] for c in m.get("components", []) if c["label"] == "1. Confirm")
    dragon["serverRoles"] = {}
    denied = await router.interact({"componentId": control["id"], "workspace": ws, "faces": [],
                                    "context": {"userId": "d", "serverId": "one", "channelId": "chat"}})
    assert not denied["ok"] and not denied.get("scriptUpdates"), denied
    assert "original" in str((await run("!shared"))["messages"])
