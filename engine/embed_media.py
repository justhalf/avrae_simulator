"""Preserve media URLs supplied to native embed commands."""

from cogs5e.pbpUtils import PBPUtils
from utils.argparser import argparse


def add_media(message, args, *, include_image=False):
    embed = message.get("embed")
    if embed is None:
        return
    names = ("thumb", "image") if include_image else ("thumb",)
    for name in names:
        url = args.last(name, type_=lambda value: value)
        if isinstance(url, str) and url.strip():
            field = "thumbnail" if name == "thumb" else "image"
            embed[field] = {"url": url}


async def send_embed(ctx, embed, args, **kwargs):
    await ctx.send(embed=embed, **kwargs)
    add_media(ctx.messages[-1], args)


async def create_embed(ctx, raw):
    await PBPUtils.embed.callback(None, ctx, args=raw)
    add_media(ctx.messages[-1], argparse(raw), include_image=True)
