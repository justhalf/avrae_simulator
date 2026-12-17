"""Distinguish explicit replay checkpoints from lazily resumed live encounters."""

import json

from bridge import dispatch


async def main():
    hero = {"id": "hero", "name": "Hero", "ownerId": "lead", "hp": 20, "maxHp": 20}
    second = {**hero, "id": "other", "name": "Beryl", "hp": 15}
    workspace = {
        "characters": [hero, second],
        "users": [{"id": "lead", "serverRoles": {"s": "dragonspeaker"}}, {"id": "guest"}],
    }
    live = {"serverId": "s", "channelId": "one", "userId": "lead", "characterId": "hero"}
    sibling = {**live, "channelId": "two"}
    replay = {**live, "channelId": "copy", "characterScope": "copy"}

    async def op(operation, ctx=live, **data):
        return json.loads(await dispatch(operation, json.dumps({"context": ctx, "workspace": workspace, **data})))

    async def cmd(text, ctx=live, ok=True):
        result = await op("execute", ctx, text=text, faces=[])
        assert result["ok"] is ok, (text, result["messages"])
        for update in result.get("characterHealthUpdates", []):
            assert not ctx.get("characterScope")
            {"hero": hero, "other": second}[update["id"]].update(update)
        return result

    await op("loadRuntime", runtime={"schema": 1})
    empty = (await op("snapshot", scenario=True))["snapshot"]
    before = (await op("snapshot", scenario=True))["snapshot"]
    assert before["combat"] is None and "characters" not in before and "packState" not in before
    multiline = "!multiline\n!char Beryl\n!g hp -3"
    switched = await cmd(multiline, {**live, "recordedCharacterIds": []})
    assert second["hp"] == 12
    assert list(switched["initialCharacters"]) == ["other"]
    assert switched["initialCharacters"]["other"]["hp"] == 15
    before["characters"] = switched["initialCharacters"]
    hit = await cmd("!g hp -4", {**live, "recordedCharacterIds": ["other"]})
    assert hit["initialCharacters"]["hero"]["hp"] == 20
    before["characters"].update(hit["initialCharacters"])
    empty["characters"] = hit["initialCharacters"]
    assert "initialCharacters" not in await cmd("!g hp", {**live, "recordedCharacterIds": ["hero", "other"]})
    assert "initialCharacters" not in await cmd("!g hp")
    await op("restore", replay, snapshot=before)
    replayed = await cmd(multiline, replay)
    assert replayed["runtime"]["characters"]['["copy","other"]']["hp"] == second["hp"] == 12
    copied = await cmd("!g hp -4", replay)
    assert copied["runtime"]["characters"]['["copy","hero"]']["hp"] == hero["hp"] == 16
    await op("loadRuntime", runtime=copied["runtime"])
    # Older copies can carry retired item pack settings. Restore their live
    # encounter and sheets without trying to interpret that old state.
    await op("restore", replay, snapshot={**empty, "packState": {"personas": {}, "server": ["old-pack"]}})
    assert "20/20" in str((await cmd("!g hp", replay))["messages"])

    for context in (live, sibling):
        await cmd("!i begin", context)
        saved = await cmd("!i join -p 15", context)
    await op("loadRuntime", runtime=saved["runtime"])
    await cmd("!g hp set 10")
    for context in (live, sibling, live):
        state = await cmd("!g hp", context)
        assert state["state"]["combatants"][0]["hp"] == 10
        assert "10/20" in str(state["messages"])
    assert "20/20" in str((await cmd("!g hp", replay))["messages"])
