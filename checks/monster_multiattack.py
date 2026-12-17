"""SRD Multiattack sequences use native attacks and sheet writeback."""

from router import Router


async def main():
    router = Router()
    dm = {"userId": "dm", "serverId": "s", "channelId": "arena"}
    first = {**dm, "userId": "one", "characterId": "first"}
    second = {**dm, "userId": "two", "characterId": "second"}
    shelter = {**dm, "channelId": "shelter"}
    ws = {
        "users": [{"id": uid, "name": uid} for uid in ("dm", "one", "two")],
        "characters": [
            {"id": "first", "name": "Rook", "ownerId": "one", "hp": 60, "maxHp": 60, "ac": 12},
            {"id": "second", "name": "Vale", "ownerId": "two", "hp": 60, "maxHp": 60, "ac": 12},
        ],
    }

    async def run(text, faces=(), *, context=dm, ok=True):
        result = await router.execute({"text": text, "context": context, "workspace": ws, "faces": list(faces)})
        assert result["ok"] is ok and result["rolls"] == list(faces), (text, result)
        return result

    def hp(result):
        return {actor["name"]: actor["hp"] for actor in result["state"]["combatants"]}

    def sheet_writes(result):
        return {row["id"]: row["hp"] for row in result.get("characterHealthUpdates", [])}

    listed = await run('!monattack list "Brown Bear"')
    assert "Bite + Claws" in str(listed["messages"])
    standalone = await run('!ma "Brown Bear" Multiattack', [15, 4, 16, 2, 3])
    assert "Multiattack" in str(standalone["messages"]) and not sheet_writes(standalone)
    melee = await run('!monattack "Bandit Captain" Multiattack', [15, 2, 16, 3, 17, 3])
    assert "Scimitar + Scimitar + Dagger" in str(melee["messages"]) and not sheet_writes(melee)
    ranged = await run('!ma "Bandit Captain" Multiattack -choice RANGED', [15, 2, 16, 3])
    assert "Dagger + Dagger" in str(ranged["messages"]) and not sheet_writes(ranged)
    centaur_melee = await run('!ma Centaur Multiattack -choice melee', [15, 2, 16, 3, 4])
    assert "Pike + Hooves" in str(centaur_melee["messages"]) and "Charge" in str(centaur_melee["messages"])
    centaur_ranged = await run('!ma Centaur Multiattack -choice ranged', [15, 2, 16, 3])
    assert "Longbow + Longbow" in str(centaur_ranged["messages"])
    manual = await run('!monattack Veteran Multiattack')
    assert "shortsword" in str(manual["messages"]) and not sheet_writes(manual)

    await run("!i begin")
    await run("!i join -p 13", context=first)
    await run("!i join -p 11", context=second)
    denied = await run('!monattack "Brown Bear" Multiattack -t Rook', context=second, ok=False)
    assert hp(denied) == {"Rook": 60, "Vale": 60} and not sheet_writes(denied)

    same = await run('!ma "Brown Bear" Multiattack -t Rook', [15, 4, 16, 2, 3])
    assert hp(same) == {"Rook": 43, "Vale": 60} and sheet_writes(same) == {"first": 43}

    split = await run('!monattack "Brown Bear" Multiattack -t Rook -t Vale', [18, 1, 2])
    assert hp(split) == {"Rook": 38, "Vale": 60} and sheet_writes(split) == {"first": 38}

    too_many = await run('!ma "Brown Bear" Multiattack -t Rook -t Vale -t Rook')
    assert "at most two targets" in str(too_many["messages"])
    assert hp(too_many) == hp(split) and not sheet_writes(too_many)

    await run('!i madd Owlbear -name Bird -p 20')
    await run("!i next")
    in_turn = await run('!i attack Multiattack -t Rook -t Vale', [15, 4, 16, 2, 3])
    assert hp(in_turn)["Rook"] == 29 and hp(in_turn)["Vale"] == 50
    assert sheet_writes(in_turn) == {"first": 29, "second": 50}
    for command, message in (
        ('!ma "Bandit Captain" Multiattack -choice wrong -t Rook', 'Use `-choice melee` or `-choice ranged`'),
        ('!ma "Bandit Captain" Multiattack -t Rook -t Vale', 'one target or three targets'),
    ):
        rejected = await run(command)
        assert message in str(rejected["messages"]) and not sheet_writes(rejected)
        assert hp(rejected) == hp(in_turn)

    await run('!i madd "Bandit Captain" -name Captain -p 22')
    await run("!i goto Captain")
    turn = await run("!i attack Multiattack -choice ranged -t Rook -t Vale", [15, 2, 16, 3])
    assert "Captain uses Multiattack" in str(turn["messages"])
    assert sheet_writes(turn) == {"first": 24, "second": 44}
    assert not (await run("!i list", context=shelter, ok=False))["state"]["active"]
