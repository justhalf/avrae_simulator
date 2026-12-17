"""Suspend one local Avrae invocation while its author selects a match."""

import asyncio
import hashlib
import json
from collections import deque
from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass
from collections.abc import Callable
from time import monotonic
from uuid import uuid4

import d20.expression

from cogs5e.models.errors import InvalidArgument
from engine import DiceMismatch
from local_tomes import tomes
from utils.functions import get_positivity
from utils.selection.constants import CHOICES_PER_PAGE, ENABLE_BUTTON_SELECTION_DEFAULT, SELECTION_TIMEOUT


_dice = ContextVar("avrae_local_dice", default=None)
_invocation = ContextVar("avrae_local_invocation", default=None)
_original_random = d20.expression.random


class _LocalRandom:
    """Let paused and subsequent commands use distinct scripted dice."""

    def randrange(self, *args, **kwargs):
        return (_dice.get() or _original_random).randrange(*args, **kwargs)

    def __getattr__(self, name):
        return getattr(_original_random, name)


d20.expression.random = _LocalRandom()


@contextmanager
def dice_scope(dice):
    token = _dice.set(dice)
    try:
        yield
    finally:
        _dice.reset(token)


def _key(ctx):
    return ctx.conversation, ctx.user_key


def _guard(ctx):
    combat = ctx.combat
    character_id = ctx.local.get("characterId")
    cache = ctx.runtime.characters
    active = cache.get(ctx.runtime.character_key(character_id, ctx)) if character_id else None
    # Turn, effects, stats and resources can all affect the paused operation.
    values = {
        "scope": ctx.character_scope,
        "character": [id(active), active.to_dict()] if active else None,
        "character_id": character_id,
        "combat": [id(combat), ctx.runtime.snapshot(ctx)] if combat else None,
        "characters": ctx.workspace.get("characters"),
        "automations": ctx.workspace.get("automations"),
        "spells": ctx.workspace.get("spells"),
        "users": ctx.workspace.get("users"),
        "scripts": ctx.workspace.get("scripts"),
        "server_settings": ctx.server_setting_overrides(),
        "active_tome": tomes(ctx).active(),
        "server_tomes": tomes(ctx).server(),
    }
    return hashlib.sha256(json.dumps(values, sort_keys=True, default=str).encode()).digest()


class SelectionStopped(BaseException):
    """End the suspended invocation without converting a cancel into an alias error."""


@dataclass
class _Prompt:
    id: str
    invocation: "_Invocation"
    choices: list
    labels: list[str]
    kind: str
    query: str
    future: asyncio.Future
    guard: Callable
    initial_state: object
    deadline: float
    page: int = 0
    private: bool = False
    use_buttons: bool = True

    def message(self, *, replace=False, status=None):
        start = self.page * CHOICES_PER_PAGE
        stop = min(start + CHOICES_PER_PAGE, len(self.choices))
        pages = (len(self.choices) + CHOICES_PER_PAGE - 1) // CHOICES_PER_PAGE
        if self.kind == "confirmation" and self.query:
            text = [self.query]
        else:
            article = "an" if self.kind[:1] in "aeiou" else "a"
            text = [f"Choose {article} {self.kind} matching `{self.query}`." if self.query else
                    f"Choose {article} {self.kind}."]
        if pages > 1:
            text.append(f"Page {self.page + 1} of {pages}.")
        text.extend(f"{index + 1}. {self.labels[index]}" for index in range(start, stop))
        if status:
            text.append(status)
        elif not self.use_buttons:
            controls = "Type a number or `c` to cancel"
            if pages > 1:
                controls += "; use `n` and `p` to change pages"
            text.append(controls + ".")
        components = [
            {"id": f"choose:{self.id}:{index}", "label": f"{index + 1}. {self.labels[index]}"}
            for index in range(start, stop)
        ]
        if self.page:
            components.append({"id": f"choose:{self.id}:prev", "label": "Previous choices"})
        if stop < len(self.choices):
            components.append({"id": f"choose:{self.id}:next", "label": "Next choices"})
        components.append({"id": f"choose:{self.id}:cancel", "label": "Cancel"})
        if not self.use_buttons:
            # Keep stable control IDs behind the scenes for replay and transcript cleanup.
            for component in components:
                component["hidden"] = True
        message = {"messageId": self.id, "embed": {"title": f"Select {self.kind}", "description": "\n".join(text)},
                   "components": components if not status else []}
        if self.private:
            ctx = self.invocation.ctx
            message.update(destination="dm", userId=ctx.user_key,
                           selectionOrigin={"serverId": ctx.server_key, "channelId": ctx.channel_key})
        if replace:
            message["replaceMessageId"] = self.id
        return message


