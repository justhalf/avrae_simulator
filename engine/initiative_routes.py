"""Local services for initiative paths selected by Disnake's command groups."""

from types import SimpleNamespace

from cogs5e.initiative import CombatNotFound, InitTracker
from cogs5e.models.errors import InvalidArgument
from command_extras import initiative_options, run_with_snippet_media
from initiative_parity import InitiativeParity
from srd import add_srd_monsters
from utils.argparser import argsplit


async def initiative(router, ctx, path, raw):
    """Apply encounter, selection and sheet adapters to an already resolved path."""
    if ctx.guild is None:
        raise InvalidArgument("Initiative commands are only available in server channels.")
    handlers = InitiativeParity(router)
    if path == "init begin":
        return await handlers.begin(ctx, raw)
    if path == "init" and not raw:
        return await InitTracker.init.callback(None, ctx)
    try:
        combat = await ctx.get_combat()
    except CombatNotFound:
        raise InvalidArgument("There is no initiative in this channel. Start one with `!init begin`.") from None
    command, _, operation = path.removeprefix("init ").partition(" ")
    if command in {"move", "reroll", "meta", "effect"}:
        await getattr(handlers, command)(ctx, combat, raw)
    elif command == "end":
        await handlers.end(ctx, combat)
    elif command == "join":
        await run_with_snippet_media(router, ctx, InitTracker.join.callback, SimpleNamespace(bot=ctx.bot), raw)
    elif command == "add":
        await handlers.add(ctx, raw)
    elif command == "madd":
        await add_srd_monsters(ctx, combat, raw)
    elif command.removeprefix("offturn") in {"attack", "cast", "check", "save"}:
        await handlers.action(ctx, combat, command, raw)
    elif command in {"note", "hp", "thp", "status", "remove"}:
        await handlers.selection_command(ctx, combat, command, operation, raw)
    elif command == "opt":
        args = argsplit(raw)
        if not args:
            raise InvalidArgument("Supply a combatant name.")
        await initiative_options(router, ctx, combat, args[0], args[1:])
    elif command == "re":
        await handlers.remove_effect(ctx, combat, raw)
    else:
        unknown = raw.split(maxsplit=1)[0] if path == "init" and raw else command
        raise InvalidArgument(f"Initiative subcommand `{unknown}` is unavailable in this simulator.")
