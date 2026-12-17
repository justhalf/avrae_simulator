"""Offline condition lookups for the 2014 rules."""

from disnake import Embed

from cogs5e.models.errors import InvalidArgument
from srd import SRD_PDF
from utils.argparser import argsplit

# Paraphrased from Appendix PH-A of Wizards of the Coast's SRD 5.1 (CC BY 4.0).
CONDITIONS = {
    "Blinded": (
        "The creature cannot see and automatically fails ability checks that depend on sight.",
        "Its attack rolls have disadvantage. Attackers have advantage on attack rolls against it.",
    ),
    "Charmed": (
        "The creature cannot attack the charmer or use harmful abilities or magical effects to target the charmer.",
        "The charmer rolls ability checks for social interaction with the creature with advantage.",
    ),
    "Deafened": (
        "The creature cannot hear and automatically fails ability checks that depend on hearing.",
    ),
    "Exhaustion": (
        "Levels accumulate. Each level brings its effect as well as every effect from lower levels.",
        "**1:** Ability checks have disadvantage.",
        "**2:** Speed is halved.",
        "**3:** Attack rolls and saving throws have disadvantage.",
        "**4:** Maximum hit points are halved.",
        "**5:** Speed is 0.",
        "**6:** Death.",
        "An effect that removes exhaustion reduces its level by the stated amount. All these effects end below level 1.",
        "Finishing a long rest removes one level if the creature has eaten and drunk.",
    ),
    "Frightened": (
        "While the source of its fear is within line of sight, the creature has disadvantage on ability checks and attack rolls.",
        "It cannot willingly move closer to the source.",
    ),
    "Grappled": (
        "The creature's speed is 0 and speed bonuses do not help.",
        "The grapple ends if the grappler becomes incapacitated or an effect moves the grappled creature beyond the reach of the grappler or grappling effect.",
    ),
    "Incapacitated": (
        "The creature cannot take an action or a reaction.",
    ),
    "Invisible": (
        "Seeing the creature requires magic or a special sense. It counts as heavily obscured for hiding, but sounds or tracks can reveal its location.",
        "The creature has advantage on attack rolls; attack rolls against it have disadvantage.",
    ),
    "Paralyzed": (
        "The creature is incapacitated and cannot move or speak.",
        "It automatically fails Strength and Dexterity saves.",
        "Attack rolls against it have advantage. A hit is critical if its attacker is within 5 feet.",
    ),
    "Petrified": (
        "The creature and the nonmagical objects it wears or carries become solid, inanimate material, usually stone. Its weight becomes ten times greater and it stops aging.",
        "It is incapacitated, cannot move or speak, and is unaware of its surroundings.",
        "Attack rolls against it have advantage and it automatically fails Strength and Dexterity saves.",
        "It resists all damage and is immune to poison and disease. Existing poisons and diseases are suspended, not removed.",
    ),
    "Poisoned": (
        "The creature has disadvantage on attack rolls and ability checks.",
    ),
    "Prone": (
        "The creature can move only by crawling until it stands, which ends the condition.",
        "Its own attack rolls have disadvantage.",
        "Attack rolls against it have advantage from within 5 feet and disadvantage from farther away.",
    ),
    "Restrained": (
        "The creature's speed is 0 and speed bonuses do not help.",
        "Its attack rolls have disadvantage. Attackers have advantage on attack rolls against it.",
        "It rolls Dexterity saves with disadvantage.",
    ),
    "Stunned": (
        "The creature is incapacitated, cannot move, and can speak only haltingly.",
        "It automatically fails Strength and Dexterity saves. Attack rolls against it have advantage.",
    ),
    "Unconscious": (
        "The creature is incapacitated, cannot move or speak, and is unaware of its surroundings.",
        "It drops anything it holds and falls prone.",
        "It automatically fails Strength and Dexterity saves.",
        "Attack rolls against it have advantage. A hit is critical if its attacker is within 5 feet.",
    ),
}


async def lookup_condition(ctx, raw):
    tokens = argsplit(raw)
    if tokens and tokens[-1] == "2024":
        raise InvalidArgument("Only 2014 rules (SRD 5.1) are available in this simulator.")
    if tokens and tokens[-1] == "2014":
        tokens.pop()
    query = " ".join(tokens).strip()
    url = f"{SRD_PDF}#page=358"
    private = bool(ctx.guild and (await ctx.get_server_settings()).lookup_pm_result)
    if query.casefold() in {"", "condition", "conditions", "condition:"}:
        embed = Embed(title="Conditions", url=url, description=(
            f"Use `{ctx.prefix}condition <name>` to read an entry.\n\n" + " · ".join(CONDITIONS)
        ))
    else:
        qualifier, separator, name = query.partition(":")
        if separator and qualifier.strip().casefold() == "condition":
            query = name.strip()
        name = await ctx.choose(
            CONDITIONS, query, str, "condition", fuzzy=False, missing=f"No local condition matched {query!r}.",
            private=private, label=lambda name: f"Condition: {name}",
        )
        embed = Embed(title=f"Condition: {name}", url=url, description="\n".join(f"• {entry}" for entry in CONDITIONS[name]))
    embed.set_footer(text="2014 rules · SRD 5.1 · Wizards of the Coast · CC BY 4.0")
    destination = ctx.author if private else ctx
    await destination.send(embed=embed)
