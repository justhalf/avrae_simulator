"""Build native action exports adapted from the SRD 5.1 combat and weapon rules."""

import json
from pathlib import Path
import re

SOURCE = "SRD 5.1"
TARGET = Path(__file__).resolve().parents[1] / "dist" / "fixtures" / "srd51-actions.json"
# The last three fields are properties, versatile die, and kind (melee by default).
WEAPONS = [
    ("Club", "1d4", "bludgeoning", "light"),
    ("Dagger", "1d4", "piercing", "finesse, light, thrown (20/60 ft.)"),
    ("Greatclub", "1d8", "bludgeoning", "two-handed"),
    ("Handaxe", "1d6", "slashing", "light, thrown (20/60 ft.)"),
    ("Javelin", "1d6", "piercing", "thrown (30/120 ft.)"),
    ("Light Hammer", "1d4", "bludgeoning", "light, thrown (20/60 ft.)"),
    ("Mace", "1d6", "bludgeoning", ""),
    ("Quarterstaff", "1d6", "bludgeoning", "versatile", "1d8"),
    ("Sickle", "1d4", "slashing", "light"),
    ("Spear", "1d6", "piercing", "thrown (20/60 ft.), versatile", "1d8"),
    ("Light Crossbow", "1d8", "piercing", "ammunition (80/320 ft.), loading, two-handed", None, "ranged"),
    ("Dart", "1d4", "piercing", "finesse, thrown (20/60 ft.)", None, "ranged"),
    ("Shortbow", "1d6", "piercing", "ammunition (80/320 ft.), two-handed", None, "ranged"),
    ("Sling", "1d4", "bludgeoning", "ammunition (30/120 ft.)", None, "ranged"),
    ("Battleaxe", "1d8", "slashing", "versatile", "1d10"),
    ("Flail", "1d8", "bludgeoning", ""),
    ("Glaive", "1d10", "slashing", "heavy, reach, two-handed"),
    ("Greataxe", "1d12", "slashing", "heavy, two-handed"),
    ("Greatsword", "2d6", "slashing", "heavy, two-handed"),
    ("Halberd", "1d10", "slashing", "heavy, reach, two-handed"),
    ("Lance", "1d12", "piercing", "reach, special"),
    ("Longsword", "1d8", "slashing", "versatile", "1d10"),
    ("Maul", "2d6", "bludgeoning", "heavy, two-handed"),
    ("Morningstar", "1d8", "piercing", ""),
    ("Pike", "1d10", "piercing", "heavy, reach, two-handed"),
    ("Rapier", "1d8", "piercing", "finesse"),
    ("Scimitar", "1d6", "slashing", "finesse, light"),
    ("Shortsword", "1d6", "piercing", "finesse, light"),
    ("Trident", "1d6", "piercing", "thrown (20/60 ft.), versatile", "1d8"),
    ("War Pick", "1d8", "piercing", ""),
    ("Warhammer", "1d8", "bludgeoning", "versatile", "1d10"),
    ("Whip", "1d4", "slashing", "finesse, reach"),
    ("Blowgun", "1", "piercing", "ammunition (25/100 ft.), loading", None, "ranged"),
    ("Hand Crossbow", "1d6", "piercing", "ammunition (30/120 ft.), light, loading", None, "ranged"),
    ("Heavy Crossbow", "1d10", "piercing", "ammunition (100/400 ft.), heavy, loading, two-handed", None, "ranged"),
    ("Longbow", "1d8", "piercing", "ammunition (150/600 ft.), heavy, two-handed", None, "ranged"),
]
TACTICAL_PREVIEWS = {
    "Attack": "Make a melee or ranged attack.",
    "Cast a Spell": "Use !cast with the spell name.",
    "Dash": "Gain extra movement equal to your speed this turn.",
    "Disengage": "Move without provoking opportunity attacks this turn.",
    "Dodge": "Improve your defense and Dexterity saves until your next turn.",
    "Help": "Give an ally advantage on a qualifying check or attack.",
    "Ready": "Use your reaction when a trigger you specify occurs.",
    "Use an Object": "Use an object that requires an action or an extra interaction.",
}

