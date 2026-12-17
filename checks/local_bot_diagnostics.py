"""Bot diagnostics report the local worker, never invented Discord service metrics."""
from router import Router


async def main():
    router = Router()
    workspace = {
        "servers": [{"id": "s"}, {"id": "other"}], "users": [{"id": "mark", "name": "Mark"}],
        "characters": [{"id": "a", "ownerId": "mark", "name": "Aster", "hp": 11, "maxHp": 14}],
    }
    ctx = {"serverId": "s", "channelId": "room", "userId": "mark", "characterId": "a"}

    async def send(text, context=ctx, ok=True):
        out = await router.execute({"text": text, "workspace": workspace, "context": context, "faces": []})
        assert out["ok"] is ok and not out["rolls"], (text, out["messages"])
        assert not out.get("characterHealthUpdates")
        return out

    await send("!i begin")
    baseline = (await send("!i join -p 12"))["state"]
    ping = await send("!ping")
    assert ping["state"] == baseline and ping["messages"] == [{"content": "Pong.", "localWorkerPong": True}]
    about = await send("!about")
    assert about["state"] == baseline
    embed = about["messages"][0]["embed"]
    assert embed["title"] == "Avrae Simulator"
    fields = {row["name"]: row["value"] for row in embed["fields"]}
    assert "4.2.96" in fields["Bundled Avrae"] and "46f54842" in fields["Bundled Avrae"]
    assert fields["Local workspace"] == "2 servers · 1 player · 1 character"
    assert "No live Discord" in embed["description"]
    for alias in ("!info", "!stats"):
        assert (await send(alias))["messages"][0]["embed"]["title"] == embed["title"]
    for command in ("ping", "about", "info", "stats"):
        assert "without arguments" in (await send(f"!{command} extra", ok=False))["messages"][0]["content"]
        assert not (await send(f"!{command}", {**ctx, "serverId": None, "channelId": "dm:mark"}))["state"]["active"]
        assert not (await send(f"!{command}", {**ctx, "serverId": "other", "channelId": "other"}))["state"]["active"]
