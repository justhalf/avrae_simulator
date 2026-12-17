"""Check native override semantics and persistence for local descriptions."""

from router import Router


async def main():
    router = Router()
    sheet = {"id": "a", "ownerId": "one", "name": "Aster", "description": "Default", "hp": 10,
             "native": {"overrides": {"desc": "Imported override", "image": "https://example.test/image.png"}}}
    other = {"id": "b", "ownerId": "two", "name": "Beryl", "description": "Other player", "hp": 10}
    workspace = {"characters": [sheet, other], "channels": [{"id": "copy", "characterScope": "testcopy"}]}
    context = {"channelId": "room", "serverId": "s", "characterId": "a", "userId": "one"}

    async def run(cmd, *, ok=True, changes=None, expect=None, **ctx):
        result = await router.execute({"text": cmd, "workspace": workspace, "context": {**context, **ctx}})
        assert result["ok"] is ok, (cmd, result["messages"])
        if changes is None:
            assert not result.get("characterHealthUpdates"), result
        else:
            assert result["characterHealthUpdates"] == [{"id": "a", "descriptionOverride": changes[0]}], result
            sheet["native"]["overrides"]["desc"] = changes[0]
        if expect is not None:
            assert result["messages"][-1]["embed"]["description"] == expect, result
        return result

    await run("!desc", expect="Imported override")
    await run("!multiline\n!desc edit Scout of the North\n!desc", changes=["Scout of the North"],
              expect="Scout of the North")
    router = Router()  # A fresh engine reads the saved Characters record.
    await run("!desc", expect="Scout of the North")
    await run("!desc delete", changes=[None])
    router = Router()
    await run("!desc", expect="Default")
    await run("!desc edit", ok=False)
    await run("!desc remove extra", ok=False)
    await run("!desc edit Not allowed", ok=False, userId="two")
    await run("!desc edit Copied only", channelId="copy")
    await run("!desc", channelId="copy", expect="Copied only")
    sheet["hp"] = 9
    await run("!desc", channelId="copy", expect="Copied only")
    await run("!desc", expect="Default")
    await run("!desc remove", channelId="copy")
    await run("!desc", channelId="copy", expect="Default")
    assert sheet["native"]["overrides"]["image"] == "https://example.test/image.png"
    assert other["description"] == "Other player"
