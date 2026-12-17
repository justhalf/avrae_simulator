"""Build local English SRD 5.1 spell and monster catalogs from a pinned CC transcription."""

import argparse
import hashlib
import html
import json
import math
import re
import unicodedata
from fractions import Fraction
from pathlib import Path


REVISION = "8319aa1c032f8f4c38321a6aeff118e90cdc66bd"
TRANSCRIPT_SHA256 = "55d648ab17c87be4f8ac54b7e68f25d9811fefcd466979047d404cd62ec108b4"
SOURCE = "SRD 5.1"
STATS = ("strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma")
SKILL_STATS = {
    "acrobatics": "dexterity", "animalHandling": "wisdom", "arcana": "intelligence", "athletics": "strength",
    "deception": "charisma", "history": "intelligence", "initiative": "dexterity", "insight": "wisdom",
    "intimidation": "charisma", "investigation": "intelligence", "medicine": "wisdom",
    "nature": "intelligence", "perception": "wisdom", "performance": "charisma", "persuasion": "charisma",
    "religion": "intelligence", "sleightOfHand": "dexterity", "stealth": "dexterity", "survival": "wisdom",
    **{stat: stat for stat in STATS},
}
SCHOOLS = {
    "abjuration": "A", "conjuration": "C", "divination": "D", "enchantment": "E",
    "evocation": "V", "illusion": "I", "necromancy": "N", "transmutation": "T",
}
DAMAGE_TYPES = (
    "acid", "bludgeoning", "cold", "fire", "force", "lightning", "necrotic", "piercing", "poison",
    "psychic", "radiant", "slashing", "thunder",
)
DAMAGE = "|".join(DAMAGE_TYPES)
SPELL_HEADING = re.compile(r"(?P<level>\d)(?:st|nd|rd|th)-level (?P<school>[a-z]+)|(?P<cantrip>[A-Z]\w+) cantrip")
STATS_LINE = re.compile(r"^\*\*(?P<key>[A-Za-z ]+)\*\* +(?P<value>[^\n]+)$", re.M)
TRAIT = re.compile(r"^\*\*\*(.+?)\.\*\*\* ?", re.M)
ATTACK = re.compile(r"\*(?P<mode>[A-Za-z or]+ Attack):\* +(?P<bonus>[+-]\d+) to hit", re.I)
ATTACK_PREVIEW = re.compile(
    r"^\*{0,3}(?:Melee(?: or Ranged)?|Ranged) (?:Weapon|Spell) Attack\*{0,3}:\*{0,3}\s+"
    r"(?P<bonus>[+-]\d+) to hit", re.I
)
DAMAGE_ROLL = re.compile(rf"(?P<average>\d+) *(?:\((?P<dice>[^)]+)\))? +(?P<type>{DAMAGE}) damage\b", re.I)
SIMPLE_SAVE = re.compile(
    rf"\bDC (\d+) ({'|'.join(word.title() for word in STATS)}) saving throw, taking "
    rf"(\d+) *(?:\(([^)]+)\))? ({DAMAGE}) damage on a failed save, "
    r"or half as much damage on a successful one", re.I
)


def slug(text):
    text = text.translate(str.maketrans({"’": "'", "‘": "'", "‐": "-", "‑": "-", "–": "-", "—": "-"}))
    plain = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", plain).strip("-")


def visible(text):
    """Drop transcript navigation markup and preserve displayed content."""
    text = re.sub(r"\[([^\[\]\n]+)\]\([^)\n]+\)", r"\1", text)
    text = re.sub(r"\{#[^}]+\}", "", text)
    text = text.replace(r"\*", "*").replace(r"\[", "[").replace(r"\]", "]")
    return html.unescape(text).strip()


def sections(source):
    headings = list(re.finditer(r"^#{1,4} (?P<title>.+)$", source, re.M))
    for current, following in zip(headings, [*headings[1:], None]):
        yield visible(current["title"]), source[current.end():following.start() if following else None]


def spell_field(block, field):
    match = re.search(rf"^\*\*{field}:\*\* *(.+)$", block, re.M)
    if not match:
        raise ValueError(f"Missing {field}")
    return visible(match[1])


def target(*effects, selector="all"):
    return [{"type": "target", "target": selector, "effects": list(effects)}]


