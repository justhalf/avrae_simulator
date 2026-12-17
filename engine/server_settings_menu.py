"""Server settings summaries and interactions for the local transcript."""

from time import time

import disnake

from cogs5e.models.errors import InvalidArgument
from localstate import is_dragonspeaker, require_dragonspeaker
from settings_menu import TTL, register_settings_menu, settings_menu_state
from stat_settings import stat_settings_edit
from ui.servsettings import crit_type_desc, stat_names_desc
from utils.enums import CritDamageType


LOOKUP_FLAGS = {
    "req_dm_monster": "lookup_dm_required",
    "pm_dm": "lookup_pm_dm",
    "pm_result": "lookup_pm_result",
}
LOOKUP_TOGGLES = {
    "lookup_dm_required": "Toggle DM-only full monster stats",
    "lookup_pm_dm": "Toggle private DM-only monster stats",
    "lookup_pm_result": "Toggle private lookup results",
    "enable_button_selection": "Toggle button selection",
    "allow_character_override": "Toggle character version override",
}
PAGES = {
    "lookup": "Lookup Settings",
    "stats": "Stat Roll Settings", "misc": "Miscellaneous Settings",
}
STAT_FIELDS = {
    "dice": ("Dice", "Dice expression or default"),
    "sets": ("Number of sets", "A whole number from 1 to 25"),
    "scores": ("Number of stats", "A whole number from 1 to 10"),
    "assign": ("Stat names", "Comma-separated stat names, default, or off"),
    "minimum": ("Minimum total", "A whole number or reset"),
    "maximum": ("Maximum total", "A whole number or reset"),
    "add_rule": ("Over/under rule", "For example, 1>15 or 2<10"),
    "rules": ("Over/under rules", "Comma-separated rules, or reset"),
}


def _toggle(value):
    return "On" if value else "Off"


def _rule_value(rule):
    operator = ">" if rule.type == "gt" else "<"
    return f"{rule.amount}{operator}{rule.value}"


def _stat_values(settings):
    return {
        "dice": settings.randchar_dice, "sets": settings.randchar_sets, "scores": settings.randchar_num,
        "assign": stat_names_desc(settings.randchar_stat_names),
        "minimum": settings.randchar_min, "maximum": settings.randchar_max,
        "rules": ",".join(_rule_value(rule) for rule in settings.randchar_rules),
    }


def _sections(settings):
    stats = _stat_values(settings)
    return {
        "lookup": (
            ("Full monster stats require a DM", _toggle(settings.lookup_dm_required)),
            ("Send DM-only monster stats privately", _toggle(settings.lookup_pm_dm)),
            ("Lookup results", "Direct message" if settings.lookup_pm_result else "Channel"),
            ("Button selection", _toggle(settings.enable_button_selection)),
            ("Allow character version override", _toggle(settings.allow_character_override)),
        ),
        "stats": (
            ("Dice", stats["dice"]), ("Sets", stats["sets"]), ("Scores per set", stats["scores"]),
            ("Assign in order", _toggle(settings.randchar_straight)),
            ("Stat names", stats["assign"]), ("Minimum total", stats["minimum"]),
            ("Maximum total", stats["maximum"]),
            ("Thresholds", ", ".join(f"{rule.amount} {'above' if rule.type == 'gt' else 'below'} {rule.value}"
                                     for rule in settings.randchar_rules) or "None"),
        ),
        "misc": (("Critical hit damage", crit_type_desc(settings.crit_type)), ("Bundled rules", "2014 (SRD 5.1)")),
    }


def _controls(ctx, settings, page):
    # The same declarations define both the rendered controls and accepted inputs.
    if page == "home":
        return {**{f"go_{key}": {"label": label, "style": "primary"} for key, label in PAGES.items()},
                "exit": {"label": "Exit", "style": "danger"}}
    stat = page.removeprefix("stats_") if page.startswith("stats_") else None
    result = {}
    if is_dragonspeaker(ctx):
        if page == "lookup":
            result.update({f"toggle_{key}": {"label": label} for key, label in LOOKUP_TOGGLES.items()})
        elif page == "misc":
            result["crit_type"] = {"type": "select", "label": "Critical hit damage", "options": [
                {"label": crit_type_desc(mode), "value": str(mode.value), "default": settings.crit_type == mode}
                for mode in CritDamageType
            ]}
        elif page == "stats":
            result.update({f"go_stats_{key}": {"label": f"Set {label.lower()}"}
                           for key, (label, _) in STAT_FIELDS.items() if key not in {"assign", "add_rule"}})
            result["assignment"] = {"label": "Turn off stat assignment" if settings.randchar_straight else "Assign stats in order"}
            if settings.randchar_straight:
                result["go_stats_assign"] = {"label": "Edit stat names"}
            result["go_stats_add_rule"] = {"label": "Add over/under rule"}
            if settings.randchar_rules:
                result["remove_rule"] = {"type": "select", "label": "Remove over/under rule", "options": [
                    {"label": _rule_value(rule), "value": _rule_value(rule)} for rule in settings.randchar_rules
                ]}
        elif stat:
            label, hint = STAT_FIELDS[stat]
            value = _stat_values(settings).get(stat)
            result[f"save_{stat}"] = {"type": "text", "label": f"Save {label.lower()}", "fieldLabel": label,
                                      "placeholder": hint, "value": "" if value is None else str(value)}
    result["go_stats" if stat else "go_home"] = {"label": "Back"}
    return result


