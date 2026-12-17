"""Roll native skill checks and saves for local SRD stat blocks."""
from router import Router


async def main():
    router = Router()
    ctx = {"userId": "p", "serverId": "s", "channelId": "c", "characterId": None}
    ws = {"scripts": [{"name": "plus", "kind": "snippet", "scope": "personal",
                       "ownerId": "p", "code": "-b 2"}]}

    async def run(command, faces, ok=True):
        result = await router.execute({"text": command, "context": ctx, "workspace": ws, "faces": faces})
        assert result["ok"] == ok, (command, result["messages"])
        assert not result.get("characterHealthUpdates") and not result["state"]["active"], result
        assert result.get("rolls", []) == faces, (command, result.get("rolls"))
        return result["messages"][-1]

    check = (await run("!mc Goblin Stealth adv plus", [4, 12]))["embed"]
    assert "Goblin" in check["title"] and "Stealth" in check["title"], check
    assert "20" in check["description"], check
    save = (await run('!monster_save "Goblin" dex -dc 14', [12]))["embed"]
    assert "Dexterity" in save["title"] and "Success" in str(save), save
    hidden = (await run('!moncheck "Brown Bear" Athletics -h', [11]))["embed"]
    assert "Brown Bear" not in str(hidden) and "Athletics" in hidden["title"], hidden
    invalid = await run("!moncheck Goblin", [], False)
    assert "monster name" in invalid["content"]