def description_nodes(text, title):
    nodes = []
    while len(text) > 1020:
        cut = text.rfind("\n\n", 510, 1021)
        if cut == -1:
            cut = text.rfind(" ", 510, 1021)
        cut = cut if cut != -1 else 1020
        nodes.append({"type": "text", "title": title if not nodes else f"{title} (continued)",
                      "text": text[:cut].rstrip()})
        text = text[cut:].lstrip()
    return [*nodes, {"type": "text", "title": title if not nodes else f"{title} (continued)", "text": text}]


def dmg(dice, kind, **options):
    return {"type": "damage", "damage": f"{dice_expression(dice)} [{kind}]", **options}


def dice_expression(dice):
    return dice.translate(str.maketrans({"−": "-", "–": "-", "—": "-"}))


def attacks(*on_hit, bonus=None):
    output = {"type": "attack", "hit": list(on_hit), "miss": []}
    if bonus is not None:
        output["attackBonus"] = str(bonus)
    return output


def save(stat, fail, success=(), dc=None):
    output = {"type": "save", "stat": stat, "fail": list(fail), "success": list(success)}
    if dc is not None:
        output["dc"] = str(dc)
    return output


def damage_roll(name, display_name, dice, level=0, extra=None):
    roll = {"type": "roll", "name": name, "displayName": display_name, "dice": dice}
    if extra:
        number, faces = extra
        roll["higher"] = {str(slot): f"{number * (slot - level)}d{faces}" for slot in range(level + 1, 10)}
    return roll


def aoe_save(ability, dice, damage_type, level=0, extra=None, half=True):
    roll = damage_roll("srdDamage", "Damage roll", dice, level, extra)
    rolled = dmg("{srdDamage}", damage_type, fixedValue=True)
    success = [dmg("({srdDamage})/2", damage_type, fixedValue=True)] if half else []
    return [roll, *target(save(ability, [rolled], success))]


def mixed_damage(first, second, level, first_scaling=None):
    left_dice, left_type = first
    right_dice, right_type = second
    left = damage_roll("srdPrimary", f"{left_type.title()} roll", left_dice, level, first_scaling)
    right = damage_roll("srdSecondary", f"{right_type.title()} roll", right_dice)
    fail = {"type": "damage", "damage": f"({{srdPrimary}}) [{left_type}] + ({{srdSecondary}}) [{right_type}]",
            "fixedValue": True}
    success = {"type": "damage", "damage": f"({{srdPrimary}}/2) [{left_type}] + ({{srdSecondary}}/2) [{right_type}]",
               "fixedValue": True}
    return [left, right, *target(save("dex", [fail], [success]))]


