"""Verify Playtest action writes keep sheet actions and links separate."""
import asyncio
from copy import deepcopy
import json

from router import Router
from srd import default_unarmed


async def main():
    linked = {**default_unarmed(), "name": "Linked Strike"}
    native = {**default_unarmed(), "name": "Sheet Strike"}
    hero = {"id": "hero", "name": "Hero", "ownerId": "player", "hp": 10,
            "native": {"attacks": [native]}, "automationIds": ["linked"]}
    ws = {"characters": [hero], "automations": [{"id": "linked", "data": linked}],
          "channels": [{"id": "copy", "characterScope": "copy"}]}
    ctx = {"serverId": "server", "channelId": "playtest", "userId": "player", "characterId": "hero"}
    router = Router()

    async def command(cmd, changes=(), *, where=None, ok=True):
        result = await router.execute({"text": cmd, "workspace": deepcopy(ws), "context": {**ctx, **(where or {})}})
        assert result["ok"] == ok, (cmd, result["messages"])
        updates = result.get("characterHealthUpdates", [])
        assert len(updates) == (1 if changes else 0), (cmd, updates, result["messages"])
        if changes:
            assert updates[0]["id"] == "hero"
            delta = updates[0]["actionOverrideChanges"]
            assert {change["name"].casefold() for change in delta} == set(changes), (cmd, delta, changes)
            rows = {r["name"].casefold(): r for r in hero.get("actionOverrides", [])}
            for change in delta:
                name, data = change["name"].casefold(), change["value"]
                if data is None:
                    rows.pop(name, None)
                else:
                    rows[name] = data
            hero["actionOverrides"] = list(rows.values())
        return result

    r = await command('!a create "QA Strike" -b 3 -d 1d6 -desc "Setup"', ["qa strike"])
    assert hero["actionOverrides"][0]["name"] == "QA Strike"
    router = Router()
    router.runtime.load(r["runtime"])
    await command('!a create "Linked Strike" -d 1', ok=False)
    await command('!a delete "Linked Strike"', ok=False)
    await command('!a delete "Sheet Strike"', ok=False)
    await command('!a delete "Unarmed Strike"', ok=False)
    await command('!a create Copy -b 1 -d 2', where={"channelId": "copy"})
    await command('!a create Nope -b 1 -d 2', where={"userId": "guest"}, ok=False)

    imported = {**default_unarmed(), "name": "QA Strike", "verb": "tests"}
    extra = {**default_unarmed(), "name": "QA Twin"}
    payload = "!a import " + json.dumps([imported, extra])
    await command("!a import " + json.dumps([imported, imported]), ok=False)
    prompt = await command(payload)
    assert prompt["selection"]["status"] == "pending"
    await command("no")
    assert len(hero["actionOverrides"]) == 1 and hero["actionOverrides"][0].get("verb") != "tests"
    await command(payload)
    await command("yes", ["qa strike", "qa twin"])
    assert next(a for a in hero["actionOverrides"] if a["name"] == "QA Strike")["verb"] == "tests"

    prompt = await command('!a delete "QA Strike"')
    assert prompt["selection"]["status"] == "pending"
    await command("no")
    await command('!a delete "QA Strike"')
    r = await command("yes", ["qa strike"])
    router = Router()
    router.runtime.load(r["runtime"])
    r = await command("!a list")
    assert {row["name"] for row in r["runtime"]["characters"]["hero"]["overrides"]["attacks"]} == {
        "QA Twin", "Linked Strike", "Unarmed Strike"}
    assert hero["automationIds"] == ["linked"] and hero["native"]["attacks"] == [native]
    assert [a["name"] for a in hero["actionOverrides"]] == ["QA Twin"]
    await command('!a create Straße -b 1 -d 1', ["strasse"])
    prompt = await command('!a create STRASSE -b 2 -d 1')
    assert prompt["selection"]["status"] == "pending"
    r = await command("yes", ["strasse"])
    assert r["characterHealthUpdates"][0]["actionOverrideChanges"][0]["name"] == "Straße"
    assert {a["name"] for a in hero["actionOverrides"]} == {"QA Twin", "STRASSE"}


if __name__ == "__main__":
    asyncio.run(main())
