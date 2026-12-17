"""Verify scoped dice, command help, and rest regressions with the pinned runner."""

import asyncio

from router import Router


async def main():
    router = Router()
    context = {"userId": "player", "channelId": "playtest", "characterId": "hero"}
    workspace = {"characters": [{
        "id": "hero", "name": "Hero", "hp": 10, "maxHp": 20, "tempHp": 2,
        "spellSlots": {"1": {"current": 0, "max": 2}},
        "counters": [{"name": "Resolve", "value": 0, "min": 0, "max": 2, "reset": "long"},
                     {"name": "Surge", "value": 0, "min": 0, "max": 1, "reset": "short"}],
    }]}

    async def execute(text, faces=()):
        result = await router.execute({"text": text, "context": context, "workspace": workspace, "faces": faces})
        assert result["ok"], (text, result["messages"])
        assert result["rolls"] == list(faces), (text, result["rolls"])
        return result["messages"]

    for text, faces, expected in (
        ("!rr 2 1d6", [2, 4], "6 total."),
        ("!multiroll 2 d20 adv", [12, 16, 3, 5], "21 total."),
        ("!rrr 2 d20 10 adv", [9, 11, 3, 8], "1 successes, 19 total."),
        ('!iterroll 2 "1d20 + 5"', [3, 20], "33 total."),
    ):
        messages = await execute(text, faces)
        assert messages[0]["content"].endswith(expected), messages

    excluded = {"!ddb", "!alias subscribe", "!bestiary import", "!rule", "!reference", "/lookup rule", "!playertoken",
                "!randchar", "!randname", "!name"}
    implemented = {"!cc summary", "!roll", "!tembed", "!help", "!multiline", "!i effect",
                   "!spellbook", "!cast", "!moncast", "!monattack"}
    for command, topic in (("!help cc", "!cc"), ("!help cc create", "!cc create"),
                           ("!? g lr", "!g lr"), ("!help i madd", "!i madd"),
                           ("!help cc summary", "!cc summary"), ("!help ddb", "!ddb"),
                           ("!help roll", "!roll"), ("!help tembed", "!tembed"),
                           ("!help alias subscribe", "!alias subscribe"), ("!help cast", "!cast"),
                           ("!help help", "!help"), ("!help multiline", "!multiline"),
                           ("!help i effect", "!i effect"), ("!help spellbook", "!spellbook"),
                           ("!help bestiary import", "!bestiary import"), ("!help rule", "!rule"),
                           ("!help reference", "!reference"), ("!help /lookup rule", "/lookup rule"),
                           ("!help playertoken", "!playertoken"), ("!help moncast", "!moncast"),
                           ("!help monattack", "!monattack"), ("!help randchar", "!randchar"),
                           ("!help randname", "!randname"), ("!help name", "!name")):
        messages = await execute(command)
        embed = messages[0]["embed"]
        assert embed["title"] == topic, messages
        fields = {field["name"]: field["value"] for field in embed["fields"]}
        assert "Usage" in fields, messages
        if topic == "!i madd":
            assert fields["Simulator"].startswith("Implemented"), messages
            assert "local DM" in fields["Simulator"] and "Missing in the simulator" not in fields, messages
        if topic == "!g lr":
            assert fields["Simulator"].startswith("Implemented"), messages
            assert "Saves changed HP" in fields["Simulator"], messages
            assert "Missing in the simulator" not in fields, messages
        if topic in excluded | implemented:
            expected = "Out of scope" if topic in excluded else "Implemented"
            assert fields["Simulator"].startswith(expected), messages
            assert "Missing in the simulator" not in fields, messages
        if topic == "!cast":
            assert "Saves spell slots spent" in fields["Simulator"], messages
            assert "Saves HP, temporary HP" in fields["Simulator"], messages
            assert "confirms" in fields["Simulator"].lower(), messages
    for text in ("!rule concentration", "!reference falling", "!playertoken -border none",
                 "!randchar 3", "!randname Elf", "!name"):
        result = await router.execute({"text": text, "context": context, "workspace": workspace, "faces": []})
        assert not result["ok"] and "out of scope" in result["messages"][-1]["content"]
        assert not result.get("characterHealthUpdates") and not result["rolls"]

    replay = {"context": {**context, "serverId": "campaign", "channelId": "replay", "characterScope": "replay"},
              "workspace": workspace, "scenarioReplay": True}
    for text, faces in (("!randchar", [3] * 24), ("!randname", [1, 2, 3]), ("@Avrae NAME", [3, 2, 1])):
        retired = await router.execute({**replay, "text": text, "faces": faces})
        assert not retired["ok"] and "out of scope" in retired["messages"][0]["content"]
        assert not retired["rolls"] and "diceMismatch" not in retired
    assert (await router.execute({**replay, "text": "!roll 1d20", "faces": [17]}))["rolls"] == [17]

    messages = await execute("!help cc")
    assert "Subcommands" in {field["name"] for field in messages[0]["embed"]["fields"]}, messages

    short = (await execute("!g sr"))[0]["embed"]
    assert short["title"] == "Hero took a Short Rest!", short
    assert {field["name"]: field["value"] for field in short["fields"]} == {
        "Hit Points": "10/20 (2 temp)", "Spell Slots": "`1` 〇〇", "Reset Counters": "Surge: 1/1 (+1)",
    }, short

    long = (await execute("!game longrest"))[0]["embed"]
    assert long["title"] == "Hero took a Long Rest!", long
    assert {field["name"]: field["value"] for field in long["fields"]} == {
        "Hit Points": "20/20 (+10)", "Spell Slots": "`1` ◉◉ (+2)",
        "Reset Counters": "Surge: 1/1\nResolve: 2/2 (+2)",
    }, long

    hidden = (await execute("!g lr -h"))[0]["embed"]
    assert hidden["title"] == "Hero took a Long Rest!", hidden
    assert [field["name"] for field in hidden["fields"]] == ["Reset Values"], hidden
    print("Native dice, command help, and short/long-rest checks passed.")


if __name__ == "__main__":
    asyncio.run(main())
