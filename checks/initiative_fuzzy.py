"""Exercise the native fuzzy combatant selector through local commands."""
import asyncio

from router import Router
from utils.functions import search


async def main():
    router = Router()
    ws = {"characters": [{"id": "hero", "name": "Sentinel", "ownerId": "owner", "hp": 7, "maxHp": 10}]}
    ctx = {"serverId": "s", "channelId": "c", "userId": "owner", "characterId": "hero"}

    async def run(text, ok=True, faces=None):
        r = await router.execute({"text": text, "workspace": ws, "context": ctx, "faces": faces})
        assert r["ok"] is ok, (text, r["messages"])
        return r

    async def pick(r, name, faces=None):
        if "selection" not in r:
            return r
        button = next(c for c in r["messages"][-1]["components"] if f"{name} · initiative " in c["label"])
        res = await router.interact({"componentId": button["id"], "workspace": ws, "context": ctx, "faces": faces})
        assert res["ok"], res["messages"]
        return res

    def labels(r):
        return [c["label"].split(". ", 1)[-1].split(" · initiative ")[0] for c in r["messages"][-1]["components"]
                if c.get("id", "").rsplit(":", 1)[-1].isdecimal()]

    await run("!i begin")
    await run("!i join -p 20")
    await run("!i add 0 Sentinel-Watch -p 15 -hp 6")
    await run("!i add 0 Warden -p 10 -hp 5")
    await run("!i next")
    exact = await run("!i hp Sentinel")
    assert "selection" not in exact and "7/10" in str(exact["messages"])
    typo = await run("!i hp set Sentnel 4")
    if "selection" in typo:
        assert "characterHealthUpdates" not in typo
    changed = await pick(typo, "Sentinel")
    assert changed["characterHealthUpdates"] == [{"id": "hero", "hp": 4}], changed["messages"]
    assert next(a["hp"] for a in changed["state"]["combatants"] if a["name"] == "Sentinel-Watch") == 6
    ws["characters"][0]["hp"] = 4
    selected = await run("!i status Sent")
    expected, single = search(["Sentinel", "Sentinel-Watch", "Warden"], "Sent", lambda name: name)
    assert not single and labels(selected) == expected, (labels(selected), expected)
    await pick(selected, "Sentinel-Watch")
    await run("!i hp set @@@ 1", ok=False)
    moved = await pick(await run("!i move Wrdn"), "Warden")
    assert next(a["active"] for a in moved["state"]["combatants"] if a["name"] == "Warden")
    await pick(await run("!i note Wrdn Fuzzy note"), "Warden")
    await pick(await run("!i oc Wrdn perception", faces=[12]), "Warden")
    await pick(await run("!i os Wrdn wis", faces=[11]), "Warden")
    ward = await pick(await run("!i effect Wrdn Ward -dur 2"), "Warden")
    assert "Ward" in str(ward["messages"])
    await pick(await run("!i re Wrdn Ward"), "Warden")
    # Positional initiative is distinct from a fuzzy name.
    await run("!i move 20")


if __name__ == "__main__":
    asyncio.run(main())
