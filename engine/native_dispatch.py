"""Disnake text command dispatch, without a Discord connection or background listeners."""

import asyncio
import re
from types import SimpleNamespace
from unittest.mock import patch

import disnake
from disnake.ext import commands

from cogs5e.charGen import CharGenerator
from cogs5e.dice import Dice
from cogs5e.gametrack import GameTrack
from cogs5e.homebrew import Homebrew
from cogs5e.initiative import CombatNotFound, InitTracker
from cogs5e.models.errors import InvalidArgument
from cogs5e.pbpUtils import PBPUtils
from cogsmisc.customization import Customization
from cogsmisc.stats import Stats
from command_help import command_inventory
from embed_media import add_media
from initiative_parity import initiative_transport
from localstate import discard
from utils.argparser import argparse


# Additional Playtest spellings. Avrae's own spellings come from its command definitions.
EXTRA_ALIASES = {
    "help": ["?"], "multiline": ["multi"], "spellbook remove": ["delete"],
    "init list": ["l"], "init prev": ["p"], "init skipround": ["skip"],
    "init madd": ["monsteradd"], "init re": ["remove_effect"],
}


def message_prefix(local, text):
    mention = re.match(r"@Avrae(?:#6944)?(?=\s|$)", text, re.I)
    return mention.group() if mention else local.prefix


def _prefix(bot, message):
    return message_prefix(message.local, message.content)


class PlaytestContext(commands.Context):
    """One Disnake invocation, sharing only the playtest state with nested calls."""

    error = None
    ok = True

    @property
    def local(self):
        return self.message.local

    async def get_combat(self):
        return await self.local.get_combat()

    async def get_server_settings(self):
        return await self.local.get_server_settings()

    async def send(self, *args, **kwargs):
        sent = await self.local.send(*args, **kwargs)
        if self.command.name == "embed" and kwargs.get("embed") is not None:
            # The browser can also resolve relative URLs, including the showcase icon.
            add_media(self.local.messages[-1], argparse(self.kwargs["args"]), include_image=True)
        return sent


def _supported_commands():
    """Read actual command declarations without starting cog_load or Discord listeners."""
    sources = {}
    for cog in (PBPUtils, Dice, CharGenerator, Customization, InitTracker, GameTrack, Homebrew, Stats):
        for cmd in cog.__cog_commands__:
            if cmd.parent is not None:
                continue
            sources[cmd.qualified_name] = cmd
            if isinstance(cmd, commands.Group):
                sources.update((child.qualified_name, child) for child in cmd.walk_commands())

    for entry in command_inventory()["commands"]:
        if entry["kind"] != "prefix" or entry["status"] not in {"implemented", "partial"}:
            continue
        path = entry["path"]
        original = sources.get(path)
        if original is not None:
            yield path, original.aliases, isinstance(original, commands.Group)
        elif entry["cog"] in {"Core", "SheetManager", "Lookup", "Tutorials"}:
            # These cogs import native system, Google Sheets, or image libraries,
            # or use a dynamic HelpCommand. Use the pinned Disnake registry export.
            yield path, entry["aliases"], entry["group"]
        else:
            raise RuntimeError(f"Missing bundled Avrae command: {path}")
    for parent in ("servalias", "servsnippet"):
        yield parent + " deleteall", ["removeall"], False


def _adapter(handler):
    # Disnake consumes all group names and aliases before collecting the remaining
    # text. Keep quoting intact for Avrae's snippets, flags and expression parsers.
    async def invoke(request, *, raw=""):
        result = await handler(request, raw)
        request.ok = result is not False and not request.local.replay_stop
    return invoke


def _count(request):
    local = request.local
    local.runtime.command_counts[local.conversation][request.command.qualified_name] += 1
    return True


