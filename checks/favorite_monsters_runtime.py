"""Favorite monster counts are private to the issuing persona and scenario scope."""
import json

from bridge import dispatch


async def main():
    live = {"userId": "mark", "userName": "Mark", "serverId": "s", "channelId": "main"}
    alternate = {**live, "serverId": "s2", "channelId": "other"}
    guest = {**live, "userId": "alicia", "userName": "Alicia"}
    dm = {"userId": "mark", "userName": "Mark", "channelId": "dm:mark"}
    copy = {**live, "channelId": "copy", "characterScope": "c1"}

    async def op(operation, ctx=live, **data):
        return json.loads(await dispatch(operation, json.dumps({
            "context": ctx, "workspace": {"users": [{"id": "mark"}, {"id": "alicia"}]}, **data})))

    async def cmd(text, fragment, ctx=live, *, ok=True):
        out = await op("execute", ctx, text=text, faces=[])
        assert out["ok"] is ok and fragment in repr(out["messages"]), (text, out["messages"])
        assert not out.get("characterHealthUpdates")
        return out

    def favorites(out):
        return out["messages"][0]["embed"]["fields"][0]["value"]

    await cmd("!mfav", "haven't added")
    empty = (await op("snapshot", scenario=True))["snapshot"]
    await cmd("!i begin", "Awaiting combatants")
    await cmd("!i madd Goblin -p 16 -n 2 -h", "added to combat")
    await cmd("!i madd Ogre -p 14 -h", "added to combat")
    tied = favorites(await cmd("!mfav", "Favorite Monsters"))
    assert tied.index("Ogre") < tied.index("Goblin")
    await cmd("!i madd Goblin -p 12 -h", "added to combat")
    await cmd("!i madd Goblin -p bad", "cannot be cast to int", ok=False)
    pending = await cmd("!i madd dragon -p 10", "Choose", live)
    assert pending.get("selection")
    canceled = await op("execute", dm, text="c", selectionOrigin=live)
    assert "Choice canceled" in repr(canceled["messages"])
    rejected_dice = await op("execute", text="!i madd Kobold -p 11", faces=[14])
    assert rejected_dice.get("diceMismatch")
    ranked = favorites(await cmd("!mfav", "Goblin", dm))
    assert "Kobold" not in ranked
    assert ranked.index("Goblin") < ranked.index("Ogre")
    assert "**Goblin** - 2x" in ranked and "**Ogre** - 1x" in ranked
    await cmd("!mfav", "Goblin", alternate)
    await cmd("!mfav", "haven't added", guest)

    checkpoint = (await op("snapshot", scenario=True))["snapshot"]
    await op("restore", copy, snapshot=empty)
    await cmd("!mfav", "haven't added", copy)
    await op("restore", copy, snapshot=checkpoint)
    await cmd("!i madd Ogre -p 9", "added to combat", copy)
    await cmd("!i madd Ogre -p 7", "added to combat", copy)
    copied = await cmd("!mfav", "**Ogre** - 3x", copy)
    assert favorites(copied).startswith("`  1.` **Ogre**")
    assert favorites(await cmd("!mfav", "Favorite Monsters")) == ranked
    await op("loadRuntime", runtime=copied["runtime"])
    assert favorites(await cmd("!mfav", "Favorite Monsters")) == ranked
    await cmd("!mfav", "**Ogre** - 3x", copy)
    try:
        await op("restore", copy, snapshot={**empty, "monsterUsage": {"mark": {"103": {"count": -1}}}})
    except Exception as error:
        assert "invalid monster usage history" in str(error), error
    else:
        raise AssertionError("Malformed monster history was accepted.")
    await cmd("!mfav", "**Ogre** - 3x", copy)
    await op("purgePlaytest", characterScopes=["c1"])
    await cmd("!mfav", "haven't added", copy)
