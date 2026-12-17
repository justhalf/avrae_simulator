"""Offline condition lookups, visibility, and selection."""

import asyncio

from router import Router


async def main():
    router = Router()
    workspace = {"users": [{"id": "player", "name": "Reader", "serverRoles": {"rules": "dragonspeaker"}}]}
    public = {"userId": "player", "serverId": "campaign", "channelId": "table"}
    private = {**public, "serverId": "rules", "channelId": "library"}
    dm = {"userId": "player", "channelId": "dm:player"}

    async def cmd(command, context=public, *, ok=True):
        result = await router.execute({"text": command, "context": context, "workspace": workspace, "faces": []})
        assert result["ok"] is ok, (command, result["messages"])
        assert result["rolls"] == [] and not result["state"]["active"], result
        assert not result.get("characterHealthUpdates"), result
        return result["messages"][-1]

    catalog = (await cmd("!condition"))["embed"]
    assert catalog["title"] == "Conditions"
    for name in ("Blinded Charmed Deafened Exhaustion Frightened Grappled Incapacitated Invisible "
                 "Paralyzed Petrified Poisoned Prone Restrained Stunned Unconscious").split():
        assert name in catalog["description"], name

    async def condition(command, name, marker, context=public):
        embed = (await cmd(command, context))["embed"]
        assert embed["title"] == f"Condition: {name}", embed
        assert marker in embed["description"], embed
        assert "SRD 5.1" in embed["footer"]["text"]
        assert "SRD_CC_v5.1.pdf" in embed["url"]

    await condition('!status "Exhaustion" 2014', "Exhaustion", "Death")
    await condition("!condition grappl", "Grappled", "speed is 0")
    await condition("!status Condition: Unconscious", "Unconscious", "within 5 feet", dm)
    await condition("!condition blinded", "Blinded", "automatically fails")
    assert (await cmd("!condition conditions"))["embed"]["title"] == "Conditions"
    assert "No local condition" in (await cmd("!condition qqqqqqq", ok=False))["content"]
    assert "Only 2014" in (await cmd("!condition prone 2024", ok=False))["content"]
    assert "Implemented" in repr((await cmd("!help status"))["embed"])

    await cmd("!servsettings lookup_pm_result on", private)
    result = await cmd("!condition prOnE", private)
    assert result.get("destination") == "dm", result
    assert not (await cmd("!condition Prone")).get("destination")

    pending = await router.execute({"text": "!condition p", "context": private, "workspace": workspace})
    prompt, = pending["messages"]
    assert pending["selection"] and prompt["destination"] == "dm", pending
    controls = prompt["components"]
    assert any("Prone" in option["label"] for option in controls), controls
    cancel = await router.execute({"text": "c", "context": dm, "workspace": workspace,
                                   "selectionOrigin": private})
    assert cancel["messages"][0]["destination"] == "dm"
    assert "canceled" in cancel["messages"][0]["embed"]["description"]
    assert not cancel["state"]["active"] and not cancel.get("characterHealthUpdates")
    print("Offline conditions, aliases, version handling, private cancellation and help verified.")


if __name__ == "__main__":
    asyncio.run(main())
