"""Persist player resource changes from self, parent, and children buttons."""
from router import Router
from cogs5e.initiative.effects import ButtonInteraction
from cogs5e.models.automation import Automation


async def main():
    router = Router()
    states = [{"id": id_, "name": name, "ownerId": owner, "hp": 5, "maxHp": 10,
               "counters": [{"name": "Pool", "max": "3", "value": 3}]}
              for id_, name, owner in [("a", "Aster", "one"), ("b", "Beryl", "two"), ("c", "Coral", "one"),
                                      ("d", "Idle", "one")]]
    ws = {"characters": states, "channels": [{"id": "copy", "characterScope": "copy"}]}
    dm = {"serverId": "s", "channelId": "battle", "characterId": "a", "userId": "one"}
    peer = {**dm, "characterId": "b", "userId": "two"}
    guest = {**dm, "characterId": None, "userId": "guest"}

    async def command(c, ctx=dm):
        result = await router.execute({"text": c, "context": ctx, "workspace": ws})
        assert result["ok"], (c, result["messages"])
        return result

    async def prepare(ctx, second):
        await command("!i begin", ctx)
        await command("!i join -p 15", ctx)
        await command("!i join -p 10", second)
        await command("!i join -p 7", {**ctx, "characterId": "c"})
        await command("!i effect Aster Parent", ctx)
        await command('!i effect Beryl Button -parent "Aster|Parent"', ctx)
        await command('!i effect Coral Child -parent "Beryl|Button"', ctx)
        live = router.context({"context": ctx, "workspace": ws}).combat
        actor = next(actor for actor in live.get_combatants() if actor.name == "Beryl")
        effect = next(effect for effect in actor.get_effects() if effect.name == "Button")
        nodes = [
            {"type": "counter", "counter": "Pool", "amount": "1"},
            {"type": "target", "target": "self", "effects": [{"type": "temphp", "amount": "3"}]},
            {"type": "target", "target": "parent", "effects": [{"type": "damage", "damage": "-2 [heal]"}]},
            {"type": "target", "target": "children", "effects": [{"type": "damage", "damage": "-4 [heal]"}]},
        ]
        effect.buttons.append(ButtonInteraction(id="test", automation=Automation.from_data(nodes), label="Restore QA"))
        status = await command("!i status Beryl", ctx)
        return next(button["id"] for message in status["messages"] for button in message.get("components", [])
                    if button["label"] == "Restore QA")

    async def click(ctx, id_, faces=()):
        return await router.interact({"context": ctx, "workspace": ws, "componentId": id_, "faces": list(faces)})

    button = await prepare(dm, peer)
    denied = await click(guest, button)
    assert not denied["ok"] and not denied.get("characterHealthUpdates"), denied
    good = await click(peer, button)
    assert good["ok"], good["messages"]
    assert {row["id"]: row for row in good["characterHealthUpdates"]} == {
        "a": {"id": "a", "encounterOwnerId": "one", "hp": 7},
        "b": {"id": "b", "tempHp": 3, "counterValues": {"Pool": 2}},
        "c": {"id": "c", "encounterOwnerId": "one", "hp": 9},
    }
    mismatch = await click(dm, button, [2])
    assert not mismatch["ok"] and "diceMismatch" in mismatch and not mismatch.get("characterHealthUpdates"), mismatch
    states[0]["ownerId"] = "other"
    stale = await click(peer, button)
    assert not stale["ok"] and not stale.get("characterHealthUpdates"), stale
    states[0]["ownerId"] = "one"
    copy_dm, copy_peer = ({**ctx, "channelId": "copy"} for ctx in (dm, peer))
    separate = await click(copy_peer, await prepare(copy_dm, copy_peer))
    assert separate["ok"] and not separate.get("characterHealthUpdates"), separate
