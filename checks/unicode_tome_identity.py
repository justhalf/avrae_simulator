"""Playtest and Spell Tome distinguish separate local names with equal Unicode folds."""
from copy import deepcopy

from router import Router
from srd import catalog


async def main():
    root = next(row["data"] for row in catalog("srd51-spells.json") if row["data"]["name"] == "Light")
    workspace = {"users": [{"id": "lead", "serverRoles": {"s": "dragonspeaker"}}, {"id": "guest"}],
                 "spellTomeDetails": {"straße": {"description": "First details."},
                                      "strasse": {"description": "Second details."}},
                 "spells": [{"id": "one", "tomeName": "Straße", "data": {**root, "name": "Quiet Lantern"}},
                            {"id": "two", "tomeName": "Strasse", "data": {**root, "name": "Bright Lantern"}}]}
    lead = {"guildName": "Test", "serverId": "s", "channelId": "c", "userId": "lead"}
    guest = {**lead, "userId": "guest"}
    router = Router()

    async def run(text, context=lead, ok=True):
        result = await router.execute({"workspace": workspace, "context": context, "text": text, "faces": []})
        assert result["ok"] is ok, (text, result["messages"])
        return repr(result["messages"])

    listed = await run("!tome list")
    assert "Straße" in listed and "Strasse" in listed, listed
    first = await run("!tome STRAẞE")
    assert "Quiet Lantern" in first and "Bright Lantern" not in first and "First details." in first
    await run("!spell Bright Lantern", ok=False)
    assert "now active" in await run("!tome server")
    assert "Quiet Lantern" in await run("!spell Quiet Lantern", guest)
    await run("!spell Bright Lantern", guest, ok=False)
    assert "No local server tome matched" in await run("!tome server remove Strasse", ok=False)
    assert "Quiet Lantern" in await run("!spell Quiet Lantern", guest)
    second = await run("!tome STRASSE")
    assert "Bright Lantern" in second and "Quiet Lantern" not in second and "Second details." in second
    state = deepcopy(router.runtime.export())
    router = Router()
    router.runtime.load(state)
    assert "Second details." in await run("!tome")
    assert "Quiet Lantern" in await run("!spell Quiet Lantern", guest)
    assert "no longer active" in await run("!tome server remove Straße")
    await run("!spell Quiet Lantern", guest, ok=False)

    state["activeTomes"] = {'[null,"lead"]': "strasse"}
    state["serverTomes"] = {'[null,"s"]': ["strasse"]}
    router = Router()
    router.runtime.load(state)
    assert "No active local tome" in await run("!tome")
    await run("!spell Quiet Lantern", ok=False)
    await run("!spell Bright Lantern", guest, ok=False)
    workspace["spells"].pop()
    assert "First details." in await run("!tome")
    assert "Quiet Lantern" in await run("!spell Quiet Lantern", guest)
