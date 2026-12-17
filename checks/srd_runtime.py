"""Run the public SRD defaults through the pinned Avrae adapter and engine."""

import asyncio

from localstate import attack_from, spell_from
from router import Router
from srd import catalog


async def main():
    actions = catalog("srd51-actions.json")
    spells = catalog("srd51-spells.json")
    assert len(actions) == len({item["id"] for item in actions}) == 50
    assert len(spells) == len({item["id"] for item in spells}) == 319
    for item in actions:
        attack_from(item["data"])
    for item in spells:
        spell_from(item["data"])

    router = Router()
    context = {"userId": "1001", "serverId": "2001", "channelId": "3001", "characterId": "hero"}
    workspace = {
        "users": [{"id": "1001", "name": "Hero"}, {"id": "1002", "name": "GM Tester"}],
        "automations": actions, "spells": spells,
        "characters": [{
            "id": "hero", "name": "Hero", "hp": 18, "maxHp": 18, "ac": 10, "proficiency": 2,
            "stats": {"strength": 16, "dexterity": 8},
            "automationIds": ["srd51-action-dagger", "srd51-action-longsword", "srd51-action-grapple", "srd51-action-net"],
        }],
    }

    async def execute(text, faces=()):
        reply = await router.execute({"text": text, "faces": faces, "workspace": workspace, "context": context})
        assert reply["ok"], (text, reply["messages"])
        assert reply["rolls"] == list(faces), (text, reply["rolls"], reply["messages"])
        return reply

    def verify_text(reply, phrase):
        output = "\n".join(item.get("content", "") or repr(item.get("embed")) for item in reply["messages"])
        assert phrase in output, output

    verify_text(await execute("!a list"), "Unarmed Strike")
    assert (await execute("!monster Goblin"))["messages"][0]["embed"]["title"] == "Goblin"
    await execute("!i begin")
    enemies = await execute('!i madd Goblin -name Gob# -controller "GM Tester" -p 14 -n 2 -hp 25')
    for actor in enemies["state"]["combatants"]:
        assert actor["name"] in {"Gob1", "Gob2"} and actor["hp"] == 25 and actor["controllerId"] == "1002", actor
        assert "Scimitar" in actor["actions"] and "Unarmed Strike" in actor["actions"], actor
    simple = await execute("!i add 0 Dummy -p 13 -ac 10 -hp 40")
    assert "Unarmed Strike" in next(actor for actor in simple["state"]["combatants"] if actor["name"] == "Dummy")["actions"]
    await execute("!i join -p 20")
    await execute("!i next")
    verify_text(await execute('!i a "Unarmed Strike" -t Dummy', [12]), "4 [bludgeoning]")
    verify_text(await execute("!i a Dagger -t Dummy", [16, 4]), "[piercing] = `7`")
    verify_text(await execute("!i a Dagger -choice untrained -t Dummy", [6, 4]), "[piercing] = `7`")
    verify_text(await execute("!i a Dagger -choice dex -t Dummy", [9, 4]), "[piercing] = `3`")
    verify_text(await execute("!i a Net -choice untrained -t Dummy", [9]), "A qualifying Large or smaller creature")
    verify_text(await execute("!i a Longsword -choice two-handed -t Dummy", [16, 10]), "1d10")
    verify_text(await execute("!i a Grapple -t Dummy", [13, 8]), "apply Grappled manually")
    verify_text(await execute('!i aoo Dummy "Unarmed Strike" -t Hero', [12]), "1 [bludgeoning]")
    print("SRD action and spell parsing, monster browse/add, unarmed, finesse, versatile, and contest checks passed.")


if __name__ == "__main__":
    asyncio.run(main())