# Rules from the CC BY 4.0 SRD 5.1, with document navigation links removed.
SRD_ACTION_RULES = {
    "Attack": (
        "The most common action to take in combat is the Attack action, whether you are swinging a "
        "sword, firing an arrow from a bow, or brawling with your fists.\n"
        "\n"
        "With this action, you make one melee or ranged attack. See the \"Making an Attack\" section "
        "for the rules that govern attacks.\n"
        "\n"
        "Certain features, such as the Extra Attack feature of the fighter, allow you to make more "
        "than one attack with this action."
    ),
    "Cast a Spell": (
        "Spellcasters such as wizards and clerics, as well as many monsters, have access to spells "
        "and can use them to great effect in combat. Each spell has a casting time, which specifies "
        "whether the caster must use an action, a reaction, minutes, or even hours to cast the "
        "spell. Casting a spell is, therefore, not necessarily an action. Most spells do have a "
        "casting time of 1 action, so a spellcaster often uses his or her action in combat to cast "
        "such a spell."
    ),
    "Dash": (
        "When you take the Dash action, you gain extra movement for the current turn. The increase "
        "equals your speed, after applying any modifiers. With a speed of 30 feet, for example, you "
        "can move up to 60 feet on your turn if you dash.\n"
        "\n"
        "Any increase or decrease to your speed changes this additional movement by the same "
        "amount. If your speed of 30 feet is reduced to 15 feet, for instance, you can move up to "
        "30 feet this turn if you dash."
    ),
    "Disengage": (
        "If you take the Disengage action, your movement doesn't provoke opportunity attacks for "
        "the rest of the turn."
    ),
    "Dodge": (
        "When you take the Dodge action, you focus entirely on avoiding attacks. Until the start of "
        "your next turn, any attack roll made against you has disadvantage if you can see the "
        "attacker, and you make Dexterity saving throws with advantage. You lose this benefit if "
        "you are incapacitated or if your speed drops to 0."
    ),
    "Help": (
        "You can lend your aid to another creature in the completion of a task. When you take the "
        "Help action, the creature you aid gains advantage on the next ability check it makes to "
        "perform the task you are helping with, provided that it makes the check before the start "
        "of your next turn.\n"
        "\n"
        "Alternatively, you can aid a friendly creature in attacking a creature within 5 feet of "
        "you. You feint, distract the target, or in some other way team up to make your ally's "
        "attack more effective. If your ally attacks the target before your next turn, the first "
        "attack roll is made with advantage."
    ),
    "Hide": (
        "When you take the Hide action, you make a Dexterity (Stealth) check in an attempt to hide, "
        "following the rules for hiding. If you succeed, you gain certain benefits, as described in "
        "the \"Unseen Attackers and Targets\" section."
    ),
    "Ready": (
        "Sometimes you want to get the jump on a foe or wait for a particular circumstance before "
        "you act. To do so, you can take the Ready action on your turn, which lets you act using "
        "your reaction before the start of your next turn.\n"
        "\n"
        "First, you decide what perceivable circumstance will trigger your reaction. Then, you "
        "choose the action you will take in response to that trigger, or you choose to move up to "
        "your speed in response to it. Examples include \"If the cultist steps on the trapdoor, I'll "
        "pull the lever that opens it,\" and \"If the goblin steps next to me, I move away.\"\n"
        "\n"
        "When the trigger occurs, you can either take your reaction right after the trigger "
        "finishes or ignore the trigger. Remember that you can take only one reaction per round.\n"
        "\n"
        "When you ready a spell, you cast it as normal but hold its energy, which you release with "
        "your reaction when the trigger occurs. To be readied, a spell must have a casting time of "
        "1 action, and holding onto the spell's magic requires concentration. If your concentration "
        "is broken, the spell dissipates without taking effect. For example, if you are "
        "concentrating on the *web* spell and ready *magic missile*, your *web* spell ends, and if "
        "you take damage before you release *magic missile* with your reaction, your concentration "
        "might be broken."
    ),
    "Search": (
        "When you take the Search action, you devote your attention to finding something. Depending "
        "on the nature of your search, the GM might have you make a Wisdom (Perception) check or an "
        "Intelligence (Investigation) check."
    ),
    "Use an Object": (
        "You normally interact with an object while doing something else, such as when you draw a "
        "sword as part of an attack. When an object requires your action for its use, you take the "
        "Use an Object action. This action is also useful when you want to interact with more than "
        "one object on your turn."
    ),
    "Unarmed Strike": (
        "Instead of using a weapon to make a melee weapon attack, you can use an **unarmed "
        "strike:** a punch, kick, head-butt, or similar forceful blow (none of which count as "
        "weapons). On a hit, an unarmed strike deals bludgeoning damage equal to 1 + your Strength "
        "modifier. You are proficient with your unarmed strikes."
    ),
    "Grapple": (
        "When you want to grab a creature or wrestle with it, you can use the Attack action to make "
        "a special melee attack, a grapple. If you're able to make multiple attacks with the Attack "
        "action, this attack replaces one of them.\n"
        "\n"
        "The target of your grapple must be no more than one size larger than you and must be "
        "within your reach. Using at least one free hand, you try to seize the target by making a "
        "grapple check instead of an attack roll: a Strength (Athletics) check contested by the "
        "target's Strength (Athletics) or Dexterity (Acrobatics) check (the target chooses the "
        "ability to use). If you succeed, you subject the target to the grappled condition. The "
        "condition specifies the things that end it, and you can release the target whenever you "
        "like (no action required).\n"
        "\n"
        "***Escaping a Grapple.*** A grappled creature can use its action to escape. To do so, it "
        "must succeed on a Strength (Athletics) or Dexterity (Acrobatics) check contested by your "
        "Strength (Athletics) check.\n"
        "\n"
        "***Moving a Grappled Creature.*** When you move, you can drag or carry the grappled "
        "creature with you, but your speed is halved, unless the creature is two or more sizes "
        "smaller than you."
    ),
    "Shove": (
        "Using the Attack action, you can make a special melee attack to shove a creature, either "
        "to knock it prone or push it away from you. If you're able to make multiple attacks with "
        "the Attack action, this attack replaces one of them.\n"
        "\n"
        "The target must be no more than one size larger than you and must be within your reach. "
        "Instead of making an attack roll, you make a Strength (Athletics) check contested by the "
        "target's Strength (Athletics) or Dexterity (Acrobatics) check (the target chooses the "
        "ability to use). If you win the contest, you either knock the target prone or push it 5 "
        "feet away from you."
    ),
    "Lance": (
        "You have disadvantage when you use a lance to attack a target within 5 feet of you. Also, "
        "a lance requires two hands to wield when you aren't mounted."
    ),
    "Net": (
        "A Large or smaller creature hit by a net is restrained until it is freed. A net has no "
        "effect on creatures that are formless, or creatures that are Huge or larger. A creature "
        "can use its action to make a DC 10 Strength check, freeing itself or another creature "
        "within its reach on a success. Dealing 5 slashing damage to the net (AC 10) also frees the "
        "creature without harming it, ending the effect and destroying the net.\n"
        "\n"
        "When you use an action, bonus action, or reaction to attack with a net, you can make only "
        "one attack regardless of the number of attacks you can normally make."
    ),
}

