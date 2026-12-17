"""Native turn/status control refresh must be authorized and cannot run expired effects."""

from router import Router
from cogs5e.initiative.effects import ButtonInteraction
from cogs5e.models.automation import Automation


async def main():
    router = Router()
    ws = {"characters": []}
    dm = {"serverId": "s", "channelId": "battle", "userId": "one"}
    guest = {**dm, "userId": "two"}

    async def command(text):
        result = await router.execute({"text": text, "context": dm, "workspace": ws})
        assert result["ok"], (text, result["messages"])
        return result

    await command("!i begin")
    for name in ("Aster", "Beryl"):
        await command(f"!i add 0 {name} -p 10 -group Pair")
    combat = router.context({"context": dm, "workspace": ws}).combat

    async def add_button(name, label):
        await command(f"!i effect {name} {label}")
        actor = next(actor for actor in combat.get_combatants() if actor.name == name)
        effect = next(effect for effect in actor.get_effects() if effect.name == label)
        effect.buttons.append(ButtonInteraction(id=label, automation=Automation.from_data([]), label=label))

    await add_button("Aster", "Old")
    await add_button("Beryl", "Keep")

    # Repeated targets still need only one copy of each button.
    hit = await command("!ma Rat Bite -t Aster -t Aster")
    assert [button["label"] for button in hit["messages"][-1]["components"]] == ["Old"]

    result = await command("!i status Pair")
    group = [button for message in result["messages"] for button in message.get("components", [])]
    old = next(button for button in group if button["label"] == "Aster: Old")
    assert old["effectCardType"] == "g", old
    assert (await command("!i next"))["messages"][0]["components"][0]["effectCardType"] == "t"

    async def click(ctx=dm, card_type="g"):
        return await router.interact({"context": ctx, "workspace": ws, "componentId": old["id"],
                                      "effectCardType": card_type, "faces": []})

    await command("!i re Aster Old")
    await add_button("Aster", "Replacement")
    denied = await click(guest)
    assert not denied["ok"] and "Only" in denied["messages"][0]["content"]
    assert "effectControlRefresh" not in denied
    expired = await click()
    assert not expired["ok"] and expired["rolls"] == [] and "expired" in expired["messages"][0]["content"]
    assert {b["label"] for b in expired["effectControlRefresh"]["components"]} == {
        "Aster: Replacement", "Beryl: Keep",
    }
    assert (await click(card_type=None))["effectControlRefresh"]["mode"] == "button"
    await command("!i remove Aster")
    removed = await click()
    assert removed["effectControlRefresh"]["mode"] == "actor"
    router.runtime.restore(router.context({"context": dm, "workspace": ws}), None)
    ended = await click()
    assert not ended["ok"] and ended["effectControlRefresh"]["mode"] == "all"
