"""Exercise native sheet and appearance embeds without external sheet providers."""
from copy import deepcopy

from router import Router

async def main():
    router = Router()
    ctx = {"channelId": "room", "serverId": "s", "userId": "one", "characterId": "a"}
    spec = {"id": "a", "ownerId": "one", "name": "Aster", "hp": 12, "maxHp": 21,
            "ac": 17, "proficiency": 3, "race": "Human", "levels": {"Fighter": 4},
            "coinpurse": {"pp": 0, "gp": 21, "ep": 0, "sp": 3, "cp": 0},
            "description": "Quiet scout", "image": "https://example.test/aster.png"}
    other = {"id": "b", "ownerId": "two", "name": "Beryl", "hp": 11, "maxHp": 13}
    workspace = {"characters": [spec, other]}
    initial = deepcopy(workspace)

    async def run(text, ok=True, **overrides):
        result = await router.execute({"text": text, "workspace": workspace, "context": {**ctx, **overrides}})
        assert result["ok"] is ok, (text, result["messages"])
        assert not result.get("characterHealthUpdates"), result
        return result["messages"][-1]

    sheet = (await run("!sheet"))["embed"]
    assert sheet["author"]["name"] == "Aster", sheet
    assert all(x in sheet["description"] for x in ("Human", "Fighter", "**AC**: 17", "12/21", "+3")), sheet
    currency = next(field["value"] for field in sheet["fields"] if field["name"] == "Currency")
    assert "21 gp" in currency and "3 sp" in currency and "<:" not in currency, currency
    assert "!update" not in str(sheet.get("footer")), sheet
    desc = (await run("!desc"))["embed"]
    assert desc["title"] == "Aster" and desc["description"] == "Quiet scout", desc
    portrait = (await run("!portrait"))["embed"]
    assert portrait["title"] == "Aster" and portrait["image"]["url"] == spec["image"], portrait
    assert "No image" in (await run("!portrait", userId="two", characterId="b"))["content"]
    assert (await run("!desc", userId="two", characterId="b"))["embed"]["description"] == "No description available."
    for cmd in ("!sheet", "!desc", "!portrait"):
        assert "Beryl" not in str(await run(cmd, ok=False, characterId=None))
        assert "Quiet scout" not in str(await run(cmd, ok=False, userId="two"))
    assert "HTTPS" in (await run("!portrait edit invalid", ok=False))["content"]
    assert workspace == initial
