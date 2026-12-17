"""Only the intended simulated recipient can accept a saved offer."""
from copy import deepcopy

from router import Router


async def main():
    router = Router()
    mark = {"serverId": "campaign", "channelId": "one", "userId": "mark", "characterId": "aster"}
    alicia = {**mark, "userId": "alice", "characterId": "sentinel"}
    sibling = {**alicia, "channelId": "sibling"}
    ws = {"users": [{"id": "mark", "name": "Mark"}, {"id": "alice", "name": "Alicia"}],
          "characters": [{"id": "aster", "name": "Aster", "ownerId": "mark", "hp": 19},
                         {"id": "sentinel", "name": "Sentinel", "ownerId": "alice"}]}
    before = deepcopy(ws)

    async def command(text, ctx=mark, workspace=ws):
        return await router.execute({"text": text, "context": ctx, "workspace": workspace})

    async def click(card, option, ctx=alicia, workspace=ws, faces=None):
        cid = next(c["id"] for c in card["components"] if c["label"] == option)
        return await router.interact({"componentId": cid, "context": ctx, "workspace": workspace, "faces": faces})

    assert not (await command("!transferchar"))["ok"]
    assert not (await command("!transferchar Mark"))["ok"]
    assert not (await command("!transferchar Alicia", {**mark, "characterScope": "copy"}))["ok"]

    offered = await command("!transferchar Alicia")
    card, = offered["messages"]
    assert offered["ok"] and "characterCopies" not in offered
    for actor in (mark, sibling, {**alicia, "characterScope": "copy"}):
        refused = await click(card, "Accept copy", actor)
        assert not refused["ok"] and "characterCopies" not in refused
    declined = await click(card, "Decline copy")
    assert declined["ok"] and "characterCopies" not in declined
    assert declined["messages"][0]["replaceMessageId"] == card["messageId"]
    assert not (await click(card, "Accept copy"))["ok"]

    offered = await command("!transferchar alice")
    card, = offered["messages"]
    reloaded = Router()
    reloaded.runtime.load(offered["runtime"])
    router = reloaded
    copy = await click(card, "Accept copy")
    assert copy["characterCopies"] == [{"id": f"copy-{card['messageId']}", "sourceId": "aster",
                                       "senderId": "mark", "recipientId": "alice"}]
    assert "Copied Aster" in copy["messages"][0]["content"]
    assert not (await click(card, "Accept copy"))["ok"]

    card, = (await command("!transferchar Alicia"))["messages"]
    changed = deepcopy(ws)
    changed["characters"][0]["hp"] -= 1
    stale = await click(card, "Accept copy", workspace=changed)
    assert "changed" in stale["messages"][0]["content"] and "characterCopies" not in stale
    card, = (await command("!transferchar Alicia"))["messages"]
    router.runtime.character_menus[card["messageId"]]["expires"] = 0
    expired = await click(card, "Accept copy")
    assert not expired["ok"] and "characterCopies" not in expired
    assert ws == before
