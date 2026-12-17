"""Check spell and private monster lookup behavior."""

import asyncio
from unittest.mock import patch

from router import Router
from srd import catalog


async def main():
    router = Router()
    spell_image = "https://arcana.example.test/flare.jpg"
    monster_image = "https://bestiary.example.test/goblin.webp"
    workspace = {
        "users": [{"id": "1001", "name": "Adventurer"}, {"id": "1002", "name": "Keeper", "roles": ["DM"]}],
        "spells": [{"id": "flare", "data": {
            "name": "Arcane Flare", "level": 1, "school": "V", "casttime": "1 action", "range": "Self",
            "components": {"verbal": True}, "duration": "Instantaneous", "description": "A bright flare.",
            "image": spell_image,
        }}],
    }

    async def execute(text, user="1001"):
        context = {"serverId": "2001", "channelId": "3001", "userId": user}
        result = await router.execute({"text": text, "context": context, "workspace": workspace})
        assert result["ok"], (text, result["messages"])
        return result["messages"]

    flare, = await execute('!spell "Arcane Flare"')
    assert flare["embed"]["thumbnail"]["url"] == spell_image, flare

    full, = await execute("!monster Goblin")
    assert full["embed"]["title"] == "Goblin" and "**AC** 15" in full["embed"]["description"]
    assert "thumbnail" not in full["embed"], full
    goblin = next(entry for entry in catalog("srd51-monsters.json") if entry["name"] == "Goblin")
    with patch("srd.catalog", return_value=[{**goblin, "image_url": monster_image}]):
        pictured, = await execute("!monster Goblin")
        assert pictured["embed"]["thumbnail"]["url"] == monster_image, pictured
        hidden_pictured, = await execute("!monster Goblin -h")
        assert hidden_pictured["embed"].get("title") is None, hidden_pictured
        assert hidden_pictured["embed"]["thumbnail"]["url"] == monster_image, hidden_pictured
    hidden, = await execute("!monster Goblin -h")
    assert hidden["embed"].get("title") is None and "**AC** High" in hidden["embed"]["description"]
    assert "**HP** Very Low" in hidden["embed"]["description"]
    private_suggestions, = await execute("!monster -h dragon")
    assert private_suggestions["destination"] == "dm" and "Adult Red Dragon" in private_suggestions["embed"]["description"]
    selection = await router.interact({"workspace": workspace, "componentId": private_suggestions["components"][0]["id"],
                                       "context": {"channelId": "dm:1001", "userId": "1001"},
                                       "selectionOrigin": {**private_suggestions["selectionOrigin"], "userId": "1001"}})
    assert selection["ok"] and selection["messages"][-1]["embed"].get("title") is None, selection

    router.runtime.server_settings["2001"] = {"lookup_dm_required": True, "lookup_pm_dm": True}
    player_view, = await execute("!monster Goblin")
    assert player_view.get("destination") is None and "**AC** High" in player_view["embed"]["description"]
    keeper_view, = await execute("!monster Goblin", user="1002")
    assert keeper_view["destination"] == "dm" and "**AC** 15" in keeper_view["embed"]["description"]
    await execute("!init begin")
    combat_dm, = await execute("!monster Goblin")
    assert combat_dm["destination"] == "dm" and "**AC** 15" in combat_dm["embed"]["description"]

    router.runtime.server_settings["2001"]["lookup_pm_result"] = True
    spell_dm, = await execute('!spell "Arcane Flare"')
    assert spell_dm["destination"] == "dm" and spell_dm["embed"]["title"] == "Arcane Flare"
    print("Spell and monster media, hidden stats, DM roles, and private lookup delivery passed.")


if __name__ == "__main__":
    asyncio.run(main())
