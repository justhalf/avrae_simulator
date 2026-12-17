"""JSON boundary between the browser worker and the pinned Python runtime."""

import json
from collections.abc import Mapping

import yaml

from cogs5e.models.errors import InvalidArgument
from action_descriptions import describe_actions
from counter_setup import prepare_automation_counters
from command_help import command_inventory
from localstate import attack_from, character_from, spell_from
from local_tomes import tomes
from monster_favorites import capture_monster_usage, prepare_monster_usage, scope_key
from router import Router

router = Router()


def install_progress(post):
    """Flush completed commands before the next multiline delay, including resumed choices."""
    def flush(ctx):
        post(json.dumps({"channelId": ctx.channel_key, "messages": ctx.messages}, ensure_ascii=False))
        ctx.messages.clear()

    router.progress = flush


def validate(payload):
    text = payload.get("text", "")
    if len(text) > 1_000_000:
        raise InvalidArgument("The import file exceeds one million characters.")
    try:
        data = yaml.safe_load(text) if payload.get("format") == "yaml" else json.loads(text)
    except (json.JSONDecodeError, yaml.YAMLError) as error:
        raise InvalidArgument(f"Could not read this import: {error}") from error
    spell = payload.get("kind") == "spell"
    entries = data.get("spells" if spell else "attacks", data) if isinstance(data, Mapping) else data
    for index, entry in enumerate(entries if isinstance(entries, list) else [entries], 1):
        try:
            (spell_from if spell else attack_from)(entry)
        except KeyError as error:
            raise InvalidArgument(f"Entry {index} is missing a required field or uses an unknown node: {error}.") from error
        except (TypeError, ValueError) as error:
            raise InvalidArgument(f"Entry {index} has an invalid value: {error}.") from error
    return {"data": entries, "warnings": []}


async def dispatch(op, payload_json):
    payload = json.loads(payload_json)
    if op == "execute":
        result = await router.execute(payload)
    elif op == "interact":
        result = await router.interact(payload)
    elif op == "editCombatant":
        result = router.edit(payload)
    elif op == "inspect":
        result = router.result(router.context(payload))
    elif op == "snapshot":
        ctx = router.context(payload)
        snapshot = router.runtime.snapshot(ctx)
        if payload.get("scenario") is True:
            snapshot = {**(snapshot or {"schema": 1, "combat": None}),
                        "tomeState": tomes(ctx).capture(),
                        "serverSettings": ctx.capture_server_settings(), "monsterUsage": capture_monster_usage(ctx)}
        result = {"snapshot": snapshot, **router.result(ctx)}
    elif op == "restore":
        ctx = router.context(payload)
        snapshot = payload.get("snapshot")
        metadata = snapshot if isinstance(snapshot, dict) else {}
        tome_state = tomes(ctx).prepare_restore(metadata.get("tomeState"))
        settings = ctx.prepare_server_settings_restore(metadata.get("serverSettings"))
        favorites = prepare_monster_usage(ctx, metadata.get("monsterUsage"))
        router.runtime.restore(ctx, snapshot)
        if favorites is not None:
            ctx.runtime.monster_usage[scope_key(ctx)] = favorites
        tomes(ctx).restore(tome_state)
        if settings is not None:
            ctx.runtime.scenario_server_settings[ctx.scenario_server_key] = settings
        result = router.result(ctx)
    elif op == "loadRuntime":
        router.chooser.cancel_all()
        router.runtime.load(payload.get("runtime"))
        result = {"loaded": True}
    elif op == "purgePlaytest":
        scope = [payload.get(field, []) for field in ("channelIds", "serverIds", "characterScopes")]
        if any(not isinstance(ids, list) or any(not isinstance(id_, str) for id_ in ids) for ids in scope):
            raise InvalidArgument("Playtest cleanup expects lists of local IDs.")
        matches = router.runtime.purge_playtest(*(set(ids) for ids in scope))
        router.chooser.cancel_conversations(matches)
        result = {"runtime": router.runtime.export()}
    elif op == "validate":
        result = validate(payload)
    elif op == "describeActions":
        result = describe_actions(payload, router)
    elif op == "prepareAutomationCounters":
        result = prepare_automation_counters(payload, character_from)
    else:
        raise InvalidArgument(f"Unknown worker operation {op!r}.")
    return json.dumps(result, ensure_ascii=False)
