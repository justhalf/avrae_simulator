"""Confirm only risky snippet writes; leave records intact on decline."""
from router import Router


async def main():
    router = Router()
    ws = {"users": [{"id": "p", "serverRoles": {"s": "dragonspeaker"}}, {"id": "other"}], "scripts": []}
    ctx = {"userId": "p", "serverId": "s", "channelId": "c"}

    async def run(command, context=ctx, ok=True):
        result = await router.execute({"text": command, "context": context, "workspace": ws, "faces": []})
        assert result["ok"] is ok, (command, result["messages"])
        for item in result.get("scriptUpdates", []):
            ws["scripts"] = [row for row in ws["scripts"] if row["id"] != item["id"]] + [item]
        return result

    def pending(result, warning):
        assert result["selection"]["status"] == "pending", result
        assert warning in str(result["messages"]) and not result.get("scriptUpdates"), result

    pending(await run("!snippet adv -b 2"), "built-in argument")
    assert not (await run("no", ok=False)).get("scriptUpdates") and not ws["scripts"]
    pending(await run("!snippet adv -b 2"), "built-in argument")
    assert (await run("yes"))["scriptUpdates"][0]["name"] == "adv"
    assert not (await run("!snippet adv")).get("selection")
    await run("!snippet a -b 1", ok=False)
    assert (await run("!snippet safe_step -b 2"))["scriptUpdates"][0]["name"] == "safe_step"
    pending(await run("!snippet rename safe_step 1d6"), "roll in other commands")
    assert (await run("yes"))["scriptUpdates"][0]["name"] == "1d6"
    pending(await run("!servsnippet -demo -b 1"), "built-in argument")
    assert (await run("yes"))["scriptUpdates"][0]["serverId"] == "s"
    pending(await run("!servsnippet rename -demo dis"), "built-in argument")
    assert not (await run("no", ok=False)).get("scriptUpdates")
    assert any(row["name"] == "-demo" for row in ws["scripts"])
    pending(await run("!snippet serve 1d6"), "roll in other commands")
    assert (await run("yes"))["scriptUpdates"][0]["serverId"] == "s"
    pending(await run("!snippet serve 1d6"), "roll in other commands")
    pending(await run("yes"), "Overwrite server snippet")
    assert not (await run("no")).get("scriptUpdates")
    denied = await run("!servsnippet adv -b 9", {**ctx, "userId": "other"}, ok=False)
    assert "Only a Dragonspeaker" in str(denied["messages"]) and not denied.get("selection")
