"""Successful automation adopts changed legacy counters on the actual affected sheets."""
from copy import deepcopy

from router import Router

from cogs5e.initiative.effects import ButtonInteraction
from cogs5e.models.automation import Automation
from counter_setup import counter_from_flags


async def main():
    hero = {"id": "hero", "name": "Hero", "ownerId": "p1", "hp": 12, "maxHp": 20,
            "automationIds": ["fuel"], "spellIds": ["spark"]}
    ally = {"id": "ally", "name": "Ally", "ownerId": "p2", "hp": 0, "maxHp": 10}
    idle = {"id": "idle", "name": "Idle", "ownerId": "p2", "hp": 8, "maxHp": 10}
    spend = {"type": "counter", "counter": "Legacy Fuel", "amount": "1", "errorBehaviour": "raise"}
    heal = {"type": "target", "target": "each",
            "effects": [{"type": "damage", "damage": "-4 [heal]", "fixedValue": True}]}
    motion = {"name": "Legacy Motion", "automation": [spend]}
    spell = {"name": "Legacy Spark", "level": 0, "school": "V", "casttime": "1 action",
             "range": "30 feet", "components": {"verbal": True}, "duration": "Instantaneous",
             "description": "Heal a target.", "automation": [spend, heal]}
    entries = {sheet["id"]: sheet for sheet in (hero, ally, idle)}
    ws = {"characters": [hero, ally, idle], "channels": [{"id": "copy", "characterScope": "copy"}],
          "automations": [{"id": "fuel", "data": motion}], "spells": [
              {"id": "spark", "name": "Legacy Spark", "data": spell},
              {"id": "aid", "name": "Legacy Aid", "data": {**spell, "name": "Legacy Aid", "automation": [heal]}},
          ]}
    ctx = {"userId": "p1", "characterId": "hero", "serverId": "s", "channelId": "battle"}
    peer = {**ctx, "userId": "p2", "characterId": "ally"}
    guest = {**ctx, "userId": "p3", "characterId": None}
    router = Router()

    def context(local):
        return router.context({"context": local, "workspace": ws})

    async def cmd(text, local=ctx, *, ok=True):
        result = await router.execute({"text": text, "context": local, "workspace": ws, "faces": []})
        assert result["ok"] is ok, (text, result["messages"])
        return result

    def add(actor, name, value, reset="long"):
        counter = counter_from_flags(actor, name, [
            "-min", "0", "-max", "8", "-value", str(value), "-reset", "long", "-title", f"{name} title",
        ])
        # Old imports can carry the native HP reset kind, which !cc create does not accept.
        counter.reset_on = reset
        actor.consumables.append(counter)

    def updates(result):
        return {u["id"]: u for u in result.get("characterHealthUpdates", [])}

    def adopted(update, name, value):
        definitions = update["counterDefinitions"]
        assert len(definitions) == 1, update
        saved = definitions[0]["profile"]
        assert (saved["name"], saved["value"], saved["title"]) == (name, value, f"{name} title"), update
        return deepcopy(saved)

    char = await context(ctx).get_character()
    add(char, "Legacy Fuel", 8)
    add(char, "Untouched", 3)
    assert not updates(await cmd("!a Legacy Motion -i"))
    result = await cmd("!a Legacy Motion")
    assert set(updates(result)) == {"hero"}, result
    adopted(updates(result)["hero"], "Legacy Fuel", 7)
    # Native Use Counter selects the exact name. The owner chooses whether the
    # charged result replaces the colliding definitions in the saved sheet.
    overlap = {"name": "Collision", "automation": [{**spend, "counter": "Double"}]}
    ws["automations"].append({"id": "collision", "data": overlap})
    hero["automationIds"].append("collision")
    char = await context(ctx).get_character()
    add(char, "Double", 3)
    add(char, "DOUBLE", 4)
    pending = await cmd("!a Collision")
    assert pending["selection"]["status"] == "pending" and not updates(pending)
    assert not updates(await cmd("no"))
    char = await context(ctx).get_character()
    assert [(c.name, c.value) for c in char.consumables if c.name.casefold() == "double"] == [
        ("Double", 2), ("DOUBLE", 4)]
    # Persist a different operation below, then accept an explicit override.
    ally_char = await context(peer).get_character()
    add(ally_char, "Target Reset", 1, "hp")
    add(ally_char, "Untouched Target", 2)
    assert not updates(await cmd('!cast "Legacy Spark" -with invalid', ok=False))
    assert adopted(updates(await cmd('!cast "Legacy Spark"'))["hero"], "Legacy Fuel", 6)
    await cmd("!i begin")
    await cmd("!i join -p 15")
    await cmd("!i join -p 10", peer)
    await cmd("!i join -p 8", {**peer, "characterId": "idle"})
    await cmd('!i add 0 "NPC" -p 5 -hp 3 -max 10')
    await cmd("!i next")
    assert not updates(await cmd("!i attack Legacy Motion", guest, ok=False))
    adopted(updates(await cmd("!i attack Legacy Motion"))["hero"], "Legacy Fuel", 5)
    adopted(updates(await cmd('!i oa Hero "Legacy Motion"'))["hero"], "Legacy Fuel", 4)
    changed = updates(await cmd('!i cast "Legacy Spark" -t Ally'))
    adopted(changed["hero"], "Legacy Fuel", 3)
    assert changed["ally"]["encounterOwnerId"] == "p2" and changed["ally"]["hp"] == 4
    adopted(changed["ally"], "Target Reset", 8)
    adopted(updates(await cmd('!i rc Hero "Legacy Spark"'))["hero"], "Legacy Fuel", 2)
    await cmd("!i effect Hero Fuel")
    actor = context(ctx).combat.get_combatant("Hero", strict=True)
    actor.get_effect("Fuel", strict=True).buttons.append(
        ButtonInteraction(id="qa-counter", automation=Automation.from_data([deepcopy(spend)]), label="Spend Fuel"))
    card = await cmd("!i status Hero")
    component = next(c["id"] for m in card["messages"] for c in m.get("components", []) if c["label"] == "Spend Fuel")

    async def click(local):
        return await router.interact({"context": local, "workspace": ws, "componentId": component, "faces": []})

    denied = await click(guest)
    assert not denied["ok"] and not updates(denied)
    changed = updates(await click(ctx))
    saved_fuel = adopted(changed["hero"], "Legacy Fuel", 1)

    # Monster spell automation can change the same target, with no player caster.
    ally_char = context(ctx).combat.get_combatant("Ally", strict=True).character
    next(c for c in ally_char.consumables if c.name == "Target Reset").set(1)
    changed = updates(await cmd('!i rc NPC "Legacy Aid" -i -t Ally'))
    assert set(changed) == {"ally"} and changed["ally"]["encounterOwnerId"] == "p2", changed
    saved_target = adopted(changed["ally"], "Target Reset", 8)
    assert not updates(await cmd('!i rc NPC "Legacy Aid" -i -t Ally', guest, ok=False))

    for sheet_id, row in (("hero", saved_fuel), ("ally", saved_target)):
        entries[sheet_id]["counters"] = [row]
    fresh = Router()
    for local, name, value in ((ctx, "Legacy Fuel", 1), (peer, "Target Reset", 8)):
        reloaded = await fresh.context({"context": local, "workspace": ws}).get_character()
        assert {c.name: c.value for c in reloaded.consumables} == {name: value}
    copy = {**ctx, "channelId": "copy"}
    copy_sheet = await context(copy).get_character()
    copy_sheet.consumables.clear()
    add(copy_sheet, "Legacy Fuel", 5)
    assert not updates(await cmd("!a Legacy Motion", copy))
    assert next(c for c in copy_sheet.consumables if c.name == "Legacy Fuel").value == 4
    assert "counters" not in idle and idle["hp"] == 8
    assert (await cmd("!a Collision"))["selection"]["status"] == "pending"
    assert adopted(updates(await cmd("yes"))["hero"], "Double", 1)["name"] == "Double"

    add(copy_sheet, "Double", 5)
    add(copy_sheet, "DOUBLE", 6)
    assert (await cmd("!a Collision", copy))["selection"]["status"] == "pending"
    assert not updates(await cmd("yes", copy))
    assert [(c.name, c.value) for c in copy_sheet.consumables if c.name.casefold() == "double"] == [("Double", 4)]

    target = context(ctx).combat.get_combatant("Ally", strict=True).character
    target.hp = 0
    add(target, "Rebound", 1, "hp")
    add(target, "REBOUND", 2, "hp")
    prompt = await cmd('!i rc NPC "Legacy Aid" -i -t Ally')
    assert updates(prompt)["ally"]["hp"] == 4 and prompt["selection"]["status"] == "pending"
    # Simulate the browser saving the earlier HP result before the answer.
    ally["hp"] = 4
    assert (await cmd("2"))["selection"]["status"] == "pending"
    confirmation = updates(await cmd("yes"))["ally"]
    assert confirmation["encounterOwnerId"] == "p2"
    assert adopted(confirmation, "REBOUND", 8)["name"] == "REBOUND"