def spell_effects(name):
    # These trees are authored for the local simulator. Other spells use their SRD descriptions.
    attack_cantrips = {
        "Chill Touch": ("1d8", "necrotic", "Healing prevention and the undead rider are manual."),
        "Fire Bolt": ("1d10", "fire", "Handle object ignition manually."),
        "Produce Flame": ("1d8", "fire", "Handle light and the timing of the throw manually."),
        "Ray of Frost": ("1d8", "cold", "Handle the speed reduction manually."),
        "Shocking Grasp": ("1d8", "lightning", "Handle metal armor advantage and reaction denial manually."),
        "Thorn Whip": ("1d6", "piercing", "Handle the pull and target size manually."),
    }
    save_cantrips = {
        "Acid Splash": ("dex", "1d6", "acid", "Choose at most two eligible nearby targets."),
        "Poison Spray": ("con", "1d12", "poison", None),
        "Sacred Flame": ("dex", "1d8", "radiant", "Ignore cover bonuses manually as the spell requires."),
        "Vicious Mockery": ("wis", "1d4", "psychic", "Apply disadvantage to the target’s next attack manually."),
    }
    attack_spells = {
        "Guiding Bolt": (1, "4d6", "radiant", 6, "Apply advantage to the next attack that qualifies manually."),
        "Inflict Wounds": (1, "3d10", "necrotic", 10, None),
    }
    areas = {
        "Burning Hands": ("dex", "3d6", "fire", 1, (1, 6), "Handle object ignition manually."),
        "Thunderwave": ("con", "2d8", "thunder", 1, (1, 8), "Handle forced movement manually."),
        "Shatter": ("con", "3d8", "thunder", 2, (1, 8), "Apply disadvantage and damage to objects as appropriate."),
        "Fireball": ("dex", "8d6", "fire", 3, (1, 6), "Handle object ignition manually."),
        "Lightning Bolt": ("dex", "8d6", "lightning", 3, (1, 6), "Handle object ignition manually."),
        "Cone of Cold": ("con", "8d8", "cold", 5, (1, 8), None),
        "Blight": ("con", "8d8", "necrotic", 4, (1, 8), "Handle immunity, disadvantage, and maximum damage to plants manually."),
        "Call Lightning": ("dex", "3d10", "lightning", 3, (1, 10), "Resolve the first bolt. Handle existing storm clouds and later bolts manually."),
        "Chain Lightning": ("dex", "10d8", "lightning", 6, None, "Supply the primary target and any legal secondary targets."),
        "Circle of Death": ("con", "8d6", "necrotic", 6, (2, 6), None),
        "Finger of Death": ("con", "7d8+30", "necrotic", 7, None, "If the target becomes a zombie, add it manually."),
        "Hellish Rebuke": ("dex", "2d10", "fire", 1, (1, 10), None),
        "Sunbeam": ("con", "6d8", "radiant", 6, None, "Resolve the first beam. Handle blindness, later beams, and creature-type disadvantage manually."),
        "Sunburst": ("con", "12d6", "radiant", 8, None, "Handle blindness, subsequent saves, and creature-type disadvantage manually."),
    }
    if name in attack_cantrips:
        dice, kind, note = attack_cantrips[name]
        return target(attacks(dmg(dice, kind, cantripScale=True))), note
    if name in save_cantrips:
        stat, dice, kind, note = save_cantrips[name]
        return target(save(stat, [dmg(dice, kind, cantripScale=True)])), note
    if name in attack_spells:
        base, dice, kind, faces, note = attack_spells[name]
        higher = {str(slot): f"{slot - base}d{faces} [{kind}]" for slot in range(base + 1, 10)}
        return target(attacks(dmg(dice, kind, higher=higher))), note
    if name in areas:
        stat, dice, kind, base, extra, note = areas[name]
        return aoe_save(stat, dice, kind, base, extra), note
    healing_spells = {
        "Cure Wounds": (8, "spell_level", "Apply creature-type restrictions manually."),
        "Healing Word": (4, "spell_level", "Apply creature-type restrictions manually."),
        "Mass Cure Wounds": (8, "spell_level-2", "Choose at most six eligible targets."),
        "Mass Healing Word": (4, "spell_level-2", "Choose at most six eligible targets."),
        "Prayer of Healing": (8, "spell_level", "Choose at most six eligible targets and handle the 10-minute casting time manually."),
    }
    if name in healing_spells:
        faces, count, note = healing_spells[name]
        healing = dmg(f"-({{spell or 0}}+{{{count}}}d{faces})", "heal", fixedValue=True)
        return target(healing), note
    if name == "False Life":
        return target({"type": "temphp", "amount": "1d4+{spell_level*5-1}"}, selector="self"), "Track the one-hour duration manually."
    if name == "Heat Metal":
        heat = dmg("{spell_level}d8", "fire")
        return target(heat), "Resolve the initial damage to a creature in contact. Handle dropping, disadvantage, and subsequent uses manually."
    if name == "Spiritual Weapon":
        return target(attacks(dmg("{spell_level//2}d8+{spell or 0}", "force"))), "Resolve the initial strike. Track the weapon and make later attacks manually."
    if name == "Disintegrate":
        return aoe_save("dex", "10d6+40", "force", 6, (3, 6), half=False), "Handle disintegration when the target is reduced to zero hit points."
    if name == "Ice Storm":
        return mixed_damage(("2d8", "bludgeoning"), ("4d6", "cold"), 4, (1, 8)), "Handle difficult terrain manually."
    if name == "Meteor Swarm":
        return mixed_damage(("20d6", "fire"), ("20d6", "bludgeoning"), 9), "Supply each affected creature once. Handle object damage and ignition manually."
    if name == "Eldritch Blast":
        effect = attacks(dmg("1d10", "force"))
        return target(effect), "Specify each beam with a target flag or use -rr for repeated attacks."
    if name == "Scorching Ray":
        effect = attacks(dmg("2d6", "fire"))
        return target(effect), "Specify each ray with a target flag or use -rr for repeated attacks."
    if name == "Magic Missile":
        roll = {"type": "roll", "dice": "1d4+1", "name": "srdDart", "displayName": "Damage per dart"}
        multiply = dmg("({srdDart}) * {spell_level + 2 if len(targets) <= 1 else 1}", "force", fixedValue=True)
        return [roll, *target(multiply)], "With a single target, all darts hit it. To split darts, supply one target flag per dart. Handle Shield immunity manually."
    if name == "Heal":
        return target(dmg("-({70 + (spell_level-6)*10})", "heal", fixedValue=True)), "Handle condition removal and target restrictions manually."
    return [], None