@dataclass
class ChoiceResponse:
    ctx: object
    messages: list
    rolls: list
    ok: bool
    prompt: str | None = None
    dice_mismatch: str | None = None


class _Invocation:
    def __init__(self, ctx, dice):
        self.ctx = ctx
        self.dice = dice
        self.output = asyncio.Queue()
        self.roll_cursor = 0
        self.task = None

    def emit(self, prompt=None, ok=True, dice_mismatch=None):
        messages = list(self.ctx.messages)
        self.ctx.messages.clear()
        rolls = self.dice.rolled[self.roll_cursor:]
        self.roll_cursor = len(self.dice.rolled)
        self.output.put_nowait(ChoiceResponse(self.ctx, messages, rolls, ok, prompt, dice_mismatch))


class Chooser:
    """Represents live choices without replaying their command on selection."""

    def __init__(self):
        self.prompts = {}

    async def start(self, ctx, dice, command):
        self.prune()
        invocation = _Invocation(ctx, dice)

        async def run():
            token = _invocation.set(invocation)
            ok = False
            mismatch = None
            canceled = False
            try:
                with dice_scope(dice):
                    ok = await command()
            except SelectionStopped:
                canceled = True
            except DiceMismatch:
                # The roller has kept the precise mismatch for final validation.
                pass
            except Exception as error:
                await ctx.send(str(error) or type(error).__name__)
            finally:
                if not canceled and not ctx.replay_stop:
                    try:
                        dice.check()
                    except DiceMismatch as error:
                        mismatch = str(error)
                        ok = False
                        await ctx.send(mismatch)
                invocation.emit(ok=ok, dice_mismatch=mismatch)
                _invocation.reset(token)

        invocation.task = asyncio.create_task(run())
        return await invocation.output.get()

    async def choose(self, ctx, choices, *, label, kind, query="", private=False, guard=_guard):
        invocation = _invocation.get()
        if invocation is None:
            raise InvalidArgument("A selection needs an active local command.")
        scope = _key(ctx)
        old = self.prompts.get(scope)
        if old is not None:
            ctx.messages.append(old.message(replace=True, status="Replaced by a newer choice."))
            self._remove(old)
        future = asyncio.get_running_loop().create_future()
        use_buttons = (kind == "confirmation" or
                       ctx.server_setting_overrides().get("enable_button_selection", ENABLE_BUTTON_SELECTION_DEFAULT))
        prompt = _Prompt(str(uuid4()), invocation, choices, [str(label(item)) for item in choices],
                         kind, query, future, guard, guard(ctx), monotonic() + SELECTION_TIMEOUT,
                         private=private and ctx.guild is not None, use_buttons=use_buttons)
        self.prompts[scope] = prompt
        ctx.messages.append(prompt.message())
        invocation.emit(prompt.id)
        index = await future
        if index is None:
            raise SelectionStopped()
        return choices[index]

    def _remove(self, prompt, index=None):
        self.prompts.pop(_key(prompt.invocation.ctx), None)
        if not prompt.future.done():
            prompt.future.set_result(index)

    def prune(self):
        now = monotonic()
        for prompt in list(self.prompts.values()):
            if prompt.deadline < now:
                self._remove(prompt)
        if len(self.prompts) >= 32:
            self._remove(next(iter(self.prompts.values())))

    def cancel_all(self):
        for prompt in list(self.prompts.values()):
            self._remove(prompt)

    def cancel_conversations(self, matches):
        for (conversation, _), prompt in list(self.prompts.items()):
            if matches(conversation):
                self._remove(prompt)

    def private_prompt(self, viewer, source, prompt_id=None):
        if (viewer.guild is not None or viewer.channel_key != f"dm:{viewer.user_key}"
                or not isinstance(source, dict) or source.get("userId") != viewer.user_key
                or source.get("serverId") is None
                or not all(isinstance(source.get(key), str) for key in ("channelId", "serverId"))):
            return None
        conversation = json.dumps([source["serverId"], source["channelId"]], separators=(",", ":"))
        prompt = self.prompts.get((conversation, viewer.user_key))
        return prompt if prompt and prompt.private and (prompt_id is None or prompt.id == prompt_id) else None

    def text_choice(self, ctx, text, prompt=None):
        prompt = prompt or self.prompts.get(_key(ctx))
        if prompt is not None and prompt.private and ctx.guild is not None:
            return None
        if prompt is None:
            return None
        if prompt.kind == "confirmation" and not text.isdecimal():
            answer = get_positivity(text)
            if answer is not None:
                option = next((index for index, choice in enumerate(prompt.choices)
                               if choice is answer or choice == ("yes" if answer else "no")), None)
                if option is not None:
                    return f"choose:{prompt.id}:{option}"
        if text.casefold() == "c":
            return f"choose:{prompt.id}:cancel"
        if text.casefold() in {"n", "p"}:
            return f"choose:{prompt.id}:{'next' if text.casefold() == 'n' else 'prev'}"
        if text.isdecimal() and len(text) < 5:
            return f"choose:{prompt.id}:{int(text) - 1}"
        return None

    async def respond(self, ctx, component, faces, *, from_dm=False):
        _, prompt_id, value = component.split(":", 2)
        prompt = self.prompts.get(_key(ctx))
        if not prompt or prompt.id != prompt_id or prompt.private != from_dm:
            await ctx.send("This choice expired or belongs to a different player or channel.")
            return ChoiceResponse(ctx, list(ctx.messages), [], False)
        invocation = prompt.invocation
        if value == "cancel" or prompt.deadline < monotonic() or prompt.guard(ctx) != prompt.initial_state:
            if value == "cancel":
                status = "Choice canceled."
            elif prompt.deadline < monotonic():
                status = "This choice expired. Run the command again."
            else:
                status = "The encounter or active character changed. Run the command again."
            self._remove(prompt)
            await invocation.output.get()
            return ChoiceResponse(ctx, [prompt.message(replace=True, status=status)], [], False)
        if value in {"prev", "next"}:
            last = (len(prompt.choices) - 1) // CHOICES_PER_PAGE
            prompt.page = min(last, max(0, prompt.page + (1 if value == "next" else -1)))
            return ChoiceResponse(ctx, [prompt.message(replace=True)], [], True, prompt.id)
        try:
            index = int(value)
        except ValueError:
            index = -1
        if not 0 <= index < len(prompt.choices):
            await ctx.send("Choose one of the displayed numbers, or cancel.")
            return ChoiceResponse(ctx, list(ctx.messages), [], False, prompt.id)
        if faces is not None:
            # Recorded dice belong to the event in which they are revealed.
            # An explicit list also makes the resumed part scripted if the
            # command itself had no recorded faces.
            if invocation.dice.remaining is None:
                invocation.dice.remaining = deque()
            invocation.dice.remaining.extend(faces)
        replacement = prompt.message(replace=True, status=f"Selected {prompt.labels[index]}.")
        self._remove(prompt, index)
        response = await invocation.output.get()
        response.messages.insert(0, replacement)
        return response
