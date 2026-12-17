"""Check scoped character selection, precedence, fallback and ownership."""
from router import Router


async def main():
    router = Router()
    roster = [{"id": id_, "name": name, "ownerId": owner, "hp": hp, "maxHp": hp}
              for id_, name, owner, hp in [("a", "Aster", "one", 10), ("b", "Beryl", "one", 20),
                                           ("c", "Coral", "one", 30), ("d", "Dew", "two", 40)]]
    workspace = {"characters": roster, "channels": [{"id": "one"}, {"id": "copy", "characterScope": "copy"}]}
    context = {"serverId": "s", "channelId": "one", "userId": "one", "characterId": "a",
               "characterBindings": {"global": "a", "server": None, "channel": None}}

    async def run(text, *, bindings=None, ok=True, **overrides):
        ctx = {**context, **overrides}
        if bindings is not None:
            ctx["characterBindings"] = bindings
            ctx["characterId"] = next((bindings.get(key) for key in ("channel", "server", "global")
                                       if bindings.get(key)), None)
        result = await router.execute({"text": text, "context": ctx, "workspace": workspace})
        assert result["ok"] is ok, (text, result["messages"])
        return result

    current = {"global": "a", "server": "b", "channel": "c"}
    batch = await run("!multiline\n!char server Beryl\n!g hp\n!char channel Coral\n!g hp")
    assert batch["scopedCharacterChanges"] == [
        {"scope": "server", "characterId": "b"}, {"scope": "channel", "characterId": "c"}], batch
    assert "20/20" in str(batch["messages"]) and "30/30" in str(batch["messages"])
    status = (await run("!char", bindings=current))["messages"][0]["content"]
    assert all(text in status for text in ("Global: Aster", "Server: Beryl", "Channel: Coral")), status
    batch = await run("!multiline\n!char Aster\n!char channel unset\n!g hp\n!char server reset\n!g hp", bindings=current)
    assert batch["scopedCharacterChanges"] == [
        {"scope": "channel", "characterId": None}, {"scope": "server", "characterId": None}], batch
    assert "20/20" in str(batch["messages"]) and "10/10" in str(batch["messages"])
    batch = await run("!multiline\n!char Beryl\n!g hp\n!char resetall\n!g hp", bindings=current)
    assert batch["activeCharacterChange"]["characterId"] == "b"
    assert batch["scopedCharacterChanges"] == [{"scope": "resetall", "characterId": None}]
    assert "30/30" in str(batch["messages"]) and "20/20" in str(batch["messages"])
    denied = await run("!char server Dew")
    assert "scopedCharacterChanges" not in denied
    assert all("Dew" not in choice["label"] for message in denied["messages"] for choice in message.get("components", []))
    assert denied["selection"]["status"] == "pending"
    await run("c", ok=False)
    await run("!char server Beryl", serverId=None, ok=False)
    copied = await run("!char channel Coral", channelId="copy")
    assert copied["scopedCharacterChanges"] == [{"scope": "channel", "characterId": "c"}]
    assert "Current active character: Coral." in copied["messages"][-1]["content"]
