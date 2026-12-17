"""Verify local stat-block actions, target rules, and sheet isolation."""
from router import Router


async def main():
    router = Router()
    context = {"userId": "dm", "serverId": "s", "channelId": "c", "characterId": None}
    ws = {
        "users": [{"id": "dm", "name": "DM"}, {"id": "p", "name": "Player"}],
        "characters": [{"id": "hero", "ownerId": "p", "name": "Hero", "hp": 24, "maxHp": 24, "ac": 12}],
        "scripts": [{"name": "plus", "kind": "snippet", "scope": "personal",
                     "ownerId": "dm", "code": "-b 2"}],
    }

    async def run(command, faces=(), user=None, ok=True):
        result = await router.execute({"text": command, "context": user or context, "workspace": ws, "faces": faces})
        assert result["ok"] == ok, (command, result["messages"])
        assert result.get("rolls", []) == list(faces), (command, result.get("rolls"), result["messages"])
        return result

    for command in ('!ma list Goblin', '!monattack Goblin list', '!monster_attack Goblin'):
        result = await run(command)
        out = str(result["messages"])
        assert "Scimitar" in out and "Shortbow" in out and "Unarmed Strike" not in out, out
        assert not result.get("characterHealthUpdates") and not result["state"]["active"]
    rolled = await run('!ma Goblin Scimitar plus -t "Practice Target|hit"', [4])
    out = str(rolled["messages"])
    assert "Goblin" in out and "Practice Target" in out and "slashing" in out, out
    hidden = await run('!monattack "Brown Bear" Bite -h -t Demo hit', [6])
    assert "Brown Bear" not in str(hidden["messages"]) and "unknown creature" in str(hidden["messages"]), hidden
    assert not hidden.get("characterHealthUpdates")
    await run("!ma list", ok=False)
    picker = await run("!ma Goblin nonexistent")
    assert picker["messages"][-1]["embed"]["title"] == "Select action"
    assert not picker.get("characterHealthUpdates")
    await run("c", ok=False)

    await run("!i begin")
    player = {**context, "userId": "p", "characterId": "hero"}
    await run("!i join -p 10", user=player)
    denied = await run("!ma Goblin Scimitar -t Hero hit", user=player, ok=False)
    assert "combat DM" in str(denied["messages"]) and not denied.get("characterHealthUpdates"), denied
    assert next(c for c in denied["state"]["combatants"] if c["name"] == "Hero")["hp"] == 24
    landed = await run('!ma Goblin Scimitar -t "Hero|hit"', [4])
    assert next(c for c in landed["state"]["combatants"] if c["name"] == "Hero")["hp"] == 18, landed
    assert landed["characterHealthUpdates"] == [{"id": "hero", "hp": 18, "encounterOwnerId": "p"}], landed