def _raise_error(request):
    error = request.error
    name = request.command.qualified_name
    cause = getattr(error, "original", error)
    prefix = request.local.prefix
    if isinstance(cause, CombatNotFound):
        raise InvalidArgument("There is no initiative in this channel. Start one with `!init begin`.")
    if isinstance(cause, commands.NoPrivateMessage):
        raise InvalidArgument("Initiative commands are only available in server channels.")
    if name == "pythag" and isinstance(cause, (commands.UserInputError, ValueError, OverflowError)):
        raise InvalidArgument(f"Enter two integers after `{prefix}pythag` (for example, `3 4`).")
    if name == "rollstats" and isinstance(error, commands.TooManyArguments):
        raise InvalidArgument(f"Use `{prefix}rollstats` without arguments.")
    if name == "echo" and isinstance(error, commands.MissingRequiredArgument):
        raise InvalidArgument(f"Enter a message after `{prefix}echo`.")
    if name in {"multiroll", "iterroll"} and isinstance(error, commands.UserInputError):
        if isinstance(error, commands.MissingRequiredArgument):
            raise InvalidArgument("Provide the number of iterations and a dice expression.")
        if request.current_parameter.name == "dc":
            raise InvalidArgument("The difficulty class must be a whole number.")
        raise InvalidArgument("The number of iterations must be a whole number.")
    raise cause


class PlaytestBot(commands.Bot):
    """A command registry per worker. Never connects, logs in or syncs slash commands."""

    def __init__(self, adapters):
        # Pyodide's WebLoop lacks set_debug, which Disnake calls during construction.
        loop = asyncio.get_event_loop()
        with patch.object(loop, "set_debug", lambda _enabled: None):
            super().__init__(command_prefix=_prefix, strip_after_prefix=True, case_insensitive=True,
                             intents=disnake.Intents(message_content=True), help_command=None,
                             command_sync_flags=commands.CommandSyncFlags.none(), loop=loop)
        self._connection.user = SimpleNamespace(id=0, name="Avrae", bot=True)
        self.mdb = SimpleNamespace(random_stats=SimpleNamespace(update_one=discard))
        self.add_check(_count)
        # Bind only callbacks that can run unchanged. The other commands use local
        # storage, selections, transcript delivery or replay-aware adapters.
        original = {}
        direct = {"roll", "2", "multiroll", "iterroll", "echo", "br", "pythag", "embed", "rollstats",
                  "init next", "init prev", "init list", "init skipround", "init attack list"}
        for cog in (Dice(self), PBPUtils(self), CharGenerator(self), InitTracker(self)):
            for command in cog.walk_commands():
                if command.qualified_name in direct:
                    command.cog = cog
                    original[command.qualified_name] = command
        original["rollstats"].ignore_extra = False
        # Playtest permits an empty embed as a starting point for formatting tests.
        embed_params = original["embed"].params
        embed_params["args"] = embed_params["args"].replace(default="")

        for path, aliases, group in sorted(_supported_commands(), key=lambda row: row[0].count(" ")):
            parent, _, name = path.rpartition(" ")
            # 'I'/'i' and 'HP'/'hp' are distinct upstream but equivalent in Playtest.
            names = dict.fromkeys(a.casefold() for a in [*aliases, *EXTRA_ALIASES.get(path, ())])
            names.pop(name.casefold(), None)
            if path in original:
                command = original[path]
                command.aliases = list(names)
            else:
                callback = _adapter(adapters[path.split()[0]])
                kw = dict(name=name, aliases=list(names))
                command = (commands.Group(callback, **kw, invoke_without_command=True, case_insensitive=True)
                           if group else commands.Command(callback, **kw))
            target = self.get_command(parent) if parent else self
            target.add_command(command)

    def dispatch(self, event, *args, **kwargs):
        # Command errors must reach this invocation's Chooser synchronously. No
        # Discord event loop, telemetry, or shared error slot across paused calls.
        if event == "command_error":
            request, error = args
            request.error = error

    async def process_local(self, local, text, depth, fallback):
        message = SimpleNamespace(content=text, local=local, author=local.author, guild=local.guild,
                                  channel=local.channel, id=local.message.id, delete=local.message.delete,
                                  _state=self._connection)
        request = await self.get_context(message, cls=PlaytestContext)
        if not request.invoked_with:
            return True
        request.depth = depth
        previous = local.invoked_with
        local.invoked_with = request.invoked_with
        try:
            # Avrae's on_message gives built-ins priority over user/server aliases.
            if not request.valid:
                return await fallback(local, request.invoked_with, request.view.read_rest().lstrip(), depth)
            if request.command.name == "init":
                with initiative_transport(local):
                    await self.invoke(request)
            else:
                await self.invoke(request)
            if request.error is not None:
                _raise_error(request)
            return request.ok and not request.command_failed
        finally:
            local.invoked_with = previous
