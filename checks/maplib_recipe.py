"""Exercise the bundled MapLib aliases, effect-linked markers and map previews."""
import hashlib
import json
from base64 import b64encode
from copy import deepcopy
from pathlib import Path
from urllib.parse import unquote, urlsplit

from router import Router


async def main():
    pack = json.loads(Path("/dist/fixtures/map-pack.json").read_text())
    modules = [s for s in pack["scripts"] if s["name"] in {"maplib", "maplib-board", "maplib-operations"}]
    assert len(modules) == 3 and all(s["kind"] == "gvar" for s in modules)
    aliases = [s for s in pack["scripts"] if s["kind"] == "alias"]
    assert {"map", "move", "go", "distance", "view", "se", "tokenimport"} <= {s["name"] for s in aliases}
    for script in modules:
        assert f'# Map API v{pack["version"]}.' in script["code"]
    for script in modules + aliases:
        assert hashlib.sha256(script["code"].encode()).hexdigest() == script["sourceSHA256"], script["name"]
    workspace = {"users": [{"id": "p", "name": "Player"}], "scripts": pack["scripts"]}
    context = {"serverId": "s", "channelId": "playtest", "userId": "p"}
    router = Router()

    async def run(command, *, ok=True):
        result = await router.execute({"context": context, "workspace": workspace, "text": command})
        assert result["ok"] is ok, (command, result["messages"])
        return result

    def map_embed(result):
        media = [m["embed"] for m in result["messages"] if m.get("embed", {}).get("image")]
        assert len(media) == 1, result["messages"]
        return media[0]

    def image(result):
        url = urlsplit(map_embed(result)["image"]["url"])
        assert url.hostname == "otfbm.io"
        return unquote(url.path).lower()

    def description(result):
        return map_embed(result)["description"]

    url = "https://example.com/hero.png"
    imported = await run(f"!tokenimport <{url}>")
    token_link = "https://token.otfbm.io/meta/" + b64encode(url.encode()).decode()
    assert token_link in imported["messages"][0]["content"]

    await run("!i begin")
    await run("!i add 1 Hero -p 10")
    await run('!map -t Hero -move C5 -attach Hero -object "D5:tr,r"')
    placed = await run('!map -t Hero -height 20 -addmarker "Illusion|H8|L|cyan" -object "B3C4:tr,r"')
    assert all(s in image(placed) for s in ("h8lc-illusion", "b3c4r$tr", "d5r$tr", "c5mr-hero"))
    saved = deepcopy(router.runtime.export())
    router = Router()
    router.runtime.load(saved)
    reopened = await run("!map -t Hero")
    assert "h8lc-illusion" not in image(reopened)
    assert "b3c4r$tr" in image(reopened)
    assert "20 ft." in repr(reopened["messages"])
    await run('!map -deleteobject "B3C4:tr,r"')
    after = await run("!map")
    assert "b3c4r$tr" not in image(after)
    assert "d5r$tr" in image(after)
    assert "c5mr-hero" in image(after)
    await run('!i add 1 "Oogie Boogie" -p 9')
    await run('!i effect "Oogie Boogie" "Mirror Image"')
    marked = await run('!map -addmarker "?Oogie|B6" -effect mir -t Oogie')
    assert "b6mw-oogie" in image(marked) and "%3f" not in image(marked)
    height = "Hero is currently 20 ft. above the ground."
    assert description(marked) == (
        "Added map marker ?Oogie at B6, linked to Mirror Image on Oogie Boogie.\n\n" + height
    ), description(marked)
    shown = await run("!map")
    assert "b6mw-oogie" in image(shown)
    assert description(shown) == height
    missing = await run('!map -removemarker Missing', ok=False)
    assert "No map marker named Missing." in repr(missing["messages"])
    assert "b6mw-oogie" in image(await run("!map"))
    removed = await run('!map -removemarker Oogie')
    assert description(removed) == "Removed map marker ?Oogie.\n\n" + height
    assert "b6mw-oogie" not in image(await run("!map"))
    await run('!map -addmarker "?Oogie|b6" -effect "Mirror Image" -t Oogie')
    await run('!i re "Oogie Boogie" "Mirror Image"')
    assert "b6mw-oogie" not in image(await run("!map"))

    cropped = await run("!view A1:F6")
    assert "/a1:6x6/" in image(cropped), image(cropped)
    assert description(cropped).endswith("\n\n" + height)
    assert "/a1:6x6/" in image(await run("!map"))
    await run('!uvar mapOverlays {"Beacon":"circle,10,r,{aim}"}')
    preview = await run("!se Beacon E5 -n -t Hero")
    assert "/*c10re5/" in image(preview), image(preview)
    assert description(preview) == "Previewing `Beacon` for this image.\n\n" + height
    assert "/*c10re5/" not in image(await run("!map"))
