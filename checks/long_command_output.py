"""Long aliases link exact script records and preserve normal text outputs."""
from router import Router


async def main():
    router = Router()
    gvar = "7777457b-c41c-46bc-a9fe-ba6d4e94308e"
    text = "first line " + ("é snow 雪; fenced: ```x```\n" * 110) + "last line"
    character = {"id": "a", "ownerId": "owner", "name": "Sheet", "cvars": {"long_text": text}}
    script = {"id": "alias1", "kind": "alias", "scope": "personal", "ownerId": "owner",
              "name": "sample", "code": f"echo {text}"}
    server = {"id": "alias2", "kind": "alias", "scope": "server", "serverId": "s",
              "name": "sample", "code": f"echo server {text}"}
    snippet = {"id": "snippet1", "kind": "snippet", "scope": "personal", "ownerId": "owner",
               "name": "extra", "code": f'-phrase "{text}"'}
    variable = {"id": gvar, "address": gvar, "name": gvar, "kind": "gvar", "ownerId": "owner", "code": text}
    workspace = {"users": [{"id": "owner", "name": "Owner", "serverRoles": {"s": "dragonspeaker"}}],
                 "characters": [character], "scripts": [script, server, snippet, variable]}
    ctx = {"channelId": "ch", "serverId": "s", "userId": "owner", "characterId": "a"}

    async def execute(command, **context):
        result = await router.execute({"text": command, "workspace": workspace, "context": {**ctx, **context}})
        assert result["ok"], result["messages"]
        return result

    async def out(command, **context):
        return (await execute(command, **context))["messages"]

    personal_output = await out("!alias sample")
    server_output = await out("!servalias sample")
    assert personal_output == [{"content": "**sample**:\nThis output is too long to display inline.",
                                "textAttachment": {"scriptId": "alias1"}}]
    assert server_output == [{"content": "**sample**:\nThis output is too long to display inline.",
                              "textAttachment": {"scriptId": "alias2"}}]
    assert await out("!alias sample", userId="other") == server_output

    workspace["scripts"].append({**script, "id": "oversized", "name": "huge", "code": "echo " + "x" * (256 * 1024)})
    assert await out("!alias huge") == [{"content": "**huge**:\nThis output is too long to display inline.",
                                        "textAttachment": {"scriptId": "oversized"}}]

    copied = await execute(f"!alias sample echo copied {text}", channelId="copy", characterScope="copy")
    assert copied["messages"][0]["textAttachment"] == {"scenarioAlias": f"!alias sample echo copied {text}"}
    assert "scriptUpdates" not in copied and await out("!alias sample") == personal_output

    added = await execute(f"!alias drafted echo {text}")
    personal_id = added["scriptUpdates"][0]["id"]
    assert added["messages"][0]["textAttachment"]["scriptId"] == personal_id
    served = await execute("!alias serve drafted")
    served_id = served["scriptUpdates"][0]["id"]
    assert served_id != personal_id and served["messages"][0]["textAttachment"]["scriptId"] == served_id

    for command, expected in [
        ("!snippet extra", f'!snippet extra -phrase "{text}"'), ("!cvar long_text", text),
        (f"!uvar long_text {text}", text), ("!uvar long_text", text), (f"!svar long_text {text}", text),
        ("!svar long_text", text), (f"!gvar {gvar}", text),
    ]:
        messages = await out(command)
        assert len(messages) == 1 and messages[0].get("textAttachment") == {"text": expected}, (command[:50], str(messages)[:300])
        assert "too long" in messages[0]["content"], messages[0]
    short = await out("!uvar short_text short")
    assert short == [{"content": "User variable `short_text` set to:\n```\nshort\n```"}], short
    await execute("!alias tiny echo short")
    assert await out("!alias tiny") == [{"content": "**tiny**:\n```py\n!alias tiny echo short\n```"}]
