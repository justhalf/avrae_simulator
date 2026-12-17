"""An explicit Use Counter spell-slot node persists on authorized local sheets."""
from copy import deepcopy

from router import Router
from cogs5e.initiative.effects import ButtonInteraction
from cogs5e.models.automation import Automation


async def main():
    hero = {
        "id": "hero", "ownerId": "player", "name": "Hero", "hp": 13, "maxHp": 20,
        "spellSlots": {"1": {"current": 4, "max": 4}, "2": {"current": 2, "max": 2}},
        "pactSlots": {"level": 1, "current": 2, "max": 2},
        "automationIds": ["fuel"],
    }
    peer = {"id": "peer", "ownerId": "peer", "name": "Peer", "hp": 10, "maxHp": 10}
    nodes = [{"type": "counter", "counter": {"slot": "1"}, "amount": "1", "errorBehaviour": "raise"}]
    action = {"id": "fuel", "data": {"name": "Slot Fuel", "automation": nodes}}
    ws = {"characters": [hero, peer], "automations": [action],
          "channels": [{"id": "copy", "characterScope": "copy"}]}
    owner = {"channelId": "battle", "serverId": "server", "characterId": "hero", "userId": "player"}
    dm = {**owner, "characterId": "peer", "userId": "peer"}
    router = Router()

    async def call(text, ctx=owner, *, ok=True):
        result = await router.execute({"text": text, "context": ctx, "workspace": ws, "faces": []})
        assert result["ok"] is ok, (text, result["messages"])
        return result

    def apply(result, slots=None, pact=None, *, cross_owner=False):
        updates = result.get("characterHealthUpdates", [])
        if slots is None:
            assert not updates, updates
            return
        expected = {"id": "hero", "spellSlots": {"1": {"current": slots, "max": 4}}}
        if pact is not None:
            expected["pactSlots"] = {"level": 1, "current": pact, "max": 2}
        if cross_owner:
            expected["encounterOwnerId"] = "player"
        assert updates == [expected], (updates, result["messages"])
        hero["spellSlots"].update(expected["spellSlots"])
        if pact is not None:
            hero["pactSlots"] = expected["pactSlots"]

    apply(await call("!a Slot Fuel -i"))
    apply(await call("!a Slot Fuel"), 3, 1)
    apply(await call("!a Slot Fuel -nopact"), 2)
    # Simulate saving and reopening the authored sheet without a runtime overlay.
    router = Router()
    shown = await call("!g ss 1")
    saved = shown["runtime"]["characters"]["hero"]["spellbook"]
    assert saved["slots"]["1"] == 2 and saved["num_pact_slots"] == 1 and saved["slots"]["2"] == 2

    await call("!i begin", dm)
    await call("!i join -p 12")
    await call("!i next", dm)
    apply(await call("!i attack Slot Fuel"), 1, 0)
    apply(await call('!i oa Hero "Slot Fuel"', dm), 0, cross_owner=True)
    apply(await call("!a Slot Fuel", ok=False))

    apply(await call("!g ss 1 4"), 4, 2)
    await call("!i effect Hero Fuel")
    live = router.context({"context": owner, "workspace": ws}).combat
    actor = live.get_combatant("Hero", strict=True)
    actor.get_effect("Fuel", strict=True).buttons.append(
        ButtonInteraction(id="qa-slot", automation=Automation.from_data(deepcopy(nodes)), label="Spend Slot"))
    card = await call("!i status Hero")
    component = next(c["id"] for m in card["messages"] for c in m.get("components", []) if c["label"] == "Spend Slot")
    async def button(ctx):
        return await router.interact({"context": ctx, "workspace": ws, "componentId": component, "faces": []})
    denied = await button({**dm, "userId": "guest"})
    assert not denied["ok"]
    apply(denied)
    apply(await button(dm), 3, 1, cross_owner=True)
    copy = {**owner, "channelId": "copy"}
    apply(await call("!a Slot Fuel", copy))
    assert hero["spellSlots"]["1"]["current"] == 3 and hero["pactSlots"]["current"] == 1
