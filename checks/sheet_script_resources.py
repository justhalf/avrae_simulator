"""Script edits must agree with live state, the acting sheet and later commands."""
from copy import deepcopy

from router import Router


async def main():
    body = """<drac2>
c = character()
c.set_hp(1)
c.set_temp_hp(3)
c.death_saves.fail()
c.spellbook.use_slot(1)
c.set_cvar("demo", "saved")
c.coinpurse.modify_coins(gp=5)
c.mod_cc("Pool", -1)
c.create_cc("New", 0, 2)
return "-b 1"
</drac2>"""
    failed = body.replace('return "-b 1"', 'return 1 / 0')
    scripts = [
        {"id": name, "name": name, "kind": kind, "ownerId": "one", "code": code}
        for name, kind, code in [("apply", "alias", "echo " + body), ("failalias", "alias", "echo " + failed),
                                 ("bonus", "snippet", body), ("failbonus", "snippet", failed)]
    ]
    hero = {"name": "Hero", "id": "a", "ownerId": "one", "hp": 4, "maxHp": 10, "automationIds": ["spark"],
            "counters": [{"name": "Pool", "max": "3", "value": 3}], "spellSlots": {"1": {"current": 3, "max": 3}},
            "pactSlots": {"level": 1, "current": 2, "max": 2}}
    action = {"name": "Spark", "automation": [{"type": "counter", "counter": "Battery", "amount": "1"}]}
    ws = {"characters": [hero, {"name": "Other", "id": "b", "ownerId": "one"}], "scripts": scripts,
          "automations": [{"id": "spark", "data": action}], "channels": [{"id": "copy", "characterScope": "copy"}]}
    ctx = {"serverId": "s", "channelId": "battle", "userId": "one", "characterId": "a"}

    async def run(text, ok=True, **overrides):
        response = await router.execute({"text": text, "workspace": ws, "context": {**ctx, **overrides}})
        assert response["ok"] is ok, (text, response["messages"])
        return response

    def verify(result):
        update, = result["characterHealthUpdates"]
        assert update["id"] == "a" and update["hp"] == 1 and update["tempHp"] == 3
        assert update["deathSaves"] == {"successes": 0, "fails": 1}
        assert update["counterValues"] == {"Pool": 2} and update["counterDefinitions"][0]["name"] == "New"
        assert update["spellSlots"]["1"]["current"] == 2 and update["pactSlots"]["current"] == 1
        assert update["coinpurse"]["gp"] == 5 and update["cvarChanges"] == {"demo": "saved"}

    for good, bad in [("!apply", "!failalias"), ("!c str bonus", "!c str failbonus")]:
        router = Router()
        baseline = deepcopy((await run("!g hp"))["runtime"]["characters"]["a"])
        failure = await run(bad, ok=False)
        assert "characterHealthUpdates" not in failure and failure["runtime"]["characters"]["a"] == baseline
        assert "characterHealthUpdates" not in await run(good, channelId="copy")
        verify(await run(good))

    # Initiative can act as another owned sheet while the active selection stays unchanged.
    router = Router()
    await run("!i begin")
    await run("!i join -p 10")
    verify(await run("!i oa Hero Spark bonus -i", characterId="b"))

    # Newly authored counters are eligible before the multiline reply reaches Characters.
    router = Router()
    result = await run("!multiline\n!cc create Battery -min 0 -max 3\n!a Spark")
    update, = result["characterHealthUpdates"]
    assert update["counterDefinitions"][0]["profile"]["value"] == 3 and update["counterValues"] == {"Battery": 2}
