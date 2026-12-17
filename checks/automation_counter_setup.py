"""Verify native automation counter setup and resources after restoring a playtest."""

import asyncio
from copy import deepcopy
import json

from bridge import dispatch, router
from cogs5e.models.errors import InvalidArgument


async def main():
    context = {"serverId": "server", "channelId": "playtest", "userId": "player", "characterId": "hero"}
    hero = {
        "id": "hero", "name": "Hero", "proficiency": 3, "hp": 18, "maxHp": 20,
        "spellSlots": {"1": {"current": 2, "max": 2}},
        "counters": [
            {"name": "Ward", "value": 5, "min": 0, "max": 5},
            {"name": "Old Resource", "value": 3, "min": "0", "max": "3"},
        ],
    }
    workspace = {"characters": [hero]}

    async def call(op, **payload):
        return json.loads(await dispatch(op, json.dumps(payload)))

    async def execute(text, scope=None):
        result = await call("execute", text=text, workspace=workspace, faces=[],
                            context={**context, "characterScope": scope})
        assert result["ok"], (text, result["messages"])
        return result["runtime"]

    async def spend(scope=None):
        await execute('!cc create "Shared Charge" -min 0 -max 8 -value 6 -reset short '
                      '-title "Live title" -desc "Live description"', scope)
        await execute('!cc create "Live Only" -min 0 -max 3 -value 2', scope)
        await execute('!cc remove "Old Resource"', scope)
        await execute("!cc Ward -2", scope)
        await execute("!g hp set 8", scope)
        await execute("!g thp 4", scope)
        return await execute("!g ss 1 -1", scope)

    quoted = 'Rogue "Dice" Pool'
    setups = [
        {"name": quoted, "args": r'-min 0 -max "proficiencyBonus + 1" -reset long -resetto 2 -type bubble '
                                  r'-title "[name] dice" -desc "Gain \"two\" charges."'},
        {"name": quoted.upper(), "args": "invalid duplicate"},
        {"name": "Heals", "args": '-min 0 -max 7 -reset short -resetby "1d4 + {proficiencyBonus}"'},
        {"name": "shared charge", "args": '-min 0 -max 2 -reset long -type bubble -title "Seed title"'},
    ]
    await spend()
    runtime = await spend("replay")
    setup = await call("prepareAutomationCounters", character=hero, setups=setups)
    assert router.runtime.export() == runtime
    assert setup["created"] == [quoted, "Heals", "shared charge"], setup
    assert setup["counters"][:2] == hero["counters"], setup
    assert setup["counters"][2] == {
        "name": quoted, "value": 2, "min": "0", "max": "proficiencyBonus + 1", "reset": "long", "resetTo": "2",
        "resetBy": None, "displayType": "bubble", "title": "[name] dice", "desc": 'Gain "two" charges.',
    }, setup
    assert setup["counters"][3]["resetBy"] == "1d4 + {proficiencyBonus}", setup
    assert (await call("prepareAutomationCounters", character={"name": "Unsaved"}, setups=setups))["created"] == setup["created"]
    try:
        await call("prepareAutomationCounters", character=hero, setups=[{"name": "Broken", "args": '-title "unterminated'}])
    except InvalidArgument as error:
        assert "Could not create counter 'Broken'" in str(error)
    else:
        raise AssertionError("An unfinished quote should raise a counter setup error.")
    assert router.runtime.export() == runtime

    await call("loadRuntime", runtime=runtime)
    hero["counters"] = setup["counters"]
    for scope, key in ((None, "hero"), ("replay", '["replay","hero"]')):
        merged = (await execute("!cc list", scope))["characters"][key]
        assert (merged["hp"], merged["temp_hp"], merged["spellbook"]["slots"]["1"]) == (8, 4, 1), merged
        rows = {row["name"]: row for row in merged["consumables"]}
        assert rows["Ward"]["value"] == 3 and "Old Resource" not in rows and rows["Live Only"]["value"] == 2, rows
        assert rows[quoted]["desc"] == 'Gain "two" charges.', rows
        original = next(row for row in runtime["characters"][key]["consumables"] if row["name"] == "Shared Charge")
        assert rows["Shared Charge"] == original and "shared charge" not in rows, rows

    fresh = (await execute("!cc list", "fresh"))["characters"]['["fresh","hero"]']
    rows = {row["name"]: row for row in fresh["consumables"]}
    assert (rows["shared charge"]["value"], rows["shared charge"]["title"]) == (2, "Seed title"), rows
    assert "Live Only" not in rows and rows["Ward"]["value"] == 5 and "Old Resource" in rows, rows

    hero["automationIds"] = ["test"]
    workspace["automations"] = [{"id": "test", "data": {"name": "Spend", "_v": 2, "automation": [
        {"type": "counter", "counter": "SHARED CHARGE", "amount": "1", "errorBehaviour": "raise"},
    ]}}]
    current = (await execute("!a Spend"))["characters"]["hero"]
    shared = next(row for row in current["consumables"] if row["name"] == "Shared Charge")
    assert shared["title"] == "Live title" and shared["value"] == 5, shared

    hero["counters"] = deepcopy(hero["counters"])
    hero["counters"][0].update(max="2", title="Improved Ward", value=5)
    edited = (await execute("!cc list"))["characters"]["hero"]
    ward = next(row for row in edited["consumables"] if row["name"] == "Ward")
    assert (ward["value"], ward["title"]) == (2, "Improved Ward"), ward
    print("Native quoted automation counter setup, global and scoped reload, and counter spending passed.")


if __name__ == "__main__":
    asyncio.run(main())
