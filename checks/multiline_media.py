"""Verify multiline timing and user-supplied media at the WebAssembly boundary."""

import json
from copy import deepcopy
from time import monotonic
from unittest.mock import patch

import bridge
from router import Router


async def main():
    clock = []
    image = "https://images.example.test/splash.png"
    pixel = "data:image/png;base64,iVBORw0KGgo="
    thumbnail = "https://assets.example.test/thumbnail"
    portrait = "https://avrae.io/implicit-portrait.png"
    context = {"serverId": "server", "channelId": "playtest", "userId": "player", "characterId": "hero"}
    workspace = {
        "characters": [{"id": "hero", "ownerId": "player", "name": "Hero", "hp": 10, "maxHp": 10,
                        "image": portrait, "automationIds": ["action"], "spellIds": ["spell"],
                        "spellSlots": {"1": {"current": 2, "max": 2}}}],
        "automations": [{"id": "action", "data": {"_v": 2, "name": "Flash", "thumb": thumbnail,
                                                   "automation": []}}],
        "spells": [{"id": "spell", "data": {
            "name": "Spark", "level": 1, "school": "V", "casttime": "1 action", "range": "Self",
            "components": {"verbal": True}, "duration": "Instantaneous", "description": "", "automation": [],
        }}],
        "scripts": [
            {"id": "alias", "kind": "alias", "scope": "user", "ownerId": "player",
             "name": "sequence", "code": "multiline !echo from alias\n!echo final"},
            {"id": "snippet", "kind": "snippet", "scope": "user", "ownerId": "player",
             "name": "picture", "code": f"-thumb {image}"},
        ],
    }

    class ObservedRouter(Router):
        async def dispatch(self, ctx, text, depth=0):
            if text.startswith("!echo"):
                clock.append(text.strip())
            return await super().dispatch(ctx, text, depth)

    router = ObservedRouter()

    async def execute(text, faces=()):
        result = await router.execute({"text": text, "context": context, "workspace": deepcopy(workspace),
                                       "faces": faces})
        assert result["ok"], (text, result["messages"])
        return result["messages"]

    async def sleep(seconds):
        clock.append(seconds)

    router.progress = lambda ctx: clock.append("progress")
    with patch("router.sleep", sleep):
        await execute("!multiline !echo first\n\n!echo second\n!echo third")
        assert clock == ["!echo first", "progress", 1, "!echo second", "progress", 1, "!echo third"], clock
        clock.clear()
        await execute("!sequence")
        assert clock == ["!echo from alias", "progress", 1, "!echo final"], clock
        clock.clear()
        await execute("!multi echo single")
        assert clock == ["!echo single"], clock
        clock.clear()
        capped = await execute("!multi\n" + "\n".join(f"!echo {index}" for index in range(30)))
        assert len(capped) == 20 and clock.count(1) == 19, clock

    before = monotonic()
    await execute("!multiline !echo first\n!echo second")
    assert monotonic() - before >= 0.99

    # The browser receives each completed command before sleep. Nested aliases
    # and an error in the middle must not repeat or swallow another reply.
    batches = []

    async def before_next(seconds):
        assert seconds == 1
        assert len(batches) == len(pauses) + 1
        pauses.append(batches[-1]["messages"])

    pauses = []
    streamed = Router()
    with patch.object(bridge, "router", streamed), patch("router.sleep", before_next):
        bridge.install_progress(lambda data: batches.append(json.loads(data)))
        tail = json.loads(await bridge.dispatch("execute", json.dumps({
            "context": context, "workspace": workspace,
            "text": "!multi\n!sequence\n!echo\n!embed -title Done",
        })))
    assert not tail["ok"] and len(tail["messages"]) == 1
    assert tail["messages"][0]["embed"]["title"] == "Done"
    assert len(pauses) == 3 and all(len(messages) == 1 for messages in pauses)
    assert all(batch["channelId"] == "playtest" for batch in batches)
    assert pauses[0][0]["content"].endswith("from alias")
    assert pauses[1][0]["content"].endswith("final")
    assert "Enter a message" in pauses[2][0]["content"]

    def media(messages, field, url):
        message = next(entry for entry in messages if "embed" in entry)
        assert message["embed"][field]["url"] == url, message
        return message

    both = await execute(f'!embed -title "Artwork" -image "{image}" -thumb "{thumbnail}"')
    media(both, "image", image)
    media(both, "thumbnail", thumbnail)
    token = "https://token.otfbm.io/meta/hero"
    status = await execute(f'!embed -title "Save :white_check_mark:" -desc ":x:" -thumb "{token}"')
    card = media(status, "thumbnail", token)["embed"]
    assert "image" not in card and card["title"] == "Save :white_check_mark:" and card["description"] == ":x:"
    description = "- **Rope** :white_check_mark:\n  * Silk\n- Torch"
    steps = "1. Light the torch\n2. Explore"
    footer = "Round 1\n:white_check_mark: Ready\n\n:x: Waiting"
    for command in ("!embed", "!tembed"):
        message = await execute(f'{command} -desc "{description}" -f "Steps|{steps}|inline" -footer "{footer}"')
        assert message[0]["embed"]["description"] == description
        assert message[0]["embed"]["fields"][0]["value"] == steps
        assert message[0]["embed"]["footer"]["text"] == footer
    templated = await execute(f'!tembed -title "{{{{6*7}}}}" -image "{pixel}" -thumb "./fixtures/map.png"')
    assert media(templated, "image", pixel)["embed"]["title"] == "42"
    media(templated, "thumbnail", "./fixtures/map.png")
    assert "image" not in (await execute("!embed -title Empty -image"))[0]["embed"]

    media(await execute("!check athletics", [12]), "thumbnail", portrait)
    media(await execute("!check athletics picture", [12]), "thumbnail", image)
    media(await execute(f'!save dex -thumb "{pixel}"', [13]), "thumbnail", pixel)
    media(await execute("!a Flash"), "thumbnail", thumbnail)
    media(await execute(f'!cast Spark -thumb "{thumbnail}"'), "thumbnail", thumbnail)
    media(await execute(f'!g deathsave -thumb "{image}"', [11]), "thumbnail", image)
    media(await execute(f'!moncheck Rat perception -thumb "{thumbnail}"', [12]), "thumbnail", thumbnail)
    media(await execute(f'!monattack Rat Bite -thumb "{thumbnail}"', [10]), "thumbnail", thumbnail)

    await execute("!init begin")
    media(await execute("!init join -p 15 picture"), "thumbnail", image)
    await execute("!init next")
    media(await execute(f'!init save dex -thumb "{thumbnail}"', [12]), "thumbnail", thumbnail)
    media(await execute(f'!init a Flash -thumb "{thumbnail}"'), "thumbnail", thumbnail)
    media(await execute(f'!init cast Spark -thumb "{image}"'), "thumbnail", image)


if __name__ == "__main__":
    import asyncio
    asyncio.run(main())