SRD_WEAPON_PROPERTIES = {
    "ammunition": (
        "You can use a weapon that has the ammunition property to make a ranged attack only if you "
        "have ammunition to fire from the weapon. Each time you attack with the weapon, you expend "
        "one piece of ammunition. Drawing the ammunition from a quiver, case, or other container is "
        "part of the attack (you need a free hand to load a one-handed weapon). At the end of the "
        "battle, you can recover half your expended ammunition by taking a minute to search the "
        "battlefield.\n"
        "\n"
        "If you use a weapon that has the ammunition property to make a melee attack, you treat the "
        "weapon as an improvised weapon. A sling must be loaded to deal any damage when used in "
        "this way."
    ),
    "finesse": (
        "When making an attack with a finesse weapon, you use your choice of your Strength or "
        "Dexterity modifier for the attack and damage rolls. You must use the same modifier for "
        "both rolls."
    ),
    "heavy": (
        "Small creatures have disadvantage on attack rolls with heavy weapons. A heavy weapon's "
        "size and bulk make it too large for a Small creature to use effectively."
    ),
    "light": (
        "A light weapon is small and easy to handle, making it ideal for use when fighting with two "
        "weapons."
    ),
    "loading": (
        "Because of the time required to load this weapon, you can fire only one piece of "
        "ammunition from it when you use an action, bonus action, or reaction to fire it, "
        "regardless of the number of attacks you can normally make."
    ),
    "range": (
        "A weapon that can be used to make a ranged attack has a range in parentheses after the "
        "ammunition or thrown property. The range lists two numbers. The first is the weapon's "
        "normal range in feet, and the second indicates the weapon's long range. When attacking a "
        "target beyond normal range, you have disadvantage on the attack roll. You can't attack a "
        "target beyond the weapon's long range."
    ),
    "reach": (
        "This weapon adds 5 feet to your reach when you attack with it, as well as when determining "
        "your reach for opportunity attacks with it."
    ),
    "special": (
        "A weapon with the special property has unusual rules governing its use, explained in the "
        "weapon's description (see \"Special Weapons\")."
    ),
    "thrown": (
        "If a weapon has the thrown property, you can throw the weapon to make a ranged attack. If "
        "the weapon is a melee weapon, you use the same ability modifier for that attack roll and "
        "damage roll that you would use for a melee attack with the weapon. For example, if you "
        "throw a handaxe, you use your Strength, but if you throw a dagger, you can use either your "
        "Strength or your Dexterity, since the dagger has the finesse property."
    ),
    "two-handed": (
        "This weapon requires two hands when you attack with it."
    ),
    "versatile": (
        "This weapon can be used with one or two hands. A damage value in parentheses appears with "
        "the property—the damage when the weapon is used with two hands to make a melee attack."
    ),
}

