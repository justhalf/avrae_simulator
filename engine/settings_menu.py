"""Run Avrae's character settings view in the simulator transcript."""

from time import time
from uuid import uuid4

import disnake

from cogs5e.models.errors import InvalidArgument
from ui.charsettings import CharacterSettingsUI, _CosmeticSettingsUI, _GameplaySettingsUI


TTL = 180
MAX_MENUS = 32


class _LocalMenu:
    async def can_do_character_sync(self):
        return False, False

    async def commit_settings(self):
        self.character.options = self.settings

    async def defer_to(self, view_type, interaction, stop=True):
        if stop:
            self.stop()
        target = _LOCAL_VIEWS[view_type].from_menu(self)
        await target._before_send()
        await target.refresh_content(interaction)

    async def on_timeout(self):
        self.clear_items()
        self.stop()

    @staticmethod
    async def prompt_message(interaction, prompt, ephemeral=True, timeout=60):
        return interaction.color


class _Home(_LocalMenu, CharacterSettingsUI):
    page = "home"


class _Cosmetics(_LocalMenu, _CosmeticSettingsUI):
    page = "cosmetic"


class _Gameplay(_LocalMenu, _GameplaySettingsUI):
    page = "gameplay"


_LOCAL_VIEWS = {CharacterSettingsUI: _Home, _CosmeticSettingsUI: _Cosmetics, _GameplaySettingsUI: _Gameplay}
_PAGES = {cls.page: cls for cls in _LOCAL_VIEWS.values()}
_SELECT_FIELDS = {
    "autoconvert_select": "autoconvert_coins",
    "crit_range_select": "crit_on",
    "crit_dice_select": "extra_crit_dice",
    "reroll_select": "reroll",
}
_BUTTON_STYLES = {
    disnake.ButtonStyle.primary: "primary", disnake.ButtonStyle.secondary: "secondary",
    disnake.ButtonStyle.success: "success", disnake.ButtonStyle.danger: "danger",
}


class _Interaction:
    def __init__(self, ctx, view, values):
        self.view = view
        self.color = values[0] if values else None
        self.resolved_values = values
        self.user = ctx.author
        self.response = self

    def is_done(self):
        return False

    async def edit_message(self, *, view, **_):
        self.view = view

    async def send_message(self, *_args, **_kwargs):
        pass

    send = send_message


def _components(view, menu_id):
    names = {id(item): key for key, item in vars(view).items()}
    items = []
    for item in view.children:
        name = names[id(item)]
        component = {
            "id": f"cs:{menu_id}:{view.page}:{name}", "disabled": item.disabled,
            "row": item.row if item.row is not None else 0,
        }
        if name == "select_color":
            color = view.settings.color
            component.update(type="color", label=item.label, value=f"#{color:06X}" if color is not None else "#875AF1")
        elif isinstance(item, disnake.ui.StringSelect):
            current = getattr(view.settings, _SELECT_FIELDS[name])
            selected = "null" if current is None else str(getattr(current, "value", current))
            component.update(type="select", label=item.placeholder, placeholder=item.placeholder, options=[
                {"label": option.label, "value": option.value, "default": option.value == selected}
                for option in item.options
            ])
        else:
            component.update(type="button", label=item.label, style=_BUTTON_STYLES[item.style])
        items.append(component)
    return items


async def _view(ctx, character, page):
    view = _PAGES[page](owner=ctx.author, timeout=None)
    view.bot = ctx.bot
    view.character = character
    view.settings = character.options
    await view._before_send()
    return view


async def _publish(ctx, view, menu_id, replace=False):
    await ctx.send(**await view.get_content())
    message = ctx.messages[-1]
    message.update(messageId=menu_id, components=_components(view, menu_id))
    if replace:
        message["replaceMessageId"] = menu_id


def _menus(ctx, now):
    menus = ctx.runtime.character_menus
    for key, state in list(menus.items()):
        if state["expires"] <= now:
            del menus[key]
    return menus


def register_settings_menu(ctx, page, **details):
    now = time()
    menus = _menus(ctx, now)
    if len(menus) >= MAX_MENUS:
        del menus[min(menus, key=lambda key: menus[key]["expires"])]
    menu_id = uuid4().hex
    menus[menu_id] = {"page": page, "owner": ctx.user_key, "conversation": ctx.conversation,
                      "expires": now + TTL, **details}
    return menu_id


def settings_menu_state(ctx, menu_id, page, command):
    state = _menus(ctx, time()).get(menu_id)
    if not state or state.get("kind", "csettings") != command:
        raise InvalidArgument(f"This settings menu has expired. Run `{ctx.prefix}{command}` to open it again.")
    if state["owner"] != ctx.user_key or state["conversation"] != ctx.conversation:
        raise InvalidArgument("This menu belongs to a different player or channel.")
    if state["page"] != page:
        raise InvalidArgument("Use the controls on the current settings page.")
    return state


async def open_settings(ctx, character):
    menu_id = register_settings_menu(ctx, "home", character=character.upstream)
    await _publish(ctx, await _view(ctx, character, "home"), menu_id)


async def interact_settings(ctx, component_id, values):
    parts = component_id.split(":")
    if len(parts) != 4:
        raise InvalidArgument("This character settings control is unavailable.")
    _, menu_id, page, name = parts
    state = settings_menu_state(ctx, menu_id, page, "csettings")
    character = ctx.character_for_user(state["character"])
    view = await _view(ctx, character, page)
    control = getattr(view, name, None)
    if control not in view.children or control.disabled:
        raise InvalidArgument("This character settings control is unavailable.")
    if not isinstance(values, list) or any(not isinstance(value, str) for value in values):
        raise InvalidArgument("Choose one setting value.")
    if name == "select_color":
        if len(values) != 1 or len(values[0]) != 7 or not values[0].startswith("#") or any(
            digit not in "0123456789abcdefABCDEF" for digit in values[0][1:]
        ):
            raise InvalidArgument("Choose a valid six-digit color.")
    elif isinstance(control, disnake.ui.StringSelect):
        if len(values) != 1 or values[0] not in {option.value for option in control.options}:
            raise InvalidArgument("Choose a value from the displayed menu.")
    elif values:
        raise InvalidArgument("This control does not take a setting value.")
    before = character.options.dict()
    interaction = _Interaction(ctx, view, values)
    if isinstance(control, disnake.ui.StringSelect):
        control.refresh_state(interaction)
    await control.callback(interaction)
    ctx.stage_sheet_settings(character, before)
    updated = interaction.view
    if updated.children:
        state.update(page=updated.page, expires=time() + TTL)
    else:
        del ctx.runtime.character_menus[menu_id]
    await _publish(ctx, updated, menu_id, replace=True)
