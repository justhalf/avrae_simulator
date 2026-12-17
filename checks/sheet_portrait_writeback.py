"""Check portrait override edits without loading any remote images."""
from router import Router


async def main():
    router = Router()
    original = "https://example.test/default.png"
    changed = "http://images.example.test:8080/new.png"
    copy = "https://example.test/copy.png"
    spec = {"id": "a", "ownerId": "one", "name": "Aster", "image": original,
            "native": {"overrides": {"desc": "Preserve this"}}}
    workspace = {"characters": [spec], "channels": [{"id": "copy", "characterScope": "copy"}]}
    ctx = {"serverId": "s", "channelId": "main", "userId": "one", "characterId": "a"}
    unchanged = object()

    async def run(command, *, ok=True, change=unchanged, image=unchanged, **overrides):
        result = await router.execute({"text": command, "workspace": workspace, "context": {**ctx, **overrides}})
        assert result["ok"] is ok, (command, result["messages"])
        if change is unchanged:
            assert not result.get("characterHealthUpdates"), result
        else:
            assert result["characterHealthUpdates"] == [{"id": "a", "portraitOverride": change}], result
            spec["native"]["overrides"]["image"] = change
        if image is not unchanged:
            embed = result["messages"][-1]["embed"]
            assert embed["image"]["url"] == image and "footer" not in embed, result

    await run("!portrait", image=original)
    await run(f"!multiline\n!portrait edit {changed}\n!portrait", image=changed, change=changed)
    router = Router()
    await run("!portrait", image=changed)
    for invalid in ("javascript:alert(1)", "https://name:pass@example.test/a", "https://", "https://example.test:abc/x", "https://example.test/ a"):
        await run(f"!portrait edit {invalid}", ok=False)
    await run("!portrait update", ok=False)
    await run("!portrait remove extra", ok=False)
    await run(f"!portrait edit {copy}", ok=False, userId="two")
    await run(f"!portrait edit {copy}", channelId="copy")
    await run("!portrait", image=copy, channelId="copy")
    spec["hp"] = 8
    await run("!portrait", image=copy, channelId="copy")
    await run("!portrait", image=changed)
    await run("!portrait delete", change=None)
    router = Router()
    await run("!portrait", image=original)
    assert spec["native"]["overrides"]["desc"] == "Preserve this"
