"""Verify catalog monster spellcasting through the packaged local engine."""
from router import Router
from srd import catalog


async def main():
    router = Router()
    ctx = {"userId": "dm", "serverId": "s", "channelId": "c", "characterId": None}
    player = {**ctx, "userId": "p", "characterId": "hero"}
    healing = {
        "name": "Lantern Remedy", "level": 0, "school": "V", "casttime": "1 action",
        "range": "30 feet", "components": {"verbal": True}, "duration": "Instantaneous",
        "description": "Heals a target.", "automation": [
            {"type": "target", "target": "each", "effects": [{"type": "damage", "damage": "-4 [heal]", "fixedValue": True}]},
        ],
    }
    ws = {
        "users": [{"id": "dm", "name": "DM"}, {"id": "p", "name": "Player"}],
        "characters": [{"id": "hero", "ownerId": "p", "name": "Hero", "hp": 7, "maxHp": 20, "ac": 12}],
        "spells": [*catalog("srd51-spells.json"), {"id": "lantern", "name": "Lantern Remedy", "data": healing}],
        "scripts": [{"name": "potent", "kind": "snippet", "scope": "personal", "ownerId": "dm", "code": "-mod 4"}],
    }

    async def run(command, faces=(), *, user=ctx, ok=True):
        result = await router.execute({"text": command, "context": user, "workspace": ws, "faces": list(faces)})
        assert result["ok"] is ok, (command, result["messages"])
        assert result.get("rolls", []) == list(faces), (command, result.get("rolls"), result["messages"])
        return result

    def embed(result):
        return result["messages"][-1]["embed"]

    for _ in range(2):
        cast = await run('!mcast Priest "Cure Wounds" -t Dummy potent', [3])
        card = embed(cast)
        assert "Priest casts Cure Wounds" in card["title"], card
        fields = {row["name"]: row["value"] for row in card["fields"]}
        assert "not tracked" in fields["Spell Slots"] and "`-7`" in fields["Dummy"], fields
        assert not cast.get("characterHealthUpdates") and not cast["state"]["active"]
    cast = await run('!monster_cast "Night Hag" "Magic Missile" -t Dummy', [2])
    assert "At Will" in str(embed(cast)), cast
    denied = await run('!moncast Goblin "Cure Wounds"', ok=False)
    assert "creature's spellbook" in str(denied["messages"]) and "-i" in str(denied["messages"]), denied
    invalid = await run('!moncast Priest "Cure Wounds" -l 0', ok=False)
    assert "level" in str(invalid["messages"]).lower(), invalid
    await run('!moncast "Night Hag"', ok=False)

    await run("!i begin")
    await run("!i join -p 10", user=player)
    denied = await run('!mcast Goblin "Lantern Remedy" -i -t Hero', user=player, ok=False)
    assert "combat DM" in str(denied["messages"]) and not denied.get("characterHealthUpdates"), denied
    assert next(c for c in denied["state"]["combatants"] if c["name"] == "Hero")["hp"] == 7
    landed = await run('!moncast Goblin "Lantern Remedy" -i -t Hero')
    assert landed["characterHealthUpdates"] == [{"id": "hero", "hp": 11, "encounterOwnerId": "p"}], landed
