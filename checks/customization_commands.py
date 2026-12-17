"""Exercise local script management, scoped variables, and replay-safe prompts."""

import asyncio
from copy import deepcopy
from uuid import UUID

from router import Router


async def main():
    router = Router()
    context = {"serverId": "server", "channelId": "playtest", "userId": "player", "userName": "Player",
               "characterId": "hero"}
    workspace = {
        "users": [{"id": "player", "name": "Player", "serverRoles": {"server": "dragonspeaker"}}, {"id": "rival", "name": "Rival Player"}],
        "characters": [{"id": "hero", "name": "Hero", "cvars": {"imported": "original"}},
                       {"id": "rival-sheet", "name": "Rival Hero"}],
        "scripts": [],
    }

    def merge(result):
        remove = set(result.get("scriptDeletes", ()))
        changed = {script["id"]: script for script in result.get("scriptUpdates", ())}
        workspace["scripts"] = [changed.pop(script["id"], script) for script in workspace["scripts"]
                                if script["id"] not in remove]
        workspace["scripts"].extend(changed.values())
        return result

    async def execute(text, *, override=None, ok=True):
        result = merge(await router.execute({"text": text, "context": {**context, **(override or {})},
                                             "workspace": deepcopy(workspace), "faces": []}))
        assert result["ok"] is ok, (text, result["messages"])
        return result

    async def select(prompt, label="1. Confirm"):
        control = next(item for message in prompt["messages"] for item in message.get("components", [])
                       if item.get("label") == label)
        return merge(await router.interact({"componentId": control["id"], "context": context,
                                            "workspace": deepcopy(workspace), "faces": []}))

    def text(result):
        return "\n".join(message.get("content", "") for message in result["messages"])

    user = {"userId": "rival", "userName": "Rival Player", "characterId": "rival-sheet"}
    server = {"serverId": "other"}
    dm = {"serverId": None, "channelId": "dm:player"}

    await execute("!alias alpha echo example")
    await execute("!alias beta echo second")
    await execute("!alias rename alpha hello")
    assert "Player: example" in text(await execute("!hello"))
    await execute("!alias rename hello beta")
    assert any(item["name"] == "hello" for item in workspace["scripts"])
    await execute("!alias serve hello")
    assert "Rival Player: example" in text(await execute("!hello", override=user))
    assert "no command named" in text(await execute("!hello", override={**user, **server}, ok=False))
    await execute("!servalias rename hello hosted")
    await execute("!serveralias remove hosted")
    assert "no command named" in text(await execute("!hosted", override=user, ok=False))
    pending = await execute("!alias deleteall")
    assert pending["selection"]["status"] == "pending"
    await select(pending, "2. Keep current records")
    assert len(workspace["scripts"]) == 2
    assert len((await select(await execute("!alias removeall")))["scriptDeletes"]) == 2
    assert workspace["scripts"] == []

    await execute("!snippet boost -b 1")
    await execute("!snippet serve boost")
    assert sum(item["name"] == "boost" for item in workspace["scripts"]) == 2
    await execute("!serversnippet rename boost bump")
    await execute("!snippet delete boost")
    assert [item["name"] for item in workspace["scripts"]] == ["bump"]
    await select(await execute("!servsnippet deleteall"))
    assert workspace["scripts"] == []
    await execute("!serversnippet one -b 1", override=dm, ok=False)
    await execute("!snippet a -b 2", ok=False)
    await execute("!alias roll echo blocked", ok=False)

    await execute("!uservar mood calm")
    assert "calm" in text(await execute("!uvar mood"))
    assert "mood" in text(await execute("!uvar list"))
    assert "not defined" in text(await execute("!uvar mood", override=user))
    await execute("!uservar delete mood")
    assert "not defined" in text(await execute("!uvar mood"))
    await execute("!uvar color ignored", ok=False)
    await execute("!uvar mood ready")
    await select(await execute("!uvar deleteall"))
    assert "not defined" in text(await execute("!uvar mood"))

    await execute("!servervar plan stay here")
    assert "stay here" in text(await execute("!svar plan", override=user))
    assert "not defined" in text(await execute("!svar plan", override=server))
    await execute("!svar remove plan")
    assert "not defined" in text(await execute("!svar plan"))
    await execute("!svar list", override=dm, ok=False)

    await execute("!cvar tactic flank")
    assert "flank" in text(await execute("!cvar tactic"))
    assert "flank" in text(await execute('!test {{get("tactic")}}'))
    assert "not defined" in text(await execute("!cvar tactic", override=user))
    assert "tactic" in text(await execute("!cvar list"))
    await execute("!cvar proficiencyBonus invalid", ok=False)
    await select(await execute("!cvar removeall"))
    assert "not defined" in text(await execute("!cvar tactic"))
    workspace["characters"][0]["description"] = "Changed an unrelated sheet field"
    assert "not defined" in text(await execute("!cvar imported"))

    created = await execute("!globalvar create save me")
    record = created["scriptUpdates"][0]
    address = record["address"]
    UUID(address)
    assert record["ownerId"] == "player"
    assert "save me" in text(await execute(f"!gvar {address}", override=user))
    assert address in text(await execute("!gvar list"))
    assert address not in text(await execute("!gvar list", override=user))
    await execute(f"!gvar edit {address} unauthorized", override=user, ok=False)
    await execute(f'!gvar editor {address} "Rival Player"')
    await execute(f"!gvar edit {address} helped", override=user)
    assert "helped" in text(await execute(f"!gvar {address}"))
    await execute(f'!test {{{{set_gvar("{address}", "locked")}}}}', ok=False)
    await execute(f"!gvar scripting {address}")
    await execute(f'!test <drac2>set_gvar("{address}", "via Draconic")</drac2>', override=user)
    assert "via Draconic" in text(await execute(f'!test {{{{get_gvar("{address}")}}}}'))
    assert workspace["scripts"][0]["code"] == "via Draconic"
    await execute(f"!gvar remove {address}", override=user, ok=False)
    await select(await execute(f"!gvar delete {address}"))
    assert workspace["scripts"] == []

    multiline = await execute(
        '!multiline !alias block echo <drac2>\nx = "with newline"\nreturn x\n</drac2>\n!block\n!no-command\n!echo last',
        ok=False,
    )
    assert "Player: with newline" in text(multiline)
    assert "Player: last" in text(multiline)
    assert "Player: 4" in text(await execute("!test {{2+2}}"))
    error = await execute("!test {{1/0}}", ok=False)
    assert any(message.get("destination") == "dm" for message in error["messages"])
    embed = await execute('!tembed -title "{{6*7}}" -desc "from Draconic"')
    assert embed["messages"][0]["embed"]["title"] == "42"
    index = await execute("!help")
    assert index["messages"][0]["embed"]["title"] == "Avrae Simulator commands"
    category = await execute("!help Customization")
    assert category["messages"][0]["embed"]["title"] == "Customization"
    cog = await execute("!help GameTrack")
    assert cog["messages"][0]["embed"]["title"] == "Character resources"
    assert "no subcommand" in text(await execute("!help alias bogus"))

    print("Script scopes, cancellation, aliases, snippets, local variables, Draconic, and help checks passed.")


if __name__ == "__main__":
    asyncio.run(main())
