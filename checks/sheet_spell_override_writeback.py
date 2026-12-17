"""Verify local spell overrides without editing prepared/linked base spells."""
import asyncio
from copy import deepcopy

from router import Router
from srd import catalog


async def main():
    spells = [it for it in catalog("srd51-spells.json") if it["data"]["name"] in {"Bless", "Cure Wounds", "Light"}]
    bless = next(it for it in spells if it["data"]["name"] == "Bless")
    base = {"name": "Mage Hand", "level": 0, "prepared": False}
    mirrored = {"name": "Light", "level": 0, "prepared": True}
    hero = {"id": "hero", "name": "Hero", "ownerId": "player", "hp": 9, "edition": "2014",
            "spellIds": [bless["id"]], "native": {"spellbook": {"spells": [base, mirrored]},
                                               "overrides": {"spells": [mirrored]}}}
    workspace = {"characters": [hero], "spells": spells, "channels": [{"id": "copy", "characterScope": "copy"}]}
    ctx = {"serverId": "server", "channelId": "playtest", "userId": "player", "characterId": "hero"}
    router = Router()

    async def run(cmd, names=None, where=None, ok=True):
        result = await router.execute({"text": cmd, "workspace": deepcopy(workspace),
                                       "context": {**ctx, **(where or {})}})
        assert result["ok"] == ok, (cmd, result["messages"])
        updates = result.get("characterHealthUpdates", [])
        assert len(updates) == (1 if names else 0), (cmd, updates, result["messages"])
        if not names:
            return result
        assert updates[0]["id"] == "hero"
        changes = updates[0]["spellOverrideChanges"]
        assert set(changes) == set(names), (cmd, changes, names)
        values = {s["name"]: s for s in hero.get("spellOverrides", hero["native"]["overrides"]["spells"])}
        for name, value in changes.items():
            if value is None:
                values.pop(name, None)
            else:
                values[name] = value
        hero["spellOverrides"] = list(values.values())
        return result

    result = await run('!sb add "Cure Wounds" -dc 18 -b 9 -mod 5', ["Cure Wounds"])
    assert hero["spellOverrides"][1]["prepared"] is True
    assert [hero["spellOverrides"][1][key] for key in ("dc", "sab", "mod")] == [18, 9, 5]
    router = Router()
    router.runtime.load(result["runtime"])
    await run('!sb add "Cure Wounds"', ok=False)
    await run('!sb remove Bless', ok=False)
    await run('!sb remove "Mage Hand"', ok=False)
    await run('!sb remove Light', ["Light"])
    await run('!sb add Light', where={"channelId": "copy"})
    await run("!sb removeall", where={"userId": "guest"}, ok=False)
    prompt = await run("!sb removeall")
    assert prompt["selection"]["status"] == "pending"
    await run("no")
    assert [s["name"] for s in hero["spellOverrides"]] == ["Cure Wounds"]
    await run("!sb remove_all")
    result = await run("yes", ["Cure Wounds"])
    router = Router()
    router.runtime.load(result["runtime"])
    result = await run("!sb")
    book = result["runtime"]["characters"]["hero"]["spellbook"]["spells"]
    assert book == [base | {"strict": False}, {"name": "Bless", "strict": False, "level": 1, "prepared": True}], book
    assert not hero["spellOverrides"] and hero["native"]["spellbook"]["spells"] == [base, mirrored]
    assert hero["spellIds"] == [bless["id"]]


if __name__ == "__main__":
    asyncio.run(main())
