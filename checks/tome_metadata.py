"""Named local tome cards use collection metadata, not any spell's metadata."""
from router import Router


async def main():
    router = Router()
    workspace = {"spells": [
        {"id": "one", "tomeName": "Moon Road", "data": {"name": "Moon Thread"}},
        {"id": "two", "tomeName": "Sun Road", "data": {"name": "Solar Thread"}},
        {"id": "three", "data": {"name": "Shared Thread"}},
    ], "spellTomeDetails": {
        "moon road": {"description": "Night spells.", "image": "https://images.example.org/moon.png"},
        "sun road": {"description": "Day spells."},
    }}
    live = {"serverId": "s", "channelId": "c", "userId": "mark"}
    guest = {**live, "userId": "alicia"}
    copy = {**live, "channelId": "copy", "characterScope": "copy"}

    async def call(text, ctx=live):
        result = await router.execute({"workspace": workspace, "context": ctx, "text": text, "faces": []})
        assert result["ok"], result["messages"]
        return result

    moon = (await call('!tome "moon road"'))["messages"][0]["embed"]
    assert moon["title"] == "Moon Road" and moon["description"] == "Night spells."
    assert moon["thumbnail"]["url"] == "https://images.example.org/moon.png"
    assert moon["fields"][0]["value"] == "Moon Thread"
    assert "No active local tome" in (await call("!tome", guest))["messages"][0]["content"]
    sun = (await call('!tome "Sun Road"', copy))["messages"][0]["embed"]
    assert sun["description"] == "Day spells." and "thumbnail" not in sun
    saved = await call("!tome")
    router = Router()
    router.runtime.load(saved["runtime"])
    assert (await call("!tome"))["messages"][0]["embed"] == moon
    assert (await call("!tome", copy))["messages"][0]["embed"] == sun
    workspace.pop("spellTomeDetails")
    fallback = (await call("!tome"))["messages"][0]["embed"]
    assert "thumbnail" not in fallback and fallback["fields"] == moon["fields"]
    assert "Shared and SRD spells stay available" in fallback["description"]
