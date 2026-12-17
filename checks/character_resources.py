"""Check native character resource behavior through local prefix commands."""

import asyncio
from copy import deepcopy
import json

from router import Router
from srd import catalog


async def main():
    router = Router()
    context = {"serverId": "server", "channelId": "playtest", "userId": "player", "characterId": "hero"}
    hero = {"id": "hero", "name": "Hero", "hp": 10, "maxHp": 20, "ac": 12, "spellMod": 3,
            "spellAttackBonus": 5, "spellDc": 13, "spellSlots": {"1": {"current": 1, "max": 2}}}
    spell_records = [record for record in catalog("srd51-spells.json")
                     if record["data"]["name"] in {"Cure Wounds", "Bless"}]
    workspace = {"characters": [hero], "spells": deepcopy(spell_records)}

    async def execute(text, faces=(), overrides=None, ok=True):
        result = await router.execute({"text": text, "context": {**context, **(overrides or {})},
                                       "workspace": deepcopy(workspace), "faces": list(faces)})
        assert result["ok"] is ok, (text, result["messages"])
        assert result["rolls"] == list(faces), (text, result["rolls"])
        return result

    def text(result):
        return "\n".join(message.get("content", "") for message in result["messages"])

    def embed(result):
        return next(message["embed"] for message in reversed(result["messages"]) if "embed" in message)

    await execute('!cc create "Ward Pool" -min 0 -max 5 -value 2 -reset short -type bubble -title "[name] wards"')
    ward = embed(await execute("!customcounter list"))
    assert ward["title"] == "Custom Counters" and ward["fields"][0]["value"].startswith("◉◉〇〇〇"), ward
    spent = embed(await execute('!cc "Ward Pool" set 1d4', [4]))
    assert spent["fields"][0]["name"] == "Hero wards" and "(+2)" in spent["fields"][0]["value"], spent
    invalid = await execute('!cc create "Ward Pool" -min 4 -max 1')
    assert "Failed to create counter" in text(invalid) and "selection" not in invalid, invalid
    assert "◉◉◉◉〇" in embed(await execute('!cc "Ward Pool"'))["fields"][0]["value"]
    assert "2 overflow" in text(await execute('!cc edit "Ward Pool" -name Wards -max 2'))
    pending = await execute("!cc create Wards -min 0 -max 6 -value 1")
    assert pending["selection"]["status"] == "pending", pending
    assert "Custom counter created" in text(await execute("1"))
    hero["ac"] = 13
    assert "Current Value**: 1" in embed(await execute("!cc Wards"))["fields"][0]["value"]
    await execute("!cc reset Wards")
    assert "Current Value**: 6" in embed(await execute("!cc Wards"))["fields"][0]["value"]
    assert embed(await execute("!cc reset -h"))["fields"][0]["name"] == "Reset Values"
    assert "Deleted counter Wards" in text(await execute("!cc remove Wards"))

    assert "14/20" in text(await execute("!g hp set 14"))
    assert "17/20" in text(await execute("!g hp mod 1d4", [3]))
    assert "20/20" in text(await execute("!g hp max"))
    assert "5 temp" in text(await execute("!g thp 5"))
    assert "2 temp" in text(await execute("!g thp -3"))
    assert "(-1)" in embed(await execute("!g ss 1 -1"))["description"]
    assert "succeeds a Death Save" in embed(await execute("!s death success"))["title"]
    assert "reset Death Saves" in embed(await execute("!save death reset"))["title"]
    await execute('!csettings reroll 1 color "sky blue"')
    assert "1d20ro1" in embed(await execute("!save dex", [1, 12]))["description"]
    pending = await execute("!check per")
    assert pending["selection"]["status"] == "pending", pending
    check = await execute("1", [10])
    assert "Perception" in embed(check)["title"], check
    assert "Unarmed Strike" in str(embed(await execute("!a list action"))["fields"])
    assert "Created attack Ward Strike" in text(await execute('!a create "Ward Strike" -b 8 -d 1d4+2 -activation 1'))
    authored = deepcopy(next(record["data"] for record in catalog("srd51-actions.json")
                             if record["data"]["name"] == "Unarmed Strike"))
    authored["name"] = "Teaching Strike"
    assert "Imported 1 attacks" in text(await execute(f"!actION import ```json\n{json.dumps(authored)}\n```"))
    assert "Ward Strike" in str(embed(await execute("!a list"))["fields"])
    assigned = deepcopy(authored)
    assigned["name"] = "Editor Link"
    workspace["automations"] = [{"id": "editor-link", "data": assigned}]
    hero["automationIds"] = ["editor-link"]
    actions = str(embed(await execute("!a list"))["fields"])
    assert all(name in actions for name in ("Teaching Strike", "Ward Strike", "Editor Link")), actions
    assert (await execute('!a remove "Teaching Strike"'))["selection"]["status"] == "pending"
    assert "cancelling" in text(await execute("2"))
    await execute('!a delete "Teaching Strike"')
    assert "deleted attack Teaching Strike" in text(await execute("1"))
    assert "Teaching Strike" not in str(embed(await execute("!a list"))["fields"])

    assert "added to known spell list" in text(await execute('!sb add "Cure Wounds" -dc 18 -b 9 -mod 5'))
    assert {field["name"] for field in embed(await execute("!g sb all"))["fields"]} >= {"DC", "Spell Slots", "1st Level"}
    assert "SRD 5.1" in embed(await execute('!spell "Cure Wounds" 2014'))["footer"]["text"]
    hero["description"] = "An unrelated character edit"
    assert "Cure Wounds" in str(embed(await execute("!sb"))["fields"])
    healed = embed(await execute('!cast "Cure Wounds" -t self', [4]))
    assert "-9" in str(healed["fields"]), healed
    prompt = await execute("!sb removeall")
    assert prompt["selection"]["status"] == "pending", prompt
    assert "1 spells removed" in text(await execute("1"))
    assert "knows 0 spells" in embed(await execute("!spellbook"))["description"]

    unprepared = {**hero, "id": "unprepared", "name": "Priest", "native": {
        "spellbook": {"spells": [{"name": "Cure Wounds", "prepared": False}]},
    }}
    workspace["characters"].append(unprepared)
    other = {"characterId": "unprepared"}
    assert "Cure Wounds" not in str(embed(await execute("!sb", overrides=other))["fields"])
    assert "Cure Wounds" in str(embed(await execute("!sb all", overrides=other))["fields"])
    pending = await execute('!cast "Cure Wounds" -t self', overrides=other)
    assert pending["selection"]["status"] == "pending" and "not prepared" in text(pending), pending
    accepted = await execute("1", [3], overrides=other)
    assert "casts Cure Wounds" in embed(accepted)["title"], accepted
    print("Character actions, checks, saves, counters, HP, spell slots, and spellbook passed.")


if __name__ == "__main__":
    asyncio.run(main())
