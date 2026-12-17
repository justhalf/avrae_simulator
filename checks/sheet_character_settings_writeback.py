"""Verify legacy and interactive character settings on the authored sheet."""
import asyncio
from copy import deepcopy

from router import Router


async def main():
    hero = {"id": "hero", "name": "Hero", "ownerId": "player", "hp": 10, "color": "#112233",
            "edition": "2014", "native": {"options_v2": {"compact_coins": True}}}
    other = {"id": "alt", "name": "Alt", "ownerId": "player", "hp": 12, "edition": "2014"}
    ws = {"characters": [hero, other], "channels": [{"id": "copy", "characterScope": "copy"}]}
    ctx = {"serverId": "server", "channelId": "playtest", "userId": "player", "characterId": "hero"}
    router = Router()

    def apply(result, settings=None, ok=True):
        assert result["ok"] == ok, result["messages"]
        assert result.get("characterHealthUpdates", []) == ([{"id": "hero", "settingChanges": settings}] if settings else []), (
            result.get("characterHealthUpdates", []), settings)
        if settings:
            hero["native"]["options_v2"].update(settings)
            if "color" in settings:
                hero["color"] = f"#{settings['color']:06x}" if settings["color"] is not None else None
        return result

    async def run(cmd, settings=None, where=None, ok=True):
        return apply(await router.execute({"text": cmd, "workspace": deepcopy(ws), "context": {**ctx, **(where or {})}}), settings, ok)

    async def press(message, key, values=None, settings=None, where=None, ok=True):
        control = next(item for m in message["messages"] for item in m.get("components", [])
                       if item["id"].endswith(":" + key))
        return apply(await router.interact({"componentId": control["id"], "values": values or [],
                                            "workspace": deepcopy(ws), "context": {**ctx, **(where or {})}}), settings, ok)

    await run("!csettings reroll")
    await run("!csettings reroll 0")
    await run("!csettings reroll 1 color #8ac1fe", {"color": 0x8AC1FE, "reroll": 1})
    await run("!csettings reroll 1")
    await run("!csettings reroll 4", where={"channelId": "copy"})
    home = await run("!csettings")
    cosmetics = await press(home, "cosmetic_settings")
    cosmetics = await press(cosmetics, "autoconvert_select", values=["2"], settings={"autoconvert_coins": 2})
    await press(cosmetics, "autoconvert_select", values=["9"], ok=False)
    await press(cosmetics, "reset_color", where={"userId": "stranger"}, ok=False)
    result = await press(cosmetics, "reset_color", settings={"color": None}, where={"characterId": "alt"})
    assert result["runtime"]["characters"]["hero"]["options_v2"]["color"] is None
    router = Router()
    router.runtime.load(result["runtime"])
    result = await run("!csettings reroll")
    assert result["runtime"]["characters"]["hero"]["options_v2"]["reroll"] == 1
    assert result["runtime"]["characters"]["hero"]["options_v2"]["compact_coins"]
    assert result["runtime"]["characters"]["hero"]["options_v2"]["autoconvert_coins"] == 2
    copy = {"channelId": "copy"}
    home = await run("!csettings", where=copy)
    gameplay = await press(home, "gameplay_settings", where=copy)
    copied = await press(gameplay, "toggle_srslots", where=copy)
    assert copied["runtime"]["characters"]['["copy","hero"]']["options_v2"]["srslots"]
    assert not hero["native"]["options_v2"].get("srslots")
    assert other == {"id": "alt", "name": "Alt", "ownerId": "player", "hp": 12, "edition": "2014"}


if __name__ == "__main__":
    asyncio.run(main())
