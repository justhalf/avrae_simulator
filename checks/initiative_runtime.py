"""Compare local initiative transitions with pinned upstream callbacks."""

import asyncio
from copy import deepcopy

from engine import _Dice
from chooser import dice_scope
from cogs5e.initiative import InitTracker
from localstate import LocalContext, Runtime
from router import Router
from selection import fixture


OWNER = {"serverId": "100", "channelId": "battle", "userId": "1001",
         "userName": "Caller", "characterId": "aster"}
GUEST = {**OWNER, "userId": "1002", "userName": "Guest", "characterId": "sentinel"}
THIRD = {**OWNER, "userId": "1003", "userName": "Observer", "characterId": None}
GAME_MASTER = {**THIRD, "userId": "1004", "userName": "Guide"}


def message(result):
    return result["messages"][-1]["content"]


def actor(result, name):
    return next(item for item in result["state"]["combatants"] if item["name"] == name)


def menu(result, name):
    return next(component["id"] for component in result["messages"][-1]["components"]
                if name in component["label"])


async def main():
    router = Router()
    workspace = fixture()
    workspace["users"] = [{"id": "1001", "name": "Caller"}, {"id": "1002", "name": "Guest"},
                          {"id": "1003", "name": "Observer"},
                          {"id": "1004", "name": "Guide", "roles": ["Game Master"]}]
    ward_effect = workspace["spells"][0]["data"]["automation"][0]["effects"][0]
    ward_effect["buttons"] = [{"label": "Collect ward", "automation": [{"type": "target", "target": "self",
                            "effects": [{"type": "temphp", "amount": "4"}]}]}]

    async def command(text, *, context=OWNER, faces=None):
        output = await router.execute({"text": text, "context": context, "workspace": workspace, "faces": faces})
        assert output["ok"], (text, output["messages"])
        if faces is not None:
            assert output["rolls"] == list(faces), (text, output["rolls"])
        return output

    async def respond(result, label, *, context=OWNER, faces=None):
        output = await router.interact({"componentId": menu(result, label), "context": context,
                                        "workspace": workspace, "faces": faces})
        assert output["ok"], output["messages"]
        if faces is not None:
            assert output["rolls"] == list(faces), (output["rolls"], output["messages"])
        return output

    async def reference(callback, *args, context=OWNER, faces=()):
        payload = {"context": context, "workspace": workspace}
        starting = router.runtime.snapshot(router.context(payload))
        ref = Runtime()
        ctx = LocalContext(ref, context, workspace)
        ref.restore(ctx, starting)
        diced = _Dice(faces, ref.rng)
        with dice_scope(diced):
            await callback(None, ctx, *args)
            diced.check()
        return ref.snapshot(ctx)["combat"], ctx.messages

    started = await command('!i begin turnnotif -name "Parity lab"')
    assert len(started["messages"]) == 2 and "Everyone roll for initiative" in message(started)
    await command("!i cadd -p 20")
    await command("!i dcadd -p 15", context=GUEST)
    await command('!i add 1 Warden -p 18 -hp 23 -ac 17 -h -controller Guest')
    await command('!i add 0 Scout -p 9 -hp 12 -group Watch')
    await command('!i add 0 Runner -p 9 -hp 12 -group Watch')
    await command('!i madd Goblin -name Goblin -p 5 -hp 7')
    await command("!i next")

    public = await command("!i list")
    summary = await command("!i summary private")
    assert "23/23 HP" in message(summary) and "23/23 HP" not in message(public)
    assert summary["messages"][0]["destination"] == "dm"
    guest = await command("!i list private", context=GUEST)
    assert guest["messages"][0]["destination"] == "dm" and message(guest) == message(public)
    runtime = deepcopy(guest["runtime"])
    router.runtime.load(runtime)
    again = await command("!i list private", context=GUEST)
    assert "23/23 HP" not in message(again), "Loading as Guest must not assign the encounter DM."

    for target, text, context in [(None, "!i move", GUEST), ("17", "!i goto 17", OWNER),
                                  ("Warden", "!i move Warden", OWNER), ("-5", "!i move -5", OWNER)]:
        previous, expected = await reference(InitTracker.init_move.callback, target, context=context)
        actual = await command(text, context=context)
        assert actual["messages"] == expected, (text, actual["messages"], expected)
        assert actual["state"]["turn"] == previous["turn"] and actual["state"]["round"] == previous["round"]
    await command("!i move Warden")
    denied = await command("!i next", context=THIRD)
    assert message(denied) == "It is not your turn." and actor(denied, "Warden")["active"]
    assert actor(await command("!i next", context=GAME_MASTER), "Sentinel")["active"]
    await command("!i rewind")
    await command("!i move Aster")

    private = await command("!i status Warden private", context=GUEST)
    assert private["messages"][0]["destination"] == "dm" and "23/23 HP" in message(private)
    assert "23/23 HP" not in message(await command("!i status Warden private", context=THIRD))
    assert "23/23 HP" not in message(await command("!i status Warden"))
    assert "Scout" in message(await command("!i status Watch"))
    await command('!i note Warden North gate at dusk')
    assert "North gate at dusk" in message(await command("!i note Warden"))
    await command("!i note delete Warden")
    assert not actor(await command("!i list"), "Warden")["note"]

    await command("!i hp set Warden 12")
    changed = await command("!i HP Warden mod -1d4", faces=[2])
    assert actor(changed, "Warden")["hp"] == 10
    assert "10/23 HP" in message(changed) and changed["messages"][-1]["destination"] == "dm"
    await command("!i hp max Warden 30")
    assert actor(await command("!i hp Warden max"), "Warden")["hp"] == 30
    await command("!i thp Warden 5")
    assert actor(await command("!i thp Warden -2"), "Warden")["tempHp"] == 3

    await command('!i effect Aster Root -dur 8 -ac +2 conc -desc "Leader effect"')
    effect = await command('!i effect Watch "Child Ward" -t Sentinel -dur 3 -tickon Aster '
                           '-parent "Aster|Root" end -h -attack "|1d4[force]|Support!"')
    for name in ("Scout", "Runner", "Sentinel"):
        child = actor(effect, name)["details"]["effects"][0]
        assert child["name"] == "Child Ward" and child["end_on_turn_end"] and child["hidden"] and child["parent"]
        assert "Child Ward" in actor(effect, name)["actions"]
    assert len(effect["messages"][-1]["embed"]["fields"]) == 3
    await command("!i hp set Goblin 0")
    model, expected = await reference(InitTracker.skipround.callback, 2)
    local = await command("!i round 2")
    assert local["messages"] == expected and local["state"]["round"] == model["round"]
    assert not any(item["name"].startswith("Goblin") for item in local["state"]["combatants"])

    await command("!i move Scout")
    denied = await command("!i remove Watch")
    assert "own turn" in message(denied)
    assert "Group" in message(await command("!i check strength"))
    group_attack = await command('!i attack "Unarmed Strike" -t Warden', faces=[])
    resolved = await respond(group_attack, "Unarmed Strike · Scout", faces=[17])
    assert resolved["messages"][-1]["embed"]["title"] == "Scout uses Unarmed Strike!"
    assert "cannot make saves" in message(await command("!i save dex"))
    assert actor(await command("!i move"), "Aster")["active"]
    attack_list = await command("!i offturnaction Warden list")
    assert attack_list["messages"][-1]["destination"] == "dm"
    assert "permission" in message(await command("!i offturnattack Warden list", context=THIRD))
    assert await command("!i oc Warden Athletics", faces=[12])
    assert await command("!i offturnsave Warden dex", faces=[12])
    cast = await command('!i reactcast Aster "Mending Spark" -t Sentinel', faces=[])
    assert menu(cast, "Collect ward").startswith("ie:")
    button_status = await command("!i status Sentinel")
    denied_button = await router.interact({"componentId": menu(button_status, "Collect ward"),
                                           "context": THIRD, "workspace": workspace})
    assert not denied_button["ok"] and "controller" in message(denied_button)
    accepted_button = await respond(button_status, "Collect ward", context=GUEST, faces=[])
    assert actor(accepted_button, "Sentinel")["tempHp"] == 4

    remove_root = await command("!i re Aster Root")
    assert "child effects" in message(remove_root)
    assert "Child Ward" not in actor(remove_root, "Sentinel")["effects"]
    await command("!i effect Aster Respite -dur 99")
    partial = await command("!i re Aster Resp")
    assert menu(partial, "Remove effect") and "Respite" in actor(await command("no"), "Aster")["effects"]
    confirm = await command("!i re Aster")
    assert "Respite" in actor(confirm, "Aster")["effects"]
    confirm = await respond(confirm, "Remove all effects")
    assert not actor(confirm, "Aster")["effects"]

    await command("!i meta dyn")
    count = len((await command("!i list"))["state"]["combatants"])
    model, expected = await reference(InitTracker.skipround.callback, 1, faces=[10] * (count - 1))
    dynamic = await command("!i skiprounds 1", faces=[10] * (count - 1))
    assert dynamic["messages"] == expected and dynamic["state"]["round"] == model["round"]
    shuffled = await command("!i shuffle -restart -effects", faces=[11] * (count - 1))
    assert shuffled["state"]["round"] == 0 and "Rerolled initiative!" in shuffled["messages"][0]["content"]

    await command("!i end")
    assert (await command("no"))["state"]["active"]
    closed = await respond(await command("!i end"), "End combat")
    assert not closed["state"]["active"] and closed["messages"][-2]["destination"] == "dm"
    print("Initiative privacy and resume, native move and skip rounds, aliases, effects, groups, HP, and end passed.")


if __name__ == "__main__":
    asyncio.run(main())
