"""Verify exact-name, owner-scoped persistence for character-variable commands."""
import asyncio
from copy import deepcopy

from router import Router


async def main():
    hero = {"id": "hero", "name": "Hero", "ownerId": "player", "hp": 10, "maxHp": 10,
            "cvars": {"Keep": "one", "keep": "two"}}
    ws = {"characters": [hero], "channels": [{"id": "copy", "characterScope": "copy"}]}
    ctx = {"serverId": "server", "channelId": "playtest", "userId": "player", "characterId": "hero"}
    router = Router()

    async def run(text, expected=None, *, where=None, ok=True):
        r = await router.execute({"text": text, "context": {**ctx, **(where or {})}, "workspace": deepcopy(ws)})
        assert r["ok"] == ok, (text, r["messages"])
        assert r.get("characterHealthUpdates", []) == ([{"id": "hero", "cvarChanges": expected}] if expected else []), (
            text, r.get("characterHealthUpdates", []), expected)
        for key, value in (expected or {}).items():
            if value is None:
                hero["cvars"].pop(key, None)
            else:
                hero["cvars"][key] = value
        return r

    await run("!cvar list")
    await run("!cvar Keep")
    await run("!cvar proficiencyBonus nope", ok=False)
    await run("!cvar missing")
    await run("!cvar remove missing")
    await run("!cvar Tactical two words", {"Tactical": "two words"})
    await run("!cvar Tactical two words")
    result = await run("!cvar remove Keep", {"Keep": None})
    router = Router()
    router.runtime.load(result["runtime"])
    result = await run("!cvar list")
    assert result["runtime"]["characters"]["hero"]["cvars"] == {"keep": "two", "Tactical": "two words"}
    result = await run("!cvar Tactical copied", where={"channelId": "copy"})
    assert result["runtime"]["characters"]['["copy","hero"]']["cvars"]["Tactical"] == "copied"
    assert hero["cvars"]["Tactical"] == "two words"
    await run("!cvar Tactical bad", where={"userId": "stranger"}, ok=False)
    prompt = await run("!cvar deleteall")
    assert prompt["selection"]["status"] == "pending"
    await run("2")
    assert set(hero["cvars"]) == {"keep", "Tactical"}
    prompt = await run("!cvar deleteall")
    assert prompt["selection"]["status"] == "pending"
    result = await run("1", {"keep": None, "Tactical": None})
    assert not hero["cvars"]
    router = Router()
    router.runtime.load(result["runtime"])
    await run("!cvar deleteall")
    # Multiline serialization must not reintroduce an earlier value after deletion.
    await run("!multiline !cvar New abc\n!cvar remove New")
    assert not hero["cvars"]

    # A newly edited sheet key must not revert unrelated older runtime-only values.
    hero["cvars"].update({"Seed": "old", "Unrelated": "authored"})
    r = await run("!cvar list")
    state = r["runtime"]
    state["characters"]["hero"]["cvars"]["Unrelated"] = "runtime"
    router = Router()
    router.runtime.load(state)
    r = await run("!cvar Seed fresh", {"Seed": "fresh"})
    r = await run("!cvar list")
    assert r["runtime"]["characters"]["hero"]["cvars"] == {"Seed": "fresh", "Unrelated": "runtime"}


if __name__ == "__main__":
    asyncio.run(main())
