"""Local equivalent of the native per-user monster usage history."""

from copy import deepcopy
from datetime import datetime, timezone
from time import time_ns

from disnake import Colour

from cogs5e.models.embeds import EmbedPaginator
from cogs5e.models.errors import InvalidArgument


def scope_key(ctx):
    return ctx.character_scope or ""


def stage_monster_add(ctx, monster):
    ctx.pending_monster_adds.append((str(monster.entity_id), monster.name, time_ns() // 1000))


def favorite_records(ctx):
    records = ctx.runtime.monster_usage.get(scope_key(ctx), {}).get(ctx.user_key, {})
    if not ctx.pending_monster_adds:
        return records
    records = records.copy()
    for key, name, added in ctx.pending_monster_adds:
        current = records.get(key)
        count = current["count"] + 1 if current else 1
        records[key] = {"name": name, "count": count, "last": max(current["last"], added) if current else added}
    return records


def finish_monster_adds(ctx, *, valid_dice):
    if ctx.pending_monster_adds and valid_dice:
        ctx.runtime.monster_usage.setdefault(scope_key(ctx), {})[ctx.user_key] = favorite_records(ctx)
    ctx.pending_monster_adds.clear()


def capture_monster_usage(ctx):
    return deepcopy(ctx.runtime.monster_usage.get(scope_key(ctx), {}))


def prepare_monster_usage(ctx, value):
    if not ctx.character_scope:
        return None
    # Legacy snapshots have no history. Do not inherit live usage.
    if value is None:
        return {}
    error = "This scenario has invalid monster usage history."
    if not isinstance(value, dict):
        raise InvalidArgument(error)
    for user, records in value.items():
        if not isinstance(user, str) or not isinstance(records, dict):
            raise InvalidArgument(error)
        for key, entry in records.items():
            if (not isinstance(key, str) or not key.isdecimal()
                    or not isinstance(entry, dict) or set(entry) != {"name", "count", "last"}
                    or not isinstance(entry["name"], str) or not 1 <= len(entry["name"]) <= 120
                    or type(entry["count"]) is not int or entry["count"] < 1
                    or type(entry["last"]) is not int or not 0 <= entry["last"] < 253402300799000000):
                raise InvalidArgument(error)
    return deepcopy(value)


async def show_monster_favorites(ctx):
    from gamedata.lookuputils import AUTOCOMPLETE_FAVORITES_LIMIT

    records = favorite_records(ctx)
    if not records:
        return await ctx.send("You haven't added any monsters to combat yet!")
    ranked = sorted(records.values(), key=lambda row: (-row["count"], -row["last"], row["name"].casefold()))
    ranked = ranked[:AUTOCOMPLETE_FAVORITES_LIMIT]
    pages = EmbedPaginator(colour=Colour.blurple())
    pages.add_title(f"{ctx.author.display_name[:200]}'s Favorite Monsters ({len(ranked)} total)")
    pages.add_field(name="Most Frequently Used")
    for index, row in enumerate(ranked, 1):
        # Use a readable UTC timestamp rather than Discord-only <t:...> markup.
        stamp = datetime.fromtimestamp(row["last"] // 1_000_000, timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
        pages.extend_field(f"`{index:>3}.` **{row['name']}** - {row['count']}x - {stamp}")
    await pages.send_to(ctx)
