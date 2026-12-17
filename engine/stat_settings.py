"""Local text controls for the settings consumed by the native stat roller."""

import re

import d20
from cogs5e.models.errors import InvalidArgument
from utils.constants import STAT_ABBREVIATIONS
from utils.settings import ServerSettings


STAT_DEFAULTS = {key: value for key, value in ServerSettings(guild_id=0).dict().items()
                 if key.startswith("randchar_")}
DEFAULT_NAMES = tuple(stat.upper() for stat in STAT_ABBREVIATIONS)
MAX_NUMBER = 999_999_999
RULE_PATTERN = re.compile(r"([0-9]{1,9})([<>])([0-9]{1,9})")


def bounded(value, lo=0, hi=MAX_NUMBER):
    return type(value) is int and lo <= value <= hi


def parse_number(text, lo=0, hi=MAX_NUMBER):
    if not re.fullmatch(r"[0-9]{1,9}", text) or not lo <= int(text) <= hi:
        raise InvalidArgument(f"Enter a whole number from {lo} to {hi}.")
    return int(text)


def check_dice(text):
    if not isinstance(text, str) or not text.strip() or len(text) > 100:
        raise InvalidArgument("Enter an Avrae dice expression of at most 100 characters.")
    try:
        d20.parse(text)
    except (d20.errors.RollSyntaxError, ValueError, RecursionError):
        raise InvalidArgument("Enter a valid Avrae dice expression, such as 4d6kh3.") from None


def validate_stat_settings(overrides):
    """Validate saved JSON without Pydantic's permissive type conversions."""
    state = {**STAT_DEFAULTS, **overrides}
    dice, sets, num, straight, names, floor, ceiling, rules = (
        state[f"randchar_{suffix}"] for suffix in ("dice", "sets", "num", "straight", "stat_names", "min", "max", "rules")
    )
    check_dice(dice)
    if not (bounded(sets, 1, 25) and bounded(num, 1, 10) and type(straight) is bool):
        raise InvalidArgument("Invalid stat roll count or assignment mode.")
    if names is not None and (not isinstance(names, list) or not 1 <= len(names) <= 10
                              or any(not isinstance(n, str) or not n.strip() or len(n) > 32 for n in names)):
        raise InvalidArgument("Use nonempty stat names of at most 32 characters each.")
    if straight and (len(names) if names is not None else len(DEFAULT_NAMES)) != num:
        raise InvalidArgument(f"Supply exactly {num} names for ordered assignment.")
    if any(value is not None and not bounded(value) for value in (floor, ceiling)):
        raise InvalidArgument("Use nonnegative whole numbers for minimum and maximum totals.")
    if floor is not None and ceiling is not None and floor > ceiling:
        raise InvalidArgument("Minimum total cannot exceed maximum total.")
    if not isinstance(rules, list) or len(rules) > 25:
        raise InvalidArgument("Enter at most 25 threshold rules.")
    thresholds = set()
    for rule in rules:
        if (not isinstance(rule, dict) or set(rule) != {"type", "amount", "value"}
            or rule["type"] not in ("gt", "lt") or not bounded(rule["amount"]) or not bounded(rule["value"])):
            raise InvalidArgument("Use rules like 1>15,2<10.")
        threshold = (rule["type"], rule["value"])
        if threshold in thresholds:
            raise InvalidArgument("Use only one rule per comparison and score.")
        thresholds.add(threshold)


def stat_settings_edit(settings, key, value):
    original = {name: setting for name, setting in settings.dict().items() if name in STAT_DEFAULTS}
    updated = dict(original)
    control = key.casefold()
    lower = value.casefold()
    if control == "dice":
        updated["randchar_dice"] = STAT_DEFAULTS["randchar_dice"] if lower == "default" else value
    elif control == "sets":
        updated["randchar_sets"] = parse_number(value, 1, 25)
    elif control == "scores":
        num = parse_number(value, 1, 10)
        updated["randchar_num"] = num
        names = updated["randchar_stat_names"]
        if num != (len(names) if names else len(DEFAULT_NAMES)):
            updated["randchar_straight"] = False
    elif control == "assign":
        updated["randchar_straight"] = lower != "off"
        if lower != "off":
            updated["randchar_stat_names"] = None if lower == "default" else [n.strip() for n in value.split(",")]
    elif control in {"minimum", "maximum"}:
        field = "randchar_min" if control == "minimum" else "randchar_max"
        updated[field] = None if lower == "reset" else parse_number(value)
    elif control == "rules":
        rules = []
        if lower != "reset":
            for token in value.split(","):
                match = RULE_PATTERN.fullmatch(token.strip())
                if not match:
                    raise InvalidArgument("Use rules like 1>15,2<10, or reset.")
                amount, sign, threshold = match.groups()
                rules.append({"type": "gt" if sign == ">" else "lt", "amount": int(amount), "value": int(threshold)})
        updated["randchar_rules"] = rules
    else:
        raise InvalidArgument("Unknown stat setting. Open !servsettings stats for the available controls.")
    validate_stat_settings(updated)
    return {key: v for key, v in updated.items() if original[key] != v}
