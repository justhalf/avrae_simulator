"""Local persona avatar lookup never uses character portraits or live Discord."""
from copy import deepcopy

from router import Router


async def main():
    router = Router()
    ctx = {"serverId": "campaign", "channelId": "one", "userId": "mark", "characterId": "mark-sheet"}
    workspace = {
        "users": [{"id": "mark", "name": "Mark", "avatarUrl": "https://images.example.test/mark.png"},
                  {"id": "alice", "name": "Alicia"},
                  {"id": "other", "name": "Alistair", "avatarUrl": "https://user:pass@example.test/other.png"}],
        "characters": [{"id": "mark-sheet", "name": "Aster", "ownerId": "mark",
                        "image": "https://different.example.test/portrait.png"}],
    }
    before = deepcopy(workspace)

    async def execute(text, where=ctx):
        return await router.execute({"text": text, "context": where, "workspace": workspace})

    own = await execute("!avatar")
    image, = own["messages"]
    assert image["embed"]["image"]["url"] == workspace["users"][0]["avatarUrl"]
    assert "portrait" not in str(own["messages"])
    assert "default avatar" in str((await execute("!avatar Alicia"))["messages"])
    assert "saved avatar URL is unavailable" in str((await execute("!avatar other"))["messages"])
    assert not (await execute("!avatar NotHere"))["ok"]
    choices = await execute("!avatar Ali")
    option = next(c for m in choices["messages"] for c in m.get("components", []) if "Alicia" in c["label"])
    r = await router.interact({"componentId": option["id"], "context": ctx, "workspace": workspace})
    assert "default avatar" in str(r["messages"])
    dm = await execute("!avatar", {**ctx, "serverId": None, "channelId": "dm:mark", "characterId": None})
    assert dm["messages"][0]["embed"]["image"]["url"] == image["embed"]["image"]["url"]
    assert workspace == before
