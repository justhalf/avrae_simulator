"""Server prefixes confirm and persist without affecting DMs or scenario siblings."""

import json
from bridge import dispatch, router


async def main():
    context = {"serverId": "s", "channelId": "table", "userId": "owner"}
    sibling = {**context, "channelId": "sibling"}
    other = {**context, "serverId": "other", "channelId": "elsewhere"}
    dm = {"channelId": "dm:owner", "userId": "owner"}
    scenario = {**context, "channelId": "copy", "characterScope": "copy"}
    users = [
        {"id": "owner", "serverRoles": {"s": "dragonspeaker", "other": "dragonspeaker"}},
        {"id": "player"},
    ]
    workspace = {"users": users, "scripts": [
        {"id": "a", "kind": "alias", "name": "greet", "scope": "personal", "ownerId": "owner",
         "code": "!echo hello"},
    ]}

    async def engine(op, channel=context, **args):
        return json.loads(await dispatch(op, json.dumps({"context": channel, "workspace": workspace, **args})))

    async def run(text, channel=context):
        return await engine("execute", channel, text=text, faces=[])

    def content(reply):
        return str(reply["messages"])

    assert "current prefix" in content(await run("!prefix"))
    old = (await engine("snapshot", scenario=True))["snapshot"]
    assert old["serverSettings"]["command_prefix"] == "!"
    assert "Dragonspeaker" in content(await run("!prefix ?", {**context, "userId": "player"}))
    assert "server channel" in content(await run("!prefix ?", dm))
    assert "selection" not in await run('!prefix "with space"')
    prompt = await run("!prefix /")
    assert prompt["selection"] and "Discord slash" in content(prompt)
    canceled = await run("no")
    assert "cancel" in content(canceled).lower()
    assert "current prefix is: `!`" in content(await run("!prefix"))

    await run("!prefix /")
    assert "Prefix set to `/`" in content(await run("yes"))
    assert "'title': '/prefix'" in content(await run("/help /prefix"))
    await run("/prefix ~")
    confirmed = await run("yes")
    assert "Prefix set to `~`" in content(confirmed)
    assert not (await run("!ping"))["messages"]
    assert "current prefix is: `~`" in content(await run("~prefix", sibling))
    assert "current prefix is: `!`" in content(await run("!prefix", other))
    assert "hello" in content(await run("~greet"))
    assert "literal ! mark" in content(await run("~echo literal ! mark"))
    assert "second line" in content(await run("~multiline\n~echo first line\n~echo second line"))
    assert (await run("!ping", dm))["messages"]

    stale_prefix = await run("~prefix ?", sibling)
    assert stale_prefix["selection"]
    await run("~prefix +")
    assert "Prefix set to `+`" in content(await run("yes"))
    assert "again" in content(await run("yes", sibling))
    await run("+prefix ~")
    assert "Prefix set to `~`" in content(await run("yes"))

    stale = await run("~prefix ?")
    assert stale["selection"]
    workspace["users"] = [{"id": "owner"}, {"id": "player"}]
    refused = await run("yes")
    assert "again" in content(refused) and "Prefix set" not in content(refused)
    workspace["users"] = users

    invalid = {**old, "serverSettings": {**old["serverSettings"], "command_prefix": "x y"}}
    try:
        await engine("restore", scenario, snapshot=invalid)
    except Exception as error:
        assert "invalid server settings" in str(error)
    else:
        raise AssertionError("Accepted an invalid scenario prefix.")
    restored = await engine("restore", scenario, snapshot=old)
    assert restored["ok"]
    assert "current prefix is: `!`" in content(await run("!prefix", scenario))
    await run("!prefix ?", scenario)
    assert "Prefix set to `?`" in content(await run("yes", scenario))
    assert "current prefix is: `?`" in content(await run("?prefix", scenario))
    assert "current prefix is: `~`" in content(await run("~prefix"))
    assert "current prefix is: `!`" in content(await run("!prefix", {**scenario, "channelId": "legacy", "characterScope": "legacy"}))

    saved = router.runtime.export()
    await engine("loadRuntime", runtime=saved)
    assert "current prefix is: `~`" in content(await run("~prefix"))
    assert "current prefix is: `?`" in content(await run("?prefix", scenario))
    await run("@Avrae prefix !")
    assert "Prefix set to `!`" in content(await run("yes"))
    assert (await run("!ping"))["messages"]
