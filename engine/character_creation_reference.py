"""Read-only Acolyte background reference from the 2014 CC SRD."""

from disnake import Embed
from utils.argparser import argsplit

from srd import SRD_PDF

# Adapted from SRD 5.1, Wizards of the Coast, under CC BY 4.0.
NAME = "Acolyte"
FIELDS = (
    ("Skill Proficiencies", "Insight, Religion"),
    ("Languages", "Two of your choice"),
    ("Equipment", "A holy symbol, a prayer book or prayer wheel, five sticks of incense, vestments, common clothes, and a pouch with 15 gp."),
    ("Shelter of the Faithful",
     "You can lead your faith's ceremonies. Its temples and shrines offer you and your companions healing and care at no charge if you supply any spell material components. The faithful support only you at a modest lifestyle. At a temple where you have ties, you can live there and ask local priests for help that does not put them in danger, while you are in good standing."),
    ("Suggested Characteristics",
     "Consider how your faith, its teachings, and its community shaped your personality, ideals, bonds, and flaws. See the linked SRD for the suggested tables."),
)


async def lookup_character_creation_reference(ctx, raw):
    query = " ".join(argsplit(raw)).strip()
    if not query:
        await ctx.send(f"Use `{ctx.prefix}background {NAME}`. {NAME} is the bundled SRD 5.1 background.")
        return

    private = bool(ctx.guild and (await ctx.get_server_settings()).lookup_pm_result)
    title = await ctx.choose(
        [NAME], query, str, "background", fuzzy=False, private=private,
        missing=f"No offline background matched {query!r}. The bundled 2014 entry is {NAME}.",
    )
    embed = Embed(title=title, url=f"{SRD_PDF}#page=61")
    for field, value in FIELDS:
        embed.add_field(name=field, value=value, inline=False)
    embed.set_footer(text="Background · 2014 rules · SRD 5.1 · Wizards of the Coast · CC BY 4.0")
    destination = ctx.author if private else ctx
    await destination.send(embed=embed)
