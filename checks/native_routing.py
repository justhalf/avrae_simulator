"""Exercise Disnake's command tree in the packaged, offline Playtest runtime."""

from unittest.mock import patch

from disnake.ext import commands

from cogs5e.dice import Dice
from cogs5e.initiative import InitTracker
from command_help import command_inventory
from router import Router


def check_registry(bot):
    assert isinstance(bot, commands.Bot)
    assert bot.get_command("r").callback is Dice.roll_cmd.callback
    assert bot.get_command("i n").callback is InitTracker.init_next.callback
    assert bot.get_command("i a list").callback is InitTracker.attack_list.callback
    assert bot.get_command("import") and bot.get_command("update")
    for row in command_inventory()["commands"]:
        if row["kind"] != "prefix":
            continue
        if row["status"] not in {"implemented", "partial"}:
            # Do not accidentally expose a production-only sibling when loading a cog.
            for spelling in row["invocations"]:
                assert bot.get_command(spelling) is None, spelling
            continue
        command = bot.get_command(row["path"])
        assert command and command.qualified_name == row["path"], row["path"]
        for spelling in row["localInvocations"]:
            assert bot.get_command(spelling) is command, (spelling, row["path"])
    for shortcut, path in (("multi", "multiline"), ("?", "help")):
        assert bot.get_command(shortcut) is bot.get_command(path)


async def main():
    router = Router()
    check_registry(router.bot)
    context = {"serverId": "s", "channelId": "c", "userId": "p", "userName": "Player"}
    workspace = {"scripts": [
        {"id": "shadow", "kind": "alias", "name": "r", "code": "echo shadowed"},
        {"id": "patch", "kind": "alias", "name": "fixhp", "code": "i hp set %1% %2%"},
        {"id": "combo", "kind": "alias", "name": "combo", "code": "multi\n!echo opening\n!fixhp %1% %2%"},
        {"id": "cycle", "kind": "alias", "name": "cycle", "code": "cycle"},
    ]}
    prepared = []
    prepare = commands.Command.prepare

    async def trace(command, ctx):
        prepared.append(command.qualified_name)
        return await prepare(command, ctx)

    async def run(text, *paths, ok=True, faces=()):
        prepared.clear()
        result = await router.execute({"context": context, "workspace": workspace, "text": text, "faces": faces})
        assert result["ok"] is ok, (text, result["messages"])
        assert prepared == list(paths), (text, prepared)
        assert result["rolls"] == list(faces), (text, result["rolls"])
        return result

    # A get_command() lookup alone would pass the inventory checks. Require the
    # real Disnake preparation step even for a leaf reached through two aliases.
    with patch.object(commands.Command, "prepare", trace):
        assert not (await run("ordinary chat"))["messages"]
        assert "no command named" in str((await run("!unknown-command", ok=False))["messages"])
        for text in ("!import", "!import example", '!import "unclosed -v'):
            message, = (await run(text, "import"))["messages"]
            assert message["openCharacters"] and "Characters" in message["content"]
            assert "example" not in message["content"]
        workspace["characters"] = [{"id": "active", "ownerId": "p", "name": "Aster", "hp": 11, "maxHp": 17}]
        context["characterId"] = "active"
        baseline = await run("!sheet", "sheet")
        for text in ("!update", "!update -v -nocc", '!update "ignored'):
            reply = await run(text, "update")
            assert reply["messages"] == [{"content": "Updated and saved data for Aster!"}]
            assert not reply.get("characterHealthUpdates")
            assert reply["runtime"]["characters"] == baseline["runtime"]["characters"]
        del context["characterId"]
        loop = await run("!cycle", ok=False)
        assert "alias expansion" in str(loop["messages"]).lower(), loop["messages"]
        roll = await run("!R 1d6", "roll", faces=[5])
        assert "shadowed" not in str(roll["messages"])
        bad = await run("!pythag invalid 4", "pythag", ok=False)
        assert "two integers" in bad["messages"][0]["content"]
        good = await run('@Avrae PyThAg "3" 4', "pythag")
        assert good["messages"][0]["content"] == "5.0"

        assert "embed" in (await run("!embed", "embed"))["messages"][0]
        await run("!tome list extra", "tome list", ok=False)
        await run("!I BeGiN", "init begin")
        await run('!i add 1 "Mira Vale" -p 12 -hp 20', "init add")
        updated = await run('!combo "Mira Vale" 9', "multiline", "echo", "init hp set")
        assert "opening" in updated["messages"][0]["content"]
        actor, = updated["state"]["combatants"]
        assert (actor["name"], actor["hp"]) == ("Mira Vale", 9), actor

        await run("!i n", "init next")
        await run("!i l", "init list")
        await run("!i p", "init prev")
        await run("!i skip 2", "init skipround")
        await run('!i effect "Mira Vale" "Aura: Test" -dur 2', "init effect")
        await run('!i remove_effect "Mira Vale" "Aura: Test"', "init re")
        assert not updated.get("diceMismatch")

    # Excluded subcommands must not become new scripts via the parent fallback.
    for text in ("!alias sub example", "!snippet subscribe example"):
        blocked = await router.execute({"context": context, "workspace": workspace, "text": text})
        assert not blocked["ok"] and not blocked.get("scriptUpdates"), blocked["messages"]
