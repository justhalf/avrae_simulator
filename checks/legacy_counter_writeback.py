"""Only explicitly changed, unambiguous runtime counters are adopted."""
from copy import deepcopy

from router import Router
from counter_setup import counter_from_flags


async def main():
    hero = {"id": "hero", "name": "Hero", "ownerId": "p1", "counters": [
        {"name": "Authored", "value": 1, "max": "5", "desc": "Keep this description"},
    ]}
    ws = {"characters": [hero], "channels": [{"id": "copy", "characterScope": "copy"}]}
    ctx = {"userId": "p1", "characterId": "hero", "serverId": "s", "channelId": "ordinary"}
    router = Router()

    async def cmd(text, *, ctx=ctx, ok=True):
        result = await router.execute({"text": text, "context": ctx, "workspace": ws, "faces": []})
        assert result["ok"] is ok, (text, result["messages"])
        return result.get("characterHealthUpdates", [])

    character = await router.context({"context": ctx, "workspace": ws}).get_character()
    def add(character, name, value=1):
        character.consumables.append(counter_from_flags(character, name, [
            "-min", "0", "-max", "5", "-value", str(value), "-reset", "long", "-title", f"{name} title",
        ]))

    for name in ("Legacy", "Resettable", "Never Changed", "Double", "DOUBLE"):
        add(character, name)
    assert await cmd("!cc list") == []
    assert await cmd("!cc Legacy") == []
    assert await cmd("!cc Legacy +0") == []
    changes = await cmd("!cc Legacy -1")
    migrated = changes[0]["counterDefinitions"]
    assert len(migrated) == 1 and migrated[0]["profile"]["name"] == "Legacy", changes
    assert migrated[0]["profile"]["value"] == 0 and migrated[0]["profile"]["title"] == "Legacy title"
    hero["counters"].append(deepcopy(migrated[0]["profile"]))
    assert await cmd("!cc Legacy +1") == [{"id": "hero", "counterValues": {"Legacy": 1}}]
    hero["counters"][-1]["value"] = 1
    reset = (await cmd("!cc reset Resettable"))[0]["counterDefinitions"][0]
    assert reset["profile"]["name"] == "Resettable" and reset["profile"]["value"] == 5
    hero["counters"].append(reset["profile"])
    duplicate = await cmd("!cc Double -1")
    assert not duplicate, duplicate
    assert await cmd("1") == []  # Choose a candidate and reach the overwrite prompt.
    assert await cmd("no") == []
    assert [(c.name, c.value) for c in (await router.context({"context": ctx, "workspace": ws})
                                        .get_character()).consumables if c.name.casefold() == "double"] == [
        ("Double", 1), ("DOUBLE", 1),
    ]
    # Matching counters from an older Characters import survive a sheet refresh.
    hero["counters"].extend([
        {"name": "Straße", "value": 2, "max": "5"},
        {"name": "STRASSE", "value": 4, "max": "5"},
    ])
    assert not await cmd("!cc Straße -1")
    assert not await cmd("2")
    override = (await cmd("yes"))[0]["counterDefinitions"][0]
    assert override["overwriteNames"] == ["Straße", "STRASSE"]
    assert override["profile"]["name"] == "STRASSE" and override["profile"]["value"] == 3
    hero["counters"][-2:] = [override["profile"]]
    assert await cmd("!cc STRASSE +1") == [{"id": "hero", "counterValues": {"STRASSE": 4}}]
    hero["counters"][-1]["value"] = 4
    copy = {**ctx, "channelId": "copy"}
    copy_char = await router.context({"context": copy, "workspace": ws}).get_character()
    add(copy_char, "Copy Only")
    assert await cmd("!cc Copy Only -1", ctx=copy) == []
    assert await cmd("!cc Authored +1") == [{"id": "hero", "counterValues": {"Authored": 2}}]
    assert hero["counters"][0]["desc"] == "Keep this description"
    fresh = Router()
    reloaded = await fresh.context({"context": ctx, "workspace": ws}).get_character()
    assert {c.name for c in reloaded.consumables} == {"Authored", "Legacy", "Resettable", "STRASSE"}