async def _publish(ctx, menu_id, page, settings, *, replace=False, closed=False):
    sections = _sections(settings)
    stat = page.removeprefix("stats_") if page.startswith("stats_") else None
    description = None
    if page == "home":
        title = f"Server Settings: {ctx.guild.name}"
        description = "Choose a section to view its current settings."
        if not is_dragonspeaker(ctx):
            description += " A Dragonspeaker on this server can make changes."
        fields = [(PAGES[key], "\n".join(f"**{name}** · {value}" for name, value in rows))
                  for key, rows in sections.items()]
    elif stat:
        title = STAT_FIELDS[stat][0]
        description = STAT_FIELDS[stat][1] + "."
        fields = ()
    else:
        title = PAGES[page]
        fields = sections[page]

    embed = disnake.Embed(title=title, description=description)
    for label, value in fields:
        embed.add_field(name=label, value=str(value), inline=False)
    await ctx.send(embed=embed)
    message = ctx.messages[-1]
    controls = {} if closed else _controls(ctx, settings, page)
    message.update(messageId=menu_id, components=[
        {"id": f"ss:{menu_id}:{page}:{name}", **control} for name, control in controls.items()
    ])
    if replace:
        message["replaceMessageId"] = menu_id


async def open_server_settings(ctx, page="home"):
    if not ctx.guild:
        raise InvalidArgument("Server settings need a server channel.")
    if page == "inline":
        raise InvalidArgument("Inline rolling is outside the simulator scope.")
    if page != "home" and page not in PAGES:
        raise InvalidArgument("Choose Lookup, Stat Roll, or Miscellaneous in the server settings menu.")
    menu_id = register_settings_menu(ctx, page, kind="servsettings")
    await _publish(ctx, menu_id, page, await ctx.get_server_settings())


async def interact_server_settings(ctx, component, values):
    parts = component.split(":")
    if not ctx.guild or len(parts) != 4:
        raise InvalidArgument("This server settings control is unavailable.")
    _, menu_id, page, name = parts
    if page == "inline" or name == "go_inline":
        raise InvalidArgument("Inline rolling is outside the simulator scope.")
    state = settings_menu_state(ctx, menu_id, page, "servsettings")
    settings = await ctx.get_server_settings()
    if not name.startswith("go_") and name != "exit":
        require_dragonspeaker(ctx, "server settings")
    control = _controls(ctx, settings, page).get(name)
    if not control or control.get("disabled"):
        raise InvalidArgument("Use one of the current server settings controls.")
    editing = control.get("type") in {"select", "text"}
    if editing and (not isinstance(values, list) or len(values) != 1 or not isinstance(values[0], str)):
        raise InvalidArgument("Enter one setting value.")
    if editing and control["type"] == "select" and values[0] not in {option["value"] for option in control["options"]}:
        raise InvalidArgument("Choose a value from the current menu.")

    if name == "exit":
        del ctx.runtime.character_menus[menu_id]
        return await _publish(ctx, menu_id, page, settings, replace=True, closed=True)
    if name.startswith("go_"):
        page = name.removeprefix("go_")
    elif name.startswith("toggle_"):
        field = name.removeprefix("toggle_")
        ctx.set_server_setting(field, not getattr(settings, field))
    elif name == "crit_type":
        ctx.set_server_setting("crit_type", int(values[0]))
    elif name == "assignment":
        if settings.randchar_straight:
            ctx.set_server_settings(stat_settings_edit(settings, "assign", "off"))
        else:
            page = "stats_assign"
    else:
        field, value = name.removeprefix("save_"), values[0].strip()
        if field in {"add_rule", "remove_rule"}:
            rules = [_rule_value(rule) for rule in settings.randchar_rules]
            if field == "add_rule":
                if not value or "," in value:
                    raise InvalidArgument("Enter one rule, such as 1>15.")
                rules.append(value)
            else:
                rules.remove(value)
            field, value = "rules", ",".join(rules) or "reset"
        ctx.set_server_settings(stat_settings_edit(settings, field, value))
        page = "stats"
    state.update(page=page, expires=time() + TTL)
    await _publish(ctx, menu_id, page, await ctx.get_server_settings(), replace=True)