def spell_record(name, block, classes):
    first = SPELL_HEADING.search(block)
    if not first:
        raise ValueError(f"No spell level for {name}")
    level = int(first["level"]) if first["level"] else 0
    school = SCHOOLS[(first["school"] or first["cantrip"]).lower()]
    components_text = spell_field(block, "Components?")
    component_parts = re.fullmatch(r"([VS M,]+?)(?: *\((.*)\))?", components_text)
    if not component_parts:
        raise ValueError(f"Could not read {name} components: {components_text}")
    shorthand, material = component_parts.groups()
    components = {name: True for key, name in (("V", "verbal"), ("S", "somatic")) if key in shorthand}
    if "M" in shorthand:
        components["material"] = material if material else True
    after_duration = re.split(r"^\*\*Duration:\*\*.*?$", block, maxsplit=1, flags=re.M)[1]
    description, *higher = re.split(r"\*\*\*At Higher Levels\.\*\*\* ?", after_duration, maxsplit=1)
    description = visible(description)
    duration = spell_field(block, "Duration")
    automation, note = spell_effects(name)
    if note and automation:
        automation.append({"type": "text", "title": "Table adjudication", "text": note})
    data = {
        "name": name, "level": level, "school": school, "casttime": spell_field(block, "Casting Time"),
        "range": spell_field(block, "Range"), "components": components, "duration": duration,
        "description": description, "classes": classes,
        "concentration": duration.lower().startswith("concentration"),
        "ritual": "(ritual)" in block.split("**Casting Time:**", 1)[0].lower(),
        "automation": [*automation, *description_nodes(description, "Description")],
    }
    if higher:
        data["higherlevels"] = visible(higher[0])
    return {
        "id": f"srd51-spell-{slug(name)}", "source": SOURCE,
        "automationCoverage": ("partial" if note else "complete") if automation else "reference", "data": data,
    }


