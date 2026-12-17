"""Prepare automation counter setup and reconcile sheet edits with live counters."""

from copy import deepcopy

from disnake.ext.commands import ArgumentParsingError, BadArgument

from cogs5e.models.errors import InvalidArgument
from cogs5e.models.sheet.player import CustomCounter
from utils.argparser import argparse


NATIVE_FIELDS = {
    "name": "name", "value": "value", "min": "minv", "max": "maxv", "reset": "reset",
    "resetTo": "reset_to", "resetBy": "reset_by", "displayType": "display_type", "title": "title", "desc": "desc",
}


def counter_key(name):
    return str(name or "").strip().casefold()


def counter_groups(rows, name):
    groups = {}
    for row in rows:
        if key := counter_key(name(row)):
            groups.setdefault(key, []).append(row)
    return groups


def counter_label(counter):
    maximum = f"/{counter.max}" if counter.max is not None else ""
    title = f" · {counter.title}" if counter.title and counter.title != counter.name else ""
    return f"{counter.name} · {counter.value}{maximum}{title}"


def profile_counter(native):
    return {field: native.get(native_name) for field, native_name in NATIVE_FIELDS.items()}


def profile_counters(spec):
    if "counters" in spec:
        return spec["counters"] or []
    return [profile_counter(native) for native in (spec.get("native") or {}).get("consumables", []) or []]


def counter_from_flags(character, name, flags):
    args = argparse(flags)
    return CustomCounter.new(
        character, name, minv=args.last("min"), maxv=args.last("max"), reset=args.last("reset"),
        display_type=args.last("type"), reset_to=args.last("resetto"), reset_by=args.last("resetby"),
        initial_value=args.last("value"), title=args.last("title"), desc=args.last("desc"),
    )


def counter_from_profile(character, item):
    reset = item.get("reset") or None
    # The saved-sheet model recognizes HP/manual resets, but the native chat
    # constructor accepts only its public short/long/none reset arguments.
    # Reuse its reset and expression validation before restoring the sheet mode.
    counter = CustomCounter.new(
        character, str(item["name"]), minv=_expression(item.get("min")), maxv=_expression(item.get("max")),
        reset="long" if reset in ("hp", "reset") else reset, display_type=item.get("displayType") or None,
        reset_to=_expression(item.get("resetTo")), reset_by=_expression(item.get("resetBy")),
        initial_value=_expression(item.get("value", 0)), title=item.get("title"), desc=item.get("desc"),
    )
    counter.reset_on = reset
    return counter


def prepare_automation_counters(payload, build_character):
    """Validate and append missing setup rows without mutating saved or playtest state."""
    spec = payload.get("character")
    setups = payload.get("setups")
    if not isinstance(spec, dict) or not isinstance(setups, list):
        raise InvalidArgument("Counter setup needs a character and a list of counter settings.")

    counters = deepcopy(profile_counters(spec))
    names = {counter_key(counter.get("name")) for counter in counters}
    isolated = None
    created = []
    for setup in setups:
        if not isinstance(setup, dict) or not isinstance(setup.get("name"), str) or not setup["name"].strip():
            raise InvalidArgument("Each automation counter setup needs its exact counter name.")
        name = setup["name"]
        key = counter_key(name)
        if key in names:
            continue
        flags = setup.get("args")
        if flags is None:
            flags = ""
        if not isinstance(flags, str):
            raise InvalidArgument(f"Counter setup arguments for {name!r} must be text.")
        if isolated is None:
            draft = {**spec, "id": spec.get("id") or "counter-preview"}
            isolated = build_character(draft, {}, {}, spec.get("ownerId") or "local")
        try:
            counter = counter_from_flags(isolated, name, flags)
        except (ArgumentParsingError, BadArgument, InvalidArgument) as error:
            raise InvalidArgument(f"Could not create counter {name!r}: {error}") from error
        counters.append(profile_counter(counter.to_dict()))
        created.append(counter.name)
        names.add(key)
    return {"counters": counters, "created": created}


def _expression(value):
    return str(value) if value is not None and value != "" else None


def _sheet_value(row):
    return _expression(row.get("value", 0))


