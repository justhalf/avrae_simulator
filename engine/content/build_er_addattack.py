"""Build the private simulator's ER attack catalog from an archived !addAttack snapshot."""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
import re
from collections.abc import Iterator
from pathlib import Path

import yaml


SOURCE = "ER attack compendium"
GVAR_UUID = re.compile(r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}")


def id_slug(name: str) -> str:
    separated = re.sub(r"(?<=[a-z])(?=[A-Z])", "-", name)
    return re.sub(r"[^a-z0-9]+", "-", separated.lower()).strip("-")


def parse_documents(text: str, gvar: str) -> list[dict]:
    # Mirrors the archived installer and Avrae's native !a import fences.
    text = text.strip()
    fence = re.fullmatch(r"```(?:json|yaml|yml|py)?\n(.*)\n```", text, flags=re.S)
    data = yaml.safe_load(fence[1] if fence else text)
    documents = data if isinstance(data, list) else [data]
    if not documents or any(
        not isinstance(record, dict)
        or record.get("_v") != 2
        or not isinstance(record.get("name"), str)
        or not isinstance(record.get("automation"), list)
        for record in documents
    ):
        raise ValueError(f"Invalid native attack export in {gvar}")
    return documents


def objects(value) -> Iterator[dict]:
    if isinstance(value, list):
        for item in value:
            yield from objects(item)
    elif isinstance(value, dict):
        yield value
        for item in value.values():
            yield from objects(item)


def dependencies(document: dict, supplied_counters: set[str]) -> dict:
    counters = set()
    slots = set()
    spell_ids = set()
    text_entries = set()
    choice = False
    for node in objects(document["automation"]):
        kind = node.get("type")
        if kind == "counter" and node.get("errorBehaviour") != "ignore":
            counter = node["counter"]
            if isinstance(counter, str) and counter.casefold() not in supplied_counters:
                counters.add(counter)
            elif isinstance(counter, dict) and "slot" in counter:
                slots.add(counter["slot"])
        elif kind == "spell":
            spell_ids.add(node["id"])
        elif kind == "text" and isinstance(node.get("text"), dict):
            text = node["text"]
            text_entries.add((text["id"], text["typeId"]))
        if any(re.search(r"\bchoice\b", node[key]) for key in ("condition", "value", "damage", "dice", "attackBonus")
               if isinstance(node.get(key), str)):
            choice = True
    return {
        "counterNames": sorted(counters, key=str.casefold),
        "spellSlots": sorted(slots, key=str),
        "spellIds": sorted(spell_ids),
        "textEntities": [{"id": item_id, "typeId": type_id} for item_id, type_id in sorted(text_entries)],
        "runtimeChoice": choice,
    }


def build(snapshot: Path) -> list[dict]:
    index = json.loads((snapshot / "compendium.json").read_text(encoding="utf-8"))
    with (snapshot / "source_provenance.csv").open(encoding="utf-8", newline="") as source:
        provenance = {row["gvar_uuid"]: row for row in csv.DictReader(source)}
    records = []
    eligible = [(key, item) for key, item in index.items() if not item.get("args")]
    for key, item in eligible:
        counters = {name: args for name, args in item.get("ccs", {}).items() if args}
        cvars = item.get("cvars", {})
        tags = item.get("tags", [])
        setup = {
            "counters": [{"name": name, "args": args} for name, args in counters.items()],
            "cvars": [{"name": name, "value": value} for name, value in cvars.items()],
        }
        for gvar, description, *conditions in item["attacks"]:
            if not all(conditions):
                continue
            if not GVAR_UUID.fullmatch(gvar):
                raise ValueError(f"Unexpected gvar identifier for {key}")
            # Matches the archive digest: SHA-256 of its UTF-8 text after newline normalization.
            text = (snapshot / "gvars" / f"{gvar}.gvar").read_text(encoding="utf-8")
            digest = hashlib.sha256(text.encode("utf-8")).hexdigest()
            if provenance[gvar]["sha256_utf8"] != digest:
                raise ValueError(f"Archived payload hash mismatch for {key} ({gvar})")
            documents = parse_documents(text, gvar)
            for index_in_gvar, payload in enumerate(documents, start=1):
                dep = dependencies(payload, {name.casefold() for name in counters})
                incomplete = any(setup.values()) or any(dep.values())
                suffix = f"-{index_in_gvar}" if len(documents) > 1 else ""
                records.append({
                    "id": f"er-addattack-{id_slug(key)}-{gvar}{suffix}",
                    "source": SOURCE,
                    "category": ", ".join(tag.title() for tag in tags) or "Compendium",
                    "builtIn": True,
                    **({"automationCoverage": "partial"} if incomplete else {}),
                    "compendium": {
                        "entry": key, "gvar": gvar, "sourceInfo": description,
                        "sha256": digest, "tags": tags, "setup": setup, "dependencies": dep,
                    },
                    "data": payload,
                })
    if len(eligible) != 63 or len(records) != 82 or len({item["id"] for item in records}) != len(records):
        raise ValueError(f"Expected 82 unique actions from 63 entries, found {len(records)} from {len(eligible)}")
    return records


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("snapshot", type=Path, help="Archived directory with compendium.json, source_provenance.csv, and gvars/")
    parser.add_argument("--dest", type=Path, default=Path(__file__).resolve().parents[2] / "dist/fixtures/er-addattack-actions.json")
    args = parser.parse_args()
    records = build(args.snapshot)
    serialized = json.dumps(records, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    args.dest.write_text(serialized + "\n", encoding="utf-8")
    print(f"{len(records)} actions from {len({record['compendium']['entry'] for record in records})} entries.")


if __name__ == "__main__":
    main()