def read_scores(block, fields, proficiency):
    values = re.findall(r"<td[^>]*>\s*(\d+)\s*\([+\-−]?\d+\)", block)
    if len(values) != 6:
        raise ValueError(f"Expected six ability scores, found {values}")
    scores = dict(zip(STATS, map(int, values)))
    modifiers = {ability: (score - 10) // 2 for ability, score in scores.items()}
    saves = {ability + "Save": {"value": modifiers[ability]} for ability in STATS}
    skills = {key: {"value": modifiers[stat]} for key, stat in SKILL_STATS.items()}
    by_save = {ability[:3].casefold(): ability for ability in STATS}
    by_skill = {key.casefold(): key for key in skills}
    for field_name, by_key, output, is_save in [
        ("Saving Throws", by_save, saves, True), ("Skills", by_skill, skills, False),
    ]:
        for name, signed in re.findall(r"(\w+(?: \w+)*) *([+\-−]\d+)", fields.get(field_name, "")):
            cleaned = name.casefold().replace(" ", "")
            if cleaned not in by_key:
                continue
            key = by_key[cleaned]
            native_key = key + "Save" if is_save else key
            modifier = modifiers[key if is_save else SKILL_STATS[key]]
            reported = int(signed.replace("−", "-"))
            rank = 2 if reported - modifier == proficiency * 2 else 1
            output[native_key] = {"value": reported, "prof": rank}
            inferred = modifier + proficiency * rank
            if reported != inferred:
                output[native_key]["bonus"] = reported - inferred
    return {"prof_bonus": proficiency, **scores}, saves, skills


def resistances(raw):
    parsed = []
    for part in raw.lower().split(";"):
        kinds = re.findall(rf"\b({DAMAGE})\b", part)
        if not kinds:
            continue
        if re.search(r"nonmagical|aren.t magical", part):
            exceptions = ["magical"]
            if "silver" in part:
                exceptions.append("silvered")
            if "adamantine" in part:
                exceptions.append("adamantine")
            parsed.extend({"dtype": kind, "unless": exceptions} for kind in kinds)
        elif re.fullmatch(rf"(?:{DAMAGE}|[, ]|\band\b)+", part.strip()):
            parsed.extend(kinds)
    return parsed


def action_groups(block):
    sections_start = [match.start() for match in (TRAIT.search(block), re.search(r"^#{5,6} +", block, re.M)) if match]
    if not sections_start:
        return {}
    body = block[min(sections_start):]
    groups = {"traits": [], "actions": [], "bonus_actions": [], "legactions": [], "reactions": [], "mythic_actions": []}
    names = {
        "Actions": "actions", "Bonus Actions": "bonus_actions", "Reactions": "reactions",
        "Legendary Actions": "legactions", "Mythic Actions": "mythic_actions",
    }
    parts = re.split(r"^#{5,6} +(.+)$", body, flags=re.M)
    for title, text in zip(["Traits", *parts[1::2]], parts[::2]):
        category = names.get(title, "traits")
        points = list(TRAIT.finditer(text))
        for current, following in zip(points, [*points[1:], None]):
            description = visible(text[current.end():following.start() if following else None])
            groups[category].append({"name": visible(current[1]), "desc": description})
    return groups


def monster_action(action, activation):
    name = action["name"]
    rule = re.sub(r"\b(\d+) +(\d+d\d+(?: *[+−–-] *\d+)?)\)(?= +[a-z]+ damage)",
                  r"\1 (\2)", action["desc"])
    automation = []
    list_description = None
    manual_rider = False
    if match := ATTACK.search(rule):
        hit = re.split(r"\*Hit:\* *", rule, maxsplit=1)
        if len(hit) == 2:
            first = DAMAGE_ROLL.match(hit[1])
            if first:
                damage_rolls = [dmg(first["dice"] or first["average"], first["type"])]
                remainder = hit[1][first.end():]
                while remainder.startswith(" plus "):
                    more = DAMAGE_ROLL.match(remainder[6:])
                    if not more:
                        break
                    damage_rolls.append(dmg(more["dice"] or more["average"], more["type"]))
                    remainder = remainder[6 + more.end():]
                manual_rider = bool(re.search(r"\w", remainder))
                automation = target(attacks(*damage_rolls, bonus=match["bonus"]))
                damage_summary = " + ".join(roll["damage"] for roll in damage_rolls)
                list_description = f"{match['bonus']} to hit · {damage_summary}"
    elif match := SIMPLE_SAVE.search(rule):
        dc, stat, average, dice, kind = match.groups()
        roll = {"type": "roll", "name": "srdDamage", "displayName": "Damage roll", "dice": dice_expression(dice or average)}
        fail = dmg("{srdDamage}", kind, fixedValue=True)
        success = dmg("({srdDamage})/2", kind, fixedValue=True)
        automation = [roll, *target(save(stat[:3].lower(), [fail], [success], dc=dc))]
        list_description = f"DC {dc} {stat[:3].upper()} save · {roll['dice']} [{kind}] · half on success"
        manual_rider = bool(re.search(r"\w", rule[match.end():]))
    if list_description is None:
        if preview := ATTACK_PREVIEW.match(rule):
            hit = re.split(r"\*{0,3}Hit:\*{0,3}\s+", rule, maxsplit=1, flags=re.I)
            damage = DAMAGE_ROLL.match(hit[1]) if len(hit) == 2 else None
            summary = f"{dice_expression(damage['dice'] or damage['average'])} [{damage['type']}] · manual" if damage else "see stat block"
            list_description = f"{preview['bonus']} to hit · {summary}"
        else:
            sentence = re.split(r"(?<=[.!?])\s+(?=[A-Z])", " ".join(rule.split()), maxsplit=1)[0]
            list_description = sentence if len(sentence) <= 105 else sentence[:102].rsplit(" ", 1)[0] + "…"
    title = "Stat block · Resolve remaining effects manually" if manual_rider else "Stat block"
    automation.extend(description_nodes(rule, title))
    return {
        "_v": 2, "name": name, "proper": True, "verb": "uses", "activation_type": activation,
        "list_display_override": list_description, "automation": automation,
    }


MULTIATTACK_OPTIONS = {
    "The captain makes three melee attacks: two with its scimitar and one with its dagger. "
    "Or the captain makes two ranged attacks with its daggers.":
        (("scimitar", "scimitar", "dagger"), ("dagger", "dagger"), None),
    "The centaur makes two attacks: one with its pike and one with its hooves or two with its longbow.":
        (("pike", "hooves"), ("longbow", "longbow"), "Apply any qualifying Charge damage manually."),
}


def multiattack_sequence(names, by_name, *, mode=None, note=None):
    nodes = []
    labels = []
    for name in names:
        attack = by_name.get(name.casefold())
        if attack is None:
            return None
        effects = attack["automation"]
        if len(effects) != 2 or effects[0]["type"] != "target" or effects[1].get("title") != "Stat block":
            return None
        children = effects[0]["effects"]
        if len(children) != 1 or children[0]["type"] != "attack":
            return None
        nodes.append(children[0])
        labels.append(attack["name"])

    split = len(nodes)
    description = " + ".join(labels)
    effects = target(nodes[0], selector=1)
    for index, node in enumerate(nodes[1:], start=2):
        effects.append({
            "type": "condition", "condition": f"len(targets) == {split}",
            "onTrue": target(node, selector=index), "onFalse": target(node, selector=1),
        })
    if mode:
        effects.extend(description_nodes(f"{mode}: {description}", "Routine"))
    if note:
        effects.extend(description_nodes(note, "Table adjudication"))
    limit = "Choose at most two targets. With one target, both attacks use it."
    guard = "len(targets) <= 2"
    if split == 3:
        limit = "Provide one target or three targets in attack order. With one target, all attacks use it."
        guard = "len(targets) <= 1 or len(targets) == 3"
    return description, {
        "type": "condition", "condition": guard, "onTrue": effects,
        "onFalse": description_nodes(limit, "Targeting"),
    }


def add_multiattack(actions, attacks_out):
    # Reuse the exact standard attack nodes; do not guess at riders or alternatives.
    by_name = {attack["name"].casefold(): attack for attack in attacks_out if attack["activation_type"] == 1}
    source = next((action["desc"] for action in actions if action["name"] == "Multiattack"), None)
    if not source:
        return
    if options := MULTIATTACK_OPTIONS.get(source):
        melee_names, ranged_names, note = options
        melee = multiattack_sequence(melee_names, by_name, mode="Melee", note=note)
        ranged = multiattack_sequence(ranged_names, by_name, mode="Ranged")
        if not melee or not ranged:
            return
        display = f"{melee[0]} · `-choice ranged`: {ranged[0]}"
        routine = {
            "type": "condition", "condition": 'choice == "ranged"', "onTrue": [ranged[1]],
            "onFalse": [{"type": "condition", "condition": 'choice == "" or choice == "melee"',
                         "onTrue": [melee[1]],
                         "onFalse": description_nodes("Use `-choice melee` or `-choice ranged`.", "Routine")}],
        }
    else:
        match = re.fullmatch(
            r"The [\w -]+ makes two attacks: one with its ([a-z]+) and one with its ([a-z]+)\.", source, re.I,
        )
        if not match or not (fixed := multiattack_sequence(match.groups(), by_name)):
            return
        display, routine = fixed
    multiattack = by_name["multiattack"]
    multiattack["list_display_override"] = display
    multiattack["automation"] = [routine, *description_nodes(source, "Stat block")]


def monster_spellbook(traits, stats, spell_index):
    slots, spells, daily, at_will = {}, {}, {}, set()
    caster_level = 0
    defaults = {}

    def lookup(text):
        names = []
        for part in text.split(","):
            key = re.sub(r"\s*\(.*", "", part.replace("*", "")).strip(" .")
            if found := spell_index.get(slug(key)):
                names.append(found)
        return names

    for trait in traits:
        if "spellcasting" not in trait["name"].casefold():
            continue
        description = trait["desc"]
        details = description.splitlines()[0]
        dc = re.search(r"spell save DC (\d+)", details, re.I)
        attack_bonus = re.search(r"([+-]\d+) to hit with spell attacks", details, re.I)
        ability = re.search(rf"spellcasting ability is ({'|'.join(STATS)})", details, re.I)
        modifier = (stats[ability[1].lower()] - 10) // 2 if ability else None
        powers = {"dc": int(dc[1]) if dc else None,
                  "sab": int(attack_bonus[1]) if attack_bonus else None, "mod": modifier}
        if not defaults or not trait["name"].casefold().startswith("innate"):
            defaults = powers
        if tier := re.search(r"(\d+)(?:st|nd|rd|th)-level spellcaster", details):
            caster_level = max(caster_level, int(tier[1]))

        def learn(entries):
            for data in entries:
                spells[data["name"]] = {"name": data["name"], "level": data["level"], **powers}
            return [data["name"] for data in entries]

        for line in description.splitlines()[1:]:
            key, sep, value = line.partition(": ")
            if not sep:
                continue
            if key.casefold() in {"cantrips (at will)", "at will"}:
                at_will.update(learn(lookup(value)))
            elif level := re.fullmatch(r"(\d)(?:st|nd|rd|th) level \((\d+) slots?\)", key):
                slots[level[1]] = int(level[2])
                learn(lookup(value))
            elif limit := re.fullmatch(r"(\d+)/day( each)?", key, re.I):
                names = learn(lookup(value))
                # A shared allowance remains in the displayed rules. Native daily counters are per spell.
                if limit[2] or len(names) == 1:
                    daily.update({name: int(limit[1]) for name in names})
        if limit := re.search(r"\((\d+)/day\)", trait["name"], re.I):
            names = lookup(", ".join(re.findall(r"\*([^*]+)\*", details)))
            if len(names) == 1:
                daily[names[0]["name"]] = int(limit[1])
                learn(names)
        if implicit := re.search(r"can cast (.+?) at will", details, re.I):
            at_will.update(learn(lookup(implicit[1].replace(" and ", ", "))))
    if not spells:
        return None
    return {
        "spells": sorted(spells.values(), key=lambda entry: (entry["level"], entry["name"])),
        "slots": slots, "max_slots": slots.copy(), "at_will": sorted(at_will), "daily": daily,
        "caster_level": caster_level, "dc": defaults.get("dc"), "sab": defaults.get("sab"),
        "spell_mod": defaults.get("mod"),
    }


def monster_record(name, block, entity_id, spell_index, official_stats):
    fields = {match["key"]: visible(match["value"]) for match in STATS_LINE.finditer(block)}
    identity = re.search(r"^\*([A-Z][^*\n]+)\*$", block, re.M)[1]
    size, _, kind = identity.partition(" ")
    race, _, alignment = kind.rpartition(", ")
    match = re.fullmatch(r"([^ ]+) \(([\d,]+) XP\)", fields["Challenge"])
    if not match:
        raise ValueError(f"Could not read {name} challenge: {fields['Challenge']}")
    cr, xp = match.groups()
    proficiency = 2 if cr == "—" else max(2, 2 + (math.ceil(Fraction(cr)) - 1) // 4)
    stats, saves, skills = read_scores(block, fields, proficiency)
    official_ac, official_hp, official_scores = official_stats
    if tuple(stats[ability] for ability in STATS) != official_scores:
        raise ValueError(f"Transcription ability scores for {name} differ from the official PDF")
    fields["Armor Class"], fields["Hit Points"] = official_ac, official_hp
    ac = int(re.match(r"\d+", fields["Armor Class"])[0])
    armortype = fields["Armor Class"][len(str(ac)):].strip()
    if armortype.startswith("(") and armortype.endswith(")"):
        armortype = armortype[1:-1]
    hit_points = re.match(r"(?P<hp>\d+) *(?:\((?P<hitdice>[^)]+)\))?", fields["Hit Points"])
    hp = int(hit_points["hp"]) if hit_points else 1
    hitdice = visible(hit_points["hitdice"] or str(hp)) if hit_points else fields["Hit Points"]
    senses = fields.get("Senses", "")
    passive = re.search(r"passive Perception (\d+)", senses)
    senses = re.sub(r"(?:, *)?passive Perception \d+", "", senses).strip()
    damage_fields = {"resist": "Damage Resistances", "immune": "Damage Immunities", "vuln": "Damage Vulnerabilities"}
    display = {label: [fields[key]] for label, key in damage_fields.items() if fields.get(key)}
    resists = {label: resistances(fields[key]) for label, key in damage_fields.items() if fields.get(key)}
    groups = action_groups(block)
    if hit_points is None:
        groups.setdefault("traits", []).append({"name": "Variable Hit Points", "desc": fields["Hit Points"]})
    attacks_out = [monster_action(action, kind) for key, kind in (
        ("actions", 1), ("bonus_actions", 3), ("reactions", 4), ("legactions", 9),
    ) for action in groups.get(key, [])]
    add_multiattack(groups.get("actions", []), attacks_out)
    names = fields.get("Languages", "")
    languages = names.split(", ") if names not in {"", "—", "–", "-"} else []
    legendary = re.search(r"can take (\d+) legendary actions", block)
    return {
        "id": entity_id, "source": SOURCE, "isFree": True, "page": None, "url": None, "name": name,
        "size": size, "race": race or kind, "alignment": alignment, "ac": ac, "armortype": armortype,
        "hp": hp, "hitdice": hitdice.replace("−", "-"), "speed": fields["Speed"], "ability_scores": stats,
        "saves": saves, "skills": skills, "cr": cr, "xp": int(xp.replace(",", "")), "senses": senses,
        "passiveperc": int(passive[1]) if passive else 10 + skills["perception"]["value"],
        "condition_immune": [part for part in fields.get("Condition Immunities", "").split(", ") if part],
        "display_resists": display, "resistances": resists, "languages": languages,
        **{key: groups.get(key, []) for key in ("traits", "actions", "reactions", "legactions", "bonus_actions", "mythic_actions")},
        "la_per_round": int(legendary[1]) if legendary else 0, "attacks": attacks_out,
        "spellbook": monster_spellbook(groups.get("traits", []), stats, spell_index),
        "proper": False, "image_url": None, "token_free": None, "token_sub": None,
    }


def official_spell_classes(text):
    spell_lists = text.split("\nSpell Lists\n", 1)[1].split("\nSpell Descriptions\n", 1)[0]
    current_class = ""
    classes = {}
    for raw_line in spell_lists.split("\n"):
        line = " ".join(raw_line.split())
        if match := re.fullmatch(r"(Bard|Cleric|Druid|Paladin|Ranger|Sorcerer|Warlock|Wizard) Spells", line):
            current_class = match[1]
        elif current_class and line and not (line.endswith(" Level") or line.startswith(("Cantrips", "System Reference Document"))):
            classes.setdefault(slug(line), []).append(current_class)
    return classes


def official_monster_stats(text, monsters):
    names = {slug(name) for name, _ in monsters}
    lines = [" ".join(line.split()) for line in text.split("\n")]
    stats = {}
    for index, line in enumerate(lines[:-1]):
        key = slug(line)
        if key not in names or not re.match(r"^(Tiny|Small|Medium|Large|Huge|Gargantuan)\b", lines[index + 1]):
            continue
        ac = next((j for j in range(index + 1, index + 5) if lines[j].startswith("Armor Class ")), None)
        if ac is None:
            continue
        hp = next((j for j in range(ac + 1, ac + 4) if lines[j].startswith("Hit Points ")), None)
        block = " ".join(lines[ac:ac + 20])
        scores = re.search(r"STR DEX CON INT WIS CHA ((?:\d+ \([+−-]\d+\) *){6})", block)
        if hp is None or scores is None or key in stats:
            raise ValueError(f"Could not uniquely find the official stat header for {line}")
        values = tuple(int(v) for v in re.findall(r"(\d+) \(", scores[1]))
        stats[key] = (lines[ac].removeprefix("Armor Class "), lines[hp].removeprefix("Hit Points "), values)
    if names != stats.keys():
        raise ValueError(f"Missing official stat headers: {', '.join(sorted(names - stats.keys()))}")
    return stats


def build(source_path, official_text_path, destination):
    source_bytes = source_path.read_bytes()
    if hashlib.sha256(source_bytes).hexdigest() != TRANSCRIPT_SHA256:
        raise ValueError(f"Expected the pinned transcript from revision {REVISION}")
    source = source_bytes.decode("utf-8")
    # Raw PDF text keeps page columns in reading order and embeds CRs within lines.
    official = official_text_path.read_bytes().decode("utf-8")
    class_lists = official_spell_classes(official)
    spells, monsters = [], []
    for name, body in sections(source):
        if "**Casting Time:**" in body and re.search(r"^\*\*Components?:\*\*", body, re.M):
            spells.append(spell_record(name, body, class_lists[slug(name)]))
        if all(f"**{name}**" in body for name in ("Armor Class", "Hit Points", "Challenge")):
            monsters.append((name, body))
    spell_index = {slug(record["data"]["name"]): record["data"] for record in spells}
    stat_headers = official_monster_stats(official, monsters)
    monsters = [monster_record(name, block, 510_000 + index, spell_index, stat_headers[slug(name)]) for index, (name, block) in
                enumerate(sorted(monsters), start=1)]
    if (len(spells), len(monsters)) != (319, 319):
        raise ValueError(f"Unexpected pinned catalog size: {len(spells)} spells, {len(monsters)} monsters")
    if len({item["id"] for item in spells}) != len(spells):
        raise ValueError("Duplicate spell identifiers")
    destination.mkdir(parents=True, exist_ok=True)
    for key, data in [("spells", spells), ("monsters", monsters)]:
        (destination / f"srd51-{key}.json").write_text(
            json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")


def main():
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("transcript", type=Path, help=f"cc-srd5.md from palikhov/cc-srd5-1 at {REVISION}")
    args.add_argument("official_text", type=Path, help="Official CC SRD 5.1 PDF exported with pdftotext -raw")
    args.add_argument("--dest", type=Path, default=Path(__file__).resolve().parents[2] / "dist" / "fixtures")
    options = args.parse_args()
    build(options.transcript, options.official_text, options.dest)


if __name__ == "__main__":
    main()
