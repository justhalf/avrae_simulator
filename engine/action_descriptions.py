"""Build action catalog descriptions with the same renderer as Avrae's action list."""

from cogs5e.models.errors import AvraeException
from localstate import attack_from, character_from, records


def describe_actions(payload, router):
    workspace = payload.get("workspace", {})
    specs = records(workspace, "characters")
    catalog = records(workspace, "automations")
    active_id = payload.get("characterId")
    context_data = payload.get("context", {})
    spec = specs.get(active_id)
    context = None
    if spec is not None and ("ownerId" not in spec or spec["ownerId"] == context_data.get("userId")):
        context = router.context({"workspace": workspace, "context": {**context_data, "characterId": active_id}})
    neutral = None
    casters = {}
    result = {}
    for action_id in payload.get("ids", [])[:1000]:
        source = catalog.get(action_id)
        if source is None:
            continue
        try:
            if context is None:
                neutral = neutral or character_from({"id": "preview", "name": "Preview"}, {}, {}, "0")
                caster = neutral
            else:
                if active_id not in casters:
                    casters[active_id] = router.runtime.character(active_id, context)
                caster = casters[active_id]
            attack = attack_from(source["data"])
            description = attack.build_str(caster).removeprefix(f"**{attack.name}**: ")
            result[action_id] = {"text": description}
        except (AvraeException, TypeError, ValueError, KeyError) as error:
            result[action_id] = {"text": source["data"].get("list_display_override") or "", "error": str(error)}
    return {"descriptions": result, "character": spec["name"] if context is not None else None}
