"""Exercise native rest and reset commands against authored sheets."""
import asyncio
from copy import deepcopy

from router import Router


async def main():
    baseline = {
        "id": "hero", "name": "Hero", "ownerId": "player", "hp": 3, "maxHp": 12, "tempHp": 4,
        "deathSaves": {"successes": 1, "fails": 2},
        "spellSlots": {"1": {"current": 0, "max": 3}, "2": {"current": 0, "max": 2}},
        "pactSlots": {"level": 1, "current": 0, "max": 2},
        "counters": [{"name": name, "value": 0, "min": "0", "max": "3", "reset": reset,
                      "desc": "Keep definition"} for name, reset in
                     [("Quick", "short"), ("Slow", "long"), ("Manual", "reset"), ("Default", None), ("Never", "none")]],
    }
    hero = deepcopy(baseline)
    workspace = {"characters": [hero],
                 "channels": [{"id": "replay", "characterScope": "replay"}]}
    ctx = {"serverId": "server", "channelId": "playtest", "userId": "player", "characterId": "hero"}

    async def run(router, cmd, expected=None, *, where=None, ok=True):
        result = await router.execute({"text": cmd, "context": {**ctx, **(where or {})},
                                       "workspace": deepcopy(workspace)})
        assert result["ok"] == ok, (cmd, result["messages"])
        assert result.get("characterHealthUpdates", []) == ([{"id": "hero", **expected}] if expected else []), (
            cmd, result.get("characterHealthUpdates", []), expected)
        if expected:
            for key, value in expected.items():
                if key == "spellSlots":
                    hero[key].update(value)
                elif key == "counterValues":
                    for row in hero["counters"]:
                        row["value"] = value.get(row["name"], row["value"])
                else:
                    hero[key] = value
        return result

    router = Router()
    pact = {"level": 1, "current": 2, "max": 2}
    short = {"deathSaves": {"successes": 0, "fails": 0},
             "spellSlots": {"1": {"current": 2, "max": 3}}, "pactSlots": pact,
             "counterValues": {"Quick": 3}}
    result = await run(router, "!g sr -h", short)
    assert any(f["name"] == "Reset Values" for m in result["messages"] for e in [m.get("embed", {})]
               for f in e.get("fields", [])), result["messages"]
    assert hero["hp"] == 3 and hero["tempHp"] == 4 and hero["spellSlots"]["2"]["current"] == 0
    await run(router, "!g shortrest")
    await run(router, "!g lr", where={"userId": "guest"}, ok=False)
    all_slots = {"1": {"current": 3, "max": 3}, "2": {"current": 2, "max": 2}}
    long = {"hp": 12, "tempHp": 0, "spellSlots": all_slots, "counterValues": {"Slow": 3}}
    replay = await run(router, "!g longrest", where={"channelId": "replay"})
    assert replay["runtime"]["characters"]['["replay","hero"]']["hp"] == 12 and hero["hp"] == 3
    result = await run(router, "!g lr", long)
    assert hero["counters"][2]["value"] == 0
    restored = Router()
    restored.runtime.load(result["runtime"])
    await run(restored, "!g lr")
    await run(restored, "!cc reset -h", {"counterValues": {"Default": 3}})
    await run(restored, "!cc reset Manual", {"counterValues": {"Manual": 3}})
    assert hero["counters"][4]["value"] == 0
    assert all(c["desc"] == "Keep definition" for c in hero["counters"])

    # Reset all from a fresh, depleted sheet exercises the same cascade in one command.
    hero.clear()
    hero.update(deepcopy(baseline))
    await run(Router(), "!cc reset", {**short, **long,
              "counterValues": {"Quick": 3, "Slow": 3, "Default": 3}})


if __name__ == "__main__":
    asyncio.run(main())
