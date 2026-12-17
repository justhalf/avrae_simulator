"""Delete only a confirmed owned sheet, without replay or stale selections."""
from copy import deepcopy

from router import Router


async def main():
    router = Router()
    ctx = {"serverId": "one", "channelId": "playtest", "userId": "mark", "characterId": "a"}
    workspace = {"characters": [
        {"id": "a", "name": "Aster", "ownerId": "mark", "hp": 10, "maxHp": 12},
        {"id": "b", "name": "Aster Watch", "ownerId": "mark"},
        {"id": "c", "name": "Aster", "ownerId": "alice"},
    ], "users": [{"id": "mark"}, {"id": "alice"}]}
    before = deepcopy(workspace)

    async def execute(text, where=ctx, ws=workspace):
        return await router.execute({"text": text, "context": where, "workspace": ws})

    def button(r, label):
        return next(c["id"] for m in r["messages"] for c in m.get("components", []) if c["label"].endswith(". " + label))

    assert not (await execute("!char delete"))["ok"]
    assert not (await execute("!char delete Aster", {**ctx, "characterScope": "copy"}))["ok"]
    assert not (await execute("!char delete Aster Watch", {**ctx, "userId": "alice"}))["ok"]

    pending = await execute("!character delete Aster")
    yes = button(pending, "Yes")
    assert "characterDeletes" not in pending
    for where in ({**ctx, "channelId": "sibling"}, {**ctx, "userId": "alice"}):
        denied = await router.interact({"componentId": yes, "context": where, "workspace": workspace})
        assert not denied["ok"] and "characterDeletes" not in denied
    cancelled = await execute("no")
    assert "cancelling" in str(cancelled["messages"]) and "characterDeletes" not in cancelled

    pending = await execute("!char delete Aster")
    changed = deepcopy(workspace)
    changed["characters"][0]["ownerId"] = "alice"
    refused = await router.interact({"componentId": button(pending, "Yes"), "context": ctx, "workspace": changed})
    assert not refused["ok"] and "characterDeletes" not in refused

    duplicate = deepcopy(workspace)
    duplicate["characters"].append(duplicate["characters"][0].copy())
    refused_duplicate = await execute("!char delete Aster", ws=duplicate)
    assert not refused_duplicate["ok"] and "duplicated" in str(refused_duplicate["messages"])

    assert (await execute("!i begin"))["ok"]
    assert (await execute("!i join -p 12"))["ok"]
    await execute("!char delete Aster")
    accepted = await execute("yes")
    assert accepted["characterDeletes"] == [{"id": "a", "ownerId": "mark", "name": "Aster"}]
    combatant, = accepted["state"]["combatants"]
    assert combatant["characterId"] == "a" and combatant["hp"] == 10
    assert all("characterDeletes" not in result for result in [await execute("yes"), await execute("!help")])
    assert workspace == before

    # A subsequent page load has the new authored roster but can still restore encounter history.
    router = Router()
    router.runtime.load(accepted["runtime"])
    persisted = {**workspace, "characters": workspace["characters"][1:]}
    loaded = await execute("!i list", {**ctx, "characterId": None}, persisted)
    assert loaded["ok"] and loaded["state"]["combatants"][0]["characterId"] == "a"
