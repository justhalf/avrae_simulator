"""Draconic counter definition edits follow the real active sheet only."""
from router import Router
from cogs5e.models.sheet.player import CustomCounter


async def main():
    code = """echo <drac2>
c = character()
c.create_cc_nx('Starlight QA', 0, 4, 'long', 'bubble', initial_value=3, desc='Setup')
c.mod_cc('Starlight QA', -1)
if c.cc_exists('Runtime Only'):
    c.mod_cc('Runtime Only', -1)
c.edit_cc('Pool', maxVal=2, title='Revised pool')
c.delete_cc('Discard')
return 'Done'
</drac2>"""
    failed = """echo <drac2>
c = character()
c.delete_cc('Pool')
c.create_cc('Abandoned', 0, 3)
return int('Alias rejected')
</drac2>"""
    collision = """echo <drac2>
character().create_cc('pool', 0, 7)
return 'Collision'
</drac2>"""
    hero = {"id":"a","ownerId":"one","name":"Aster","counters":[
        {"name":"Pool","min":"0","max":"3","value":3},
        {"name":"Discard","min":"0","max":"1","value":1},
        {"name":"Keep","min":"0","max":"8","value":4},
    ]}
    other = {"id":"b","ownerId":"two","name":"Beryl","counters":[{"name":"Discard","value":2}]}
    ws = {"characters":[hero,other],"channels":[{"id":"copy","characterScope":"copy"}],"scripts":[
        {"id":str(index),"kind":"alias","name":name,"ownerId":"one","code":raw}
        for index, (name,raw) in enumerate([("cdefs",code),("cfailed",failed),("cconflict",collision)])
    ]}
    ctx = {"channelId":"main","serverId":"s","userId":"one","characterId":"a"}
    router = Router()

    async def run(text, ok=True, **overrides):
        result = await router.execute({"text":text,"context":{**ctx,**overrides},"workspace":ws})
        assert result["ok"] is ok,(text[:40], result["messages"])
        return result

    assert "characterHealthUpdates" not in await run("!test "+code)
    assert "characterHealthUpdates" not in await run("!cdefs",channelId="copy")
    failure = await run("!cfailed",ok=False)
    assert "characterHealthUpdates" not in failure
    rows = failure["runtime"]["characters"]["a"]["consumables"]
    assert {r["name"]:r["value"] for r in rows} == {"Pool":3,"Discard":1,"Keep":4}
    char = await router.context({"context":ctx,"workspace":ws}).get_character()
    char.consumables.append(CustomCounter.new(char, "Runtime Only", minv="0", maxv="4", initial_value="3"))
    result = await run("!cdefs")
    update, = result["characterHealthUpdates"]
    assert update["id"] == "a" and "encounterOwnerId" not in update
    changes = {delta["name"]:delta for delta in update["counterDefinitions"]}
    assert set(changes) == {"Starlight QA","Discard","Pool"}
    assert changes["Starlight QA"]["profile"]["value"] == 2
    assert changes["Starlight QA"]["profile"]["reset"] == "long"
    assert changes["Starlight QA"]["profile"]["desc"] == "Setup"
    assert changes["Pool"]["profile"]["value"] == 2 and changes["Pool"]["preserveMetadata"]
    assert changes["Discard"]["profile"] is None
    assert set(update.get("counterValues", {})) <= {"Keep"}
    assert other["counters"] == [{"name":"Discard","value":2}]

    # An alias cannot choose between definitions whose names only differ by case.
    router = Router()
    assert "characterHealthUpdates" not in await run("!cconflict")
