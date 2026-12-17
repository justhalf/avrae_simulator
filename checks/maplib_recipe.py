"""Exercise the documented temporary map recipe with the actual bundled aliases."""
import hashlib
import json
from copy import deepcopy
from pathlib import Path
from urllib.parse import unquote, urlsplit

from router import Router


async def main():
    pack = json.loads(Path("/dist/fixtures/map-pack.json").read_text())
    modules = [s for s in pack["scripts"] if s["name"] in {"maplib", "maplib-board", "maplib-operations"}]
    assert len(modules) == 3 and all(s["kind"] == "gvar" for s in modules)
    for script in modules:
        assert f'# Map API v{pack["version"]}.' in script["code"]
        assert hashlib.sha256(script["code"].encode()).hexdigest() == script["sourceSHA256"]
    workspace = {"users": [{"id": "p", "name": "Player"}], "scripts": pack["scripts"]}
    context = {"serverId": "s", "channelId": "playtest", "userId": "p"}
    router = Router()

    async def run(command, *, ok=True):
        result = await router.execute({"context": context, "workspace": workspace, "text": command})
        assert result["ok"] is ok, (command, result["messages"])
        return result

    def image(result):
        media = [m["embed"]["image"]["url"] for m in result["messages"] if m.get("embed", {}).get("image")]
        assert len(media) == 1, result["messages"]
        assert urlsplit(media[0]).hostname == "otfbm.io"
        return unquote(urlsplit(media[0]).path).lower()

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
    await run('!i effect "Oogie Boogie" Mirror')
    marked = await run('!map -addmarker "?Oogie|b6" -effect Mirror -t Oogie')
    assert "b6mw-oogie" in image(marked) and "%3f" not in image(marked)
    assert "ambiguous" not in repr(marked["messages"]).lower()
    assert "b6mw-oogie" in image(await run("!map"))
    missing = await run('!map -removemarker Oogie', ok=False)
    assert "No map marker named Oogie." in repr(missing["messages"])
    assert "b6mw-oogie" in image(await run("!map"))
    await run('!map -removemarker "?Oogie"')
    assert "b6mw-oogie" not in image(await run("!map"))
    await run('!map -addmarker "?Oogie|b6" -effect Mirror -t Oogie')
    await run('!i re "Oogie Boogie" Mirror')
    assert "b6mw-oogie" not in image(await run("!map"))
