"""Switch the active local sheet without crossing persona ownership."""
import asyncio

from router import Router


async def main():
    router = Router()
    roster = [{"id": "a", "name": "Aster", "ownerId": "one", "hp": 7, "maxHp": 8},
              {"id": "b", "name": "Beryl", "ownerId": "one", "hp": 10, "maxHp": 14},
              {"id": "c", "name": "Beryl Watch", "ownerId": "one", "hp": 22, "maxHp": 24},
              {"id": "d", "name": "Foreign", "ownerId": "two", "hp": 12, "maxHp": 12},
              {"id": "u", "name": "Unowned", "ownerId": None, "hp": 12, "maxHp": 12}]
    ws = {"characters": roster, "channels": [{"id": "copy", "characterScope": "copy"}]}
    ctx = {"serverId": "s", "channelId": "room", "userId": "one", "characterId": "a"}

    async def run(text, where=ctx, success=True):
        result = await router.execute({"text": text, "workspace": ws, "context": dict(where)})
        assert result["ok"] is success, (text, result["messages"])
        return result

    def content(result):
        return str(result["messages"])

    status = await run("!character")
    assert "Current active character: Aster" in content(status) and "activeCharacterChange" not in status
    listed = await run("!char list")
    assert all(name in content(listed) for name in ("Aster", "Beryl", "Beryl Watch"))
    assert not any(name in content(listed) for name in ("Foreign", "Unowned"))
    other = await run("!char list", {**ctx, "userId": "two", "characterId": "d"})
    assert "Foreign" in content(other) and "Aster" not in content(other)
    none = await run("!character", {**ctx, "characterId": None})
    assert "No active character" in content(none)
    assert "activeCharacterChange" not in await run("!char aster")
    for name in ("Foreign", "Unowned"):
        result = await router.execute({"text": f"!char {name}", "workspace": ws, "context": dict(ctx)})
        assert "activeCharacterChange" not in result
        assert not any(name in item["label"] for message in result["messages"] for item in message.get("components", []))
    await run("!char @@@", success=False)
    await run("!char server Beryl", {**ctx, "serverId": None}, success=False)

    pending = await run("!char Ber")
    button = next(c for c in pending["messages"][-1]["components"] if "Beryl Watch" in c["label"])
    assert "activeCharacterChange" not in pending
    denied = await router.interact({"componentId": button["id"], "workspace": ws,
                                   "context": {**ctx, "userId": "two", "characterId": "d"}})
    assert not denied["ok"] and "activeCharacterChange" not in denied
    chosen = await router.interact({"componentId": button["id"], "workspace": ws, "context": dict(ctx)})
    assert chosen["activeCharacterChange"] == {"userId": "one", "characterId": "c"}
    batch = await run("!multiline\n!char Beryl\n!g hp")
    assert batch["activeCharacterChange"] == {"userId": "one", "characterId": "b"}
    assert "10/14" in content(batch)
    switched = await run("!char Beryl", {**ctx, "channelId": "copy"})
    assert switched["activeCharacterChange"] == {"userId": "one", "characterId": "b"}
    assert roster[0]["hp"] == 7 and roster[1]["hp"] == 10


if __name__ == "__main__":
    asyncio.run(main())