def node_text(text, title="Rules"):
    return {"type": "text", "text": text, "title": title}

def target(which, effects):
    return {"type": "target", "target": which, "effects": effects}

def attack(bonus, hit):
    return {"type": "attack", "attackBonus": bonus, "hit": hit, "miss": []}

def rules_nodes(text):
    nodes = []
    while len(text) > 1020:
        cut = text.rfind("\n\n", 510, 1021)
        if cut == -1:
            cut = text.rfind(" ", 510, 1021)
        cut = cut if cut != -1 else 1020
        nodes.append(node_text(text[:cut].rstrip(), "Rules (continued)" if nodes else "Rules"))
        text = text[cut:].lstrip()
    return [*nodes, node_text(text, "Rules (continued)" if nodes else "Rules")]

def record(name, category, coverage, summary, tree, *, rules=None, proper=True):
    slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
    return {
        "id": f"srd51-action-{slug}",
        "source": SOURCE,
        "category": category,
        "automationCoverage": coverage,
        "builtIn": True,
        "data": {
            "_v": 2, "name": name, "activation_type": 1, "proper": proper,
            "verb": "uses" if proper else "attacks with", "list_display_override": summary,
            "automation": [*tree, *rules_nodes(rules or SRD_ACTION_RULES[name])],
        },
    }

def damage(die, modifier, dtype):
    if die.isdigit():
        dice = "{" + f"max(0, {die} + ({modifier}))" + "}"
    else:
        dice = f"{die}+{{{modifier}}}"
    return {"type": "damage", "damage": f"{dice} [{dtype}]"}

def signed(expression):
    return "{'+' if " + expression + " >= 0 else ''}{" + expression + "}"

def damage_preview(die, modifier, dtype):
    amount = "{" + f"max(0, {die} + ({modifier}))" + "}" if die.isdigit() else die + signed(modifier)
    return f"{amount} [{dtype}]"

