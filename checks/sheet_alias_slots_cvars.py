"""Draconic slots and variables save to the active authored sheet only."""
from router import Router


async def main():
    script = """echo <drac2>
c = character()
c.spellbook.set_slots(1, 2, False)
c.spellbook.use_slot(1)
c.set_cvar('new_name', 'é value')
c.delete_cvar('old_name')
return 'Done'
</drac2>"""
    hero = {"id": "a", "ownerId": "one", "name": "Aster", "cvars": {"old_name": "old", "untouched": "keep"},
            "spellSlots": {"1": {"current": 3, "max": 3}, "2": {"current": 2, "max": 2}},
            "pactSlots": {"level": 1, "current": 2, "max": 2}}
    other = {"id": "b", "ownerId": "two", "name": "Beryl", "cvars": {"old_name": "other"}}
    ws = {"characters": [hero, other], "channels": [{"id": "copy", "characterScope": "copy"}], "scripts": [
        {"id": "alias", "kind": "alias", "name": "changes", "ownerId": "one", "code": script},
    ]}
    ctx = {"channelId": "main", "serverId": "s", "userId": "one", "characterId": "a"}
    router = Router()

    async def run(text, **overrides):
        r = await router.execute({"text": text, "context": {**ctx, **overrides}, "workspace": ws})
        assert r["ok"], (text[:40], r["messages"])
        return r

    assert "characterHealthUpdates" not in await run("!test " + script)
    assert "characterHealthUpdates" not in await run("!changes", channelId="copy")
    r = await run("!changes")
    assert r.get("characterHealthUpdates") == [{
        "id": "a", "spellSlots": {"1": {"current": 1, "max": 3}}, "pactSlots": {"level": 1, "current": 1, "max": 2},
        "cvarChanges": {"old_name": None, "new_name": "é value"},
    }], r
    assert other["cvars"] == {"old_name": "other"}
