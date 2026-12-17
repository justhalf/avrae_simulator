"""Check the browser inventory, help text and the adapter actually shipped to the worker."""
from collections import Counter
import json
from pathlib import Path
import re
from zipfile import ZipFile

from build_command_coverage import AVRAE_RELEASES, LOCAL_BEHAVIOR, OUT_OF_SCOPE, PARTIAL_GAPS, coverage, local_forms


def main():
    root = Path(__file__).resolve().parents[1]
    fixtures = root / "dist/fixtures"
    inventory = json.loads((fixtures / "command-coverage.json").read_text())
    assert inventory.get("avraeVersion") == AVRAE_RELEASES[inventory["commit"]]
    rows = inventory["commands"]
    assert Counter(row["kind"] for row in rows) == {"prefix": 254, "slash": 18}, "Check the pinned registry"
    assert len({(row["kind"], row["path"]) for row in rows}) == len(rows), "Duplicate command"
    prefixes = {row["path"] for row in rows if row["kind"] == "prefix"}
    assert LOCAL_BEHAVIOR.keys() | OUT_OF_SCOPE.keys() <= prefixes
    assert PARTIAL_GAPS.keys() <= LOCAL_BEHAVIOR.keys()
    for row in rows:
        path, kind = row["path"], row["kind"]
        status, note = coverage(path, kind)
        assert (status, note) == (row["status"], row["note"]), (path, kind, "coverage or help drift")
        assert row["localInvocations"] == local_forms(status, row["invocations"]), (path, "aliases")
        expected = PARTIAL_GAPS[path] if status == "partial" else None
        assert row.get("gaps") == expected and (expected is None or expected.strip()), (path, "gaps")

    tracker = (root / "dist/js/tracker.js").read_text()
    ids = re.findall(r'\{id: "([^"]+)"', tracker)
    assert ids and len(ids) == len(set(ids)), "Check for duplicate delivery checklist IDs"

    with ZipFile(root / "dist/engine/simulator-adapter.zip") as archive:
        modules = {p.name for p in (root / "engine").glob("*.py") if p.name != "build.py"}
        assert modules == {name for name in archive.namelist() if name.endswith(".py")}, "Check engine/build.py"
        assert "command-coverage.json" in archive.namelist()
        for name in archive.namelist():
            path = (root / "engine" if name.endswith(".py") else fixtures) / name
            assert archive.read(name) == path.read_bytes(), f"Stale {name}. Run python3 engine/build.py"
    print(f"PASS {len(rows)} command entries and {len(modules)} packaged modules")


if __name__ == "__main__":
    main()