def weapon(name, die, dtype, properties, versatile=None, kind="melee"):
    finesse = "finesse" in properties
    modifier = "dexterityMod" if kind == "ranged" else "strengthMod"
    default_modifier = "max(strengthMod, dexterityMod)" if finesse else modifier
    if finesse:
        modifier = ("(strengthMod if 'str' in choice else dexterityMod if 'dex' in choice "
                    "else max(strengthMod, dexterityMod))")
    bonus = f"proficiencyBonus + {modifier}"
    details = [f"{die} {dtype} damage plus the attack ability modifier on a hit."]
    if properties:
        details.append(f"{properties[:1].upper()}{properties[1:]}.")
    if finesse:
        details.append("Uses the higher of Strength and Dexterity by default. Use -choice str or -choice dex to choose.")
    if versatile:
        details.append(f"Use -choice two-handed for {versatile}.")
    summary = f"{signed(f'proficiencyBonus + {default_modifier}')} to hit · {damage_preview(die, default_modifier, dtype)}"
    if versatile:
        summary += f" · {damage_preview(versatile, default_modifier, dtype)} two-handed"
    keys = [property_text.split(" (", 1)[0] for property_text in properties.split(", ") if property_text]
    if "ammunition" in keys or "thrown" in keys:
        keys.append("range")
    property_rules = [f"**{key.title()}.** {SRD_WEAPON_PROPERTIES[key]}" for key in keys if key != "special"]
    if name == "Lance":
        property_rules.append(SRD_ACTION_RULES[name])
    rules = "\n\n".join([" ".join(details), *property_rules])
    hit = [damage(die, modifier, dtype)]
    if versatile:
        hit = [{"type": "condition", "condition": "'two-handed' in choice", "errorBehaviour": "false",
                "onTrue": [damage(versatile, modifier, dtype)], "onFalse": hit}]
    return record(name, "Weapons", "partial", summary, [target("all", [attack(bonus, hit)])],
                  rules=rules, proper=False)

def unarmed():
    summary = f"{signed('proficiencyBonus + strengthMod')} to hit · {damage_preview('1', 'strengthMod', 'bludgeoning')}"
    hit = [damage("1", "strengthMod", "bludgeoning")]
    return record("Unarmed Strike", "Combat actions", "partial", summary,
                  [target("all", [attack("proficiencyBonus + strengthMod", hit)])])

def net():
    outcome = "A qualifying Large or smaller creature is restrained until freed. Check that it has a solid form, then resolve or remove the condition and escape manually."
    summary = f"{signed('proficiencyBonus + dexterityMod')} to hit · restrains instead of dealing damage"
    rules = "Range 5/15 feet.\n\n" + SRD_ACTION_RULES["Net"]
    return record("Net", "Weapons", "partial", summary, [target("all", [
        attack("proficiencyBonus + dexterityMod", [node_text(outcome, "Hit")])])],
                  rules=rules, proper=False)

def contested(name, summary, outcome):
    # Native Check sees success from the target's perspective. A tie preserves the current situation.
    contest = {
        "type": "check", "ability": ["athletics", "acrobatics"], "contestAbility": "athletics",
        "contestTie": "success",
        "success": [node_text("Target resists. A tie leaves the situation unchanged.", "Contest")],
        "fail": [node_text(outcome, "Contest")],
    }
    return record(name, "Combat actions", "partial", summary, [target("all", [contest])])

def main():
    entries = [unarmed(), *(weapon(*row) for row in WEAPONS), net()]
    entries.extend(record(name, "Combat actions", "reference", preview, [])
                   for name, preview in TACTICAL_PREVIEWS.items())
    entries.extend([
        record("Hide", "Combat actions", "partial",
               "Dexterity (Stealth) check.",
               [target("self", [{"type": "check", "ability": "stealth"}])]),
        record("Search", "Combat actions", "partial",
               "Wisdom (Perception) check. Use -ability investigation for Intelligence (Investigation).",
               [target("self", [{"type": "check", "ability": "perception"}])],
               rules=SRD_ACTION_RULES["Search"] + "\n\nUse -ability investigation to roll Investigation."),
        contested("Grapple", "Athletics vs. Athletics or Acrobatics. Grapple on a win.",
                  "On a win, apply Grappled manually. The target must be within reach and no more than one size larger than you."),
        contested("Shove", "Athletics vs. Athletics or Acrobatics. Push or knock prone on a win.",
                  "On a win, knock the target prone or move it 5 feet away. Apply the condition or movement manually."),
    ])
    entries.sort(key=lambda entry: entry["data"]["name"].casefold())
    TARGET.write_text(json.dumps(entries, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"{len(entries)} SRD 5.1 actions")

if __name__ == "__main__":
    main()