def _sheet_fields(row):
    return (str(row.get("name", "")).strip(), _sheet_value(row),
            *(_expression(row.get(key)) for key in ("min", "max", "resetTo", "resetBy")),
            *(row.get(key) or None for key in ("reset", "displayType", "title", "desc")))


def current_counter_values(character):
    return {counter: counter.value for counter in character.consumables}


def counter_matches(ctx, character, keys):
    live = [counter for counter in character.consumables if counter_key(counter.name) in keys]
    saved = [row["name"] for row in ctx.authored_counters(character.upstream) if counter_key(row.get("name")) in keys]
    return live, saved


async def replace_counters(ctx, character, keys, name, replacement=None, *, overwrite=False, preserve_metadata=False):
    live, saved = counter_matches(ctx, character, keys)
    remaining = [counter for counter in character.consumables if counter not in live]
    if replacement is not None:
        index = character.consumables.index(live[0]) if live else len(remaining)
        remaining.insert(index, replacement)
    character.consumables = remaining
    await character.commit(ctx)
    if saved or replacement is not None:
        ctx.stage_sheet_counter_definition(
            saved[0] if saved else name, replacement, character_id=character.upstream,
            overwrite_names=saved if overwrite else None, preserve_metadata=preserve_metadata and not overwrite,
        )


async def confirm_counter_override(ctx, live, saved, change, **choice):
    labels = [counter_label(counter) for counter in live]
    names = {counter.name for counter in live}
    labels.extend(f"{name} (saved sheet)" for name in saved if name not in names)
    details = "\n".join(f"- {label}" for label in labels)
    return await ctx.confirm(f"{change}\nMatching counters in Playtest and Characters:\n{details}", **choice)


def stage_script_counter_definitions(ctx, character, before):
    """Mirror actual definition changes without importing unrelated runtime-only counters."""
    old = counter_groups(before, lambda row: row["name"])
    live = counter_groups(character.consumables, lambda counter: counter.name)
    character_id = character.upstream
    authored = counter_groups(ctx.authored_counters(character_id), lambda row: row.get("name"))
    for key in dict.fromkeys([*old, *live]):
        earlier, current, saved = old.get(key, []), live.get(key, []), authored.get(key, [])
        if max(len(earlier), len(current), len(saved)) > 1:
            continue
        if not current:
            if earlier and saved:
                ctx.stage_sheet_counter_definition(saved[0]["name"], character_id=character_id)
        elif not earlier:
            if not saved:
                ctx.stage_sheet_counter_definition(current[0].name, current[0], character_id=character_id)
        elif saved:
            result = current[0].to_dict()
            if any(earlier[0].get(field) != result.get(field) for field in NATIVE_FIELDS.values() if field != "value"):
                ctx.stage_sheet_counter_definition(saved[0]["name"], current[0], preserve_metadata=True,
                                                   character_id=character_id)


def merge_runtime_counters(character, prior, spec, saved):
    """Keep live resources unless a specific sheet row has replaced or removed them."""
    old_rows = counter_groups(profile_counters(prior), lambda row: row.get("name"))
    new_rows = counter_groups(profile_counters(spec), lambda row: row.get("name"))
    live_rows = counter_groups(saved, lambda row: row.get("name"))
    seeded = counter_groups(character.consumables, lambda counter: counter.name)
    retained = []
    for name, rows in new_rows.items():
        previous = old_rows.get(name, [])
        live = live_rows.get(name, [])
        if (not previous and live) or list(map(_sheet_fields, previous)) == list(map(_sheet_fields, rows)):
            retained.extend(CustomCounter.from_dict(character, deepcopy(row)) for row in live)
            # A deletion in playtest stays deleted until that sheet row is edited.
            continue
        counters = seeded.get(name, [])
        if (len(previous) == len(live) == len(rows) == len(counters) == 1
                and _sheet_value(previous[0]) == _sheet_value(rows[0])):
            counters[0].set(live[0]["value"])
        retained.extend(counters)
    for name, rows in live_rows.items():
        if name not in old_rows and name not in new_rows:
            retained.extend(CustomCounter.from_dict(character, deepcopy(row)) for row in rows)
    return retained
