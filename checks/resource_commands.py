"""Verify the simulator's additional prefix commands with the pinned Avrae engine."""

import asyncio
from copy import deepcopy

from localstate import snowflake
from router import Router


async def main():
    router = Router()
    context = {"serverId": "server", "channelId": "playtest", "userId": "player", "userName": "Player",
               "characterId": "hero"}
    workspace = {
        "users": [{"id": "player", "name": "Player", "serverRoles": {"server": "dragonspeaker"}}, {"id": "rival", "name": "Rival Player"}],
        "characters": [{"id": "hero", "name": "Hero", "hp": 0, "maxHp": 20, "coinpurse": {"gp": 1}}],
        "scripts": [],
    }

    async def execute(text, faces=(), context_override=None, ok=True):
        result = await router.execute({"text": text, "context": {**context, **(context_override or {})},
                                       "workspace": deepcopy(workspace), "faces": list(faces)})
        assert result["ok"] is ok, (text, result["messages"])
        assert result["rolls"] == list(faces), (text, result["rolls"])
        for updated in result.get("scriptUpdates", ()):
            workspace["scripts"] = [record for record in workspace["scripts"] if record["id"] != updated["id"]]
            workspace["scripts"].append(updated)
        return result

    def text(result):
        return "\n".join(message.get("content", "") for message in result["messages"])

    def last_embed(result):
        return next(message["embed"] for message in reversed(result["messages"]) if "embed" in message)

    status = last_embed(await execute("!g status"))
    assert any(field["name"] == "Hit Points" and field["value"] == "0/20" for field in status["fields"]), status
    assert "Added 1 successful" in last_embed(await execute("!g ds save"))["description"]
    assert "Added 1 failed" in last_embed(await execute("!game deathsave f"))["description"]
    assert "F 〇〇◉ | ◉〇〇 S" in last_embed(await execute("!g summary"))["fields"][-1]["value"]
    await execute("!g ds reset")
    assert last_embed(await execute("!g ds", [20]))["footer"]["text"] == "Hero is UP with 1 HP!"

    assert "1.00 gp" in last_embed(await execute("!g coins"))["fields"][-1]["value"]
    prompt = await execute("!g coins -2sp")
    assert prompt["selection"]["status"] == "pending", prompt
    accepted = await execute("1")
    assert "0.80 gp" in last_embed(accepted)["fields"][-1]["value"], accepted
    await execute("!g coins +20cp")
    assert "20 cp" in last_embed(await execute("!game coin cp"))["description"]
    assert "1.00 gp" in last_embed(await execute("!game coin consolidate"))["fields"][-1]["value"]
    await execute("!g ds fail")
    await execute("!g coins -1gp")
    workspace["characters"][0]["description"] = "Unrelated sheet edit"
    assert "0.00 gp" in last_embed(await execute("!g coins"))["fields"][-1]["value"]
    assert "F 〇〇◉ | 〇〇〇 S" in last_embed(await execute("!g status"))["fields"][-1]["value"]

    personal = (await execute("!alias salute echo first"))["scriptUpdates"][0]
    assert personal["ownerId"] == "player"
    update = (await execute("!alias salute echo revised"))["scriptUpdates"][0]
    assert update["id"] == personal["id"]
    assert "echo revised" in text(await execute("!alias salute"))
    server = (await execute("!servalias salute echo server"))["scriptUpdates"][0]
    assert server["scope"] == "server" and server["serverId"] == "server"
    assert "revised" in text(await execute("!salute"))
    assert "server" in text(await execute("!salute", context_override={"userId": "rival"}))
    assert "scope-only" not in text(await execute("!servalias scope-only", context_override={"serverId": None}, ok=False))
    names = {field["name"] for field in last_embed(await execute("!alias list"))["fields"]}
    assert names == {"Your Aliases", "Server Aliases"}
    assert len(last_embed(await execute("!servalias list"))["fields"]) == 1
    await execute("!snippet boost -b 2")
    await execute("!serversnippet team -b 3")
    assert "boost" in last_embed(await execute("!snippet"))["fields"][0]["value"]
    assert "team" in last_embed(await execute("!servsnippet"))["fields"][0]["value"]
    assert "3" in last_embed(await execute("!check acrobatics team", [6]))["description"]
    assert "same-run" in text(await execute("!multiline !alias quick echo same-run\n!quick"))

    await execute("!i begin")
    await execute("!i add 0 Giant -p 15 -ac 12 -hp 35")
    await execute("!i opt Giant -immune piercing")
    options = await execute('!i opt Giant -h -name Golly -controller "Rival Player" -ac +2 -p -5 -max +3 -hp -3 '
                            '-resist fire -immune poison -vuln cold -neutral piercing -group Watch')
    actor = options["state"]["combatants"][0]
    for key, expected in {"name": "Golly", "hp": 32, "maxHp": 38, "ac": 14, "initiative": 10, "isHidden": True,
                          "controllerId": str(snowflake("rival"))}.items():
        assert actor[key] == expected, actor
    assert any(message.get("destination") == "dm" and message.get("userId") == "rival"
               for message in options["messages"]), options
    resistances = actor["details"]["resistances"]
    assert resistances["resist"][0]["dtype"] == "fire", resistances
    assert resistances["immune"][0]["dtype"] == "poison", resistances
    assert resistances["vuln"][0]["dtype"] == "cold", resistances
    assert not any(entry["dtype"] == "piercing" for entry in resistances["immune"]), resistances
    unhidden = await execute("!i opts Golly -h -group None -note observe")
    assert not unhidden["state"]["combatants"][0]["isHidden"], unhidden
    assert unhidden["state"]["combatants"][0]["note"] == "observe", unhidden
    assert "removed from all groups" in text(unhidden), unhidden

    # A local player ID must work anywhere a controller is accepted, even
    # when another player's display name matches the same string.
    workspace["users"].append({"id": "other", "name": "rival"})

    def controller(reply, name):
        return next(row["controllerId"] for row in reply["state"]["combatants"] if row["name"] == name)

    assert controller(await execute("!i add 0 Test -p 10 -controller rival"), "Test") == str(snowflake("rival"))
    assert controller(await execute("!i madd Rat -name RatOne -p 9 -controller rival"), "RatOne") == str(snowflake("rival"))
    assert controller(await execute("!i opt Test -controller player"), "Test") == str(snowflake("player"))
    assert controller(await execute(f'!i opt Test -controller <@!{snowflake("rival")}>'), "Test") == str(snowflake("rival"))

    print("Native resources, scoped script commands, and full initiative options passed.")


if __name__ == "__main__":
    asyncio.run(main())
