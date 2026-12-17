"""Command help and coverage from the pinned upstream Avrae catalog."""

from functools import lru_cache
import json
from pathlib import Path
import re

import disnake

from cogs5e.models.embeds import EmbedPaginator


STATUS = {
    "implemented": "Implemented",
    "partial": "Partial",
    "missing": "Unavailable",
    "out_of_scope": "Out of scope",
}


def normalize(text):
    return " ".join(text.casefold().split())


@lru_cache(maxsize=1)
def command_inventory():
    filename = "command-coverage.json"
    packaged = Path(__file__).with_name(filename)
    source = Path(__file__).resolve().parent.parent / "dist" / "fixtures" / filename
    return json.loads((packaged if packaged.is_file() else source).read_text(encoding="utf-8"))


@lru_cache(maxsize=1)
def command_catalog():
    commands = command_inventory()["commands"]
    entries = {}
    for command in commands:
        kind = command["kind"]
        for name in command.get("invocations", ()):
            entries.setdefault((kind, normalize(name)), command)
    for command in commands:
        entries[command["kind"], normalize(command["path"])] = command
    return commands, entries


def local_invocation(ctx, command):
    name = command["path"]
    allowed = command.get("localInvocations", [])
    if allowed and name not in allowed:
        name = min(allowed, key=len)
    return ctx.prefix + name


async def send_command_index(ctx, commands, area=None):
    groups = {}
    for command in commands:
        if command["kind"] == "prefix" and not command.get("hidden") and " " not in command["path"]:
            if command["status"] == "out_of_scope" or area is None and command["status"] == "missing":
                continue
            if area is not None and command["area"] != area:
                continue
            groups.setdefault(command["area"], []).append(command)
    paginator = EmbedPaginator(colour=disnake.Colour.blurple())
    paginator.add_title(area or "Avrae Simulator commands")
    paginator.add_description(
        f"Use `{ctx.prefix}help <command>` for usage and `{ctx.prefix}help <category>` for a group. "
        "The Project tracker includes the full upstream command inventory."
    )
    for group, entries in sorted(groups.items()):
        paginator.add_field(group)
        for command in entries:
            detail = command["summary"].splitlines()[0] if command.get("summary") else ""
            if area:
                detail = f"{detail} ({STATUS[command['status']]})".strip()
            invocation = f"`{local_invocation(ctx, command)}`"
            paginator.extend_field(f"{invocation} · {detail}" if detail else invocation)
    await paginator.send_to(ctx)


async def send_command_help(ctx, topic):
    commands, entries = command_catalog()
    if not topic:
        await send_command_index(ctx, commands)
        return
    own_command = topic.startswith(ctx.prefix) and ("prefix", normalize(topic[len(ctx.prefix):])) in entries
    if topic.startswith("/") and not own_command:
        kind, prefix, invocation = "slash", "/", topic[1:]
    else:
        kind, prefix, invocation = "prefix", ctx.prefix, topic.removeprefix(ctx.prefix)
    name = normalize(invocation)
    command = entries.get((kind, name))
    if command is None:
        area = next((record["area"] for record in commands if name in
                     {normalize(record["area"]), normalize(record.get("cog", ""))}), None) if kind == "prefix" else None
        if area is not None:
            await send_command_index(ctx, commands, area)
            return
        parts = invocation.split()
        alias = ctx.script("alias", parts[0]) if kind == "prefix" and parts else None
        if alias is not None:
            description = alias.get("description") or "This alias is available in the Scripts tab."
            if alias.get("collection", "").startswith("MapLib "):
                description += f" Use `{ctx.prefix}{parts[0]} help` for MapLib usage."
            await ctx.send(embed=disnake.Embed(title=f"{ctx.prefix}{parts[0]}", description=description))
        else:
            parent = entries.get((kind, name.rsplit(" ", 1)[0])) if " " in name else None
            if parent is not None and parent.get("group"):
                await ctx.send(f"`{prefix}{parent['path']}` has no subcommand named `{name.rsplit(' ', 1)[1]}`.")
            else:
                await ctx.send(f"No help topic named `{topic}`. Use `{ctx.prefix}help` to browse commands.")
        return

    usage = command.get("signature") or command["path"]
    if command["path"] != name and usage.startswith(command["path"]):
        usage = f"{name}{usage[len(command['path']):]}"
    paginator = EmbedPaginator(colour=disnake.Colour.blurple())
    paginator.add_title(f"{prefix}{name}")
    paginator.add_field("Usage", f"`{prefix}{usage}`")
    documentation = command.get("help") or command.get("summary")
    if documentation:
        if prefix != "!" and kind == "prefix":
            documentation = re.sub(r"!(?=\w)", lambda _: prefix, documentation)
        paginator.add_field("Help", documentation)
    note = command.get("note")
    coverage = STATUS.get(command.get("status"), "Coverage unverified")
    paginator.add_field("Simulator", f"{coverage}. {note}" if note else coverage)
    if gaps := command.get("gaps"):
        paginator.add_field("Missing in the simulator", gaps)

    child_path = f"{command['path']} "
    children = [entry for entry in commands if entry["kind"] == kind and entry["path"].startswith(child_path)
                and " " not in entry["path"][len(child_path):] and not entry.get("hidden")]
    if children:
        paginator.add_field("Subcommands")
        for entry in children:
            summary = entry.get("summary")
            line = f"`{prefix}{name} {entry['path'][len(child_path):]}`"
            if entry["status"] in {"missing", "out_of_scope"}:
                line += f" ({STATUS[entry['status']]})"
            paginator.extend_field(f"{line} · {summary}" if summary else line)
    for embed in paginator.embeds:
        await ctx.send(embed=embed)
