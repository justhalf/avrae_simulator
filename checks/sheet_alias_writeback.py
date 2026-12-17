"""An alias updates only its active authored character, not test or replay sheets."""
from router import Router


async def main():
    main = {"id": "a", "ownerId": "one", "name": "Aster", "hp": 5, "maxHp": 10,
            "counters": [{"name": "Pool", "max": "3", "value": 3}]}
    other = {"id": "b", "ownerId": "two", "name": "Beryl", "hp": 7, "maxHp": 10}
    script = "echo <drac2>\nc = character()\nc.modify_hp(2)\nc.set_temp_hp(3)\nc.mod_cc('Pool', -1)\nreturn 'Done'\n</drac2>"
    ws = {"characters": [main, other], "channels": [{"id": "copy", "characterScope": "copy"}], "scripts": [
        {"id": "alias1", "kind": "alias", "name": "local", "ownerId": "one", "code": script},
        {"id": "alias2", "kind": "alias", "name": "serverlocal", "scope": "server", "serverId": "s", "code": script},
        {"id": "bad", "kind": "alias", "name": "bad", "ownerId": "one",
         "code": "echo <drac2>\ncharacter().set_hp(1)\nreturn 1 / 0\n</drac2>"},
    ]}
    ctx = {"channelId": "main", "serverId": "s", "userId": "one", "characterId": "a"}

    async def run(text, ok=True, **extra):
        result = await Router().execute({"text": text, "context": {**ctx, **extra}, "workspace": ws})
        assert result["ok"] is ok, (text[:80], result["messages"])
        return result

    for name in ("local", "serverlocal"):
        result = await run(f"!{name}")
        assert result.get("characterHealthUpdates") == [
            {"id": "a", "hp": 7, "tempHp": 3, "counterValues": {"Pool": 2}}], result["messages"]
        assert not (await run(f"!{name}", channelId="copy")).get("characterHealthUpdates")
    router = Router()
    async def execute(text):
        return await router.execute({"text": text, "context": ctx, "workspace": ws})
    assert not (await execute("!test " + script)).get("characterHealthUpdates")
    assert (await execute("!local"))["characterHealthUpdates"] == [
        {"id": "a", "hp": 7, "tempHp": 3, "counterValues": {"Pool": 2}}]

    assert not (await run("!bad", ok=False)).get("characterHealthUpdates")
    assert not (await run("!serverlocal", ok=False, characterId="b")).get("characterHealthUpdates")
