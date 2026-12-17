"""Package the simulator adapter for the hosted Web Worker."""

from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

SOURCE = Path(__file__).resolve().parent
DIST = SOURCE.parent / "dist"
TARGET = DIST / "engine" / "simulator-adapter.zip"
MODULES = ("native_dispatch.py", "initiative_routes.py", "sheet_routes.py",
           "bridge.py", "localstate.py", "router.py", "command_help.py", "settings_menu.py", "server_settings_menu.py", "action_descriptions.py",
           "chooser.py", "character_creation_reference.py", "local_tomes.py", "conditions.py", "command_extras.py", "srd.py", "initiative_parity.py",
           "character_commands.py", "customization_local.py", "counter_setup.py", "initiative_health.py", "embed_media.py", "stat_settings.py", "monster_favorites.py")
FIXTURES = ("command-coverage.json", "srd51-actions.json", "srd51-monsters.json")

with ZipFile(TARGET, "w") as archive:
    inputs = [*(SOURCE / filename for filename in MODULES), *(DIST / "fixtures" / name for name in FIXTURES)]
    for path in inputs:
        archive.writestr(ZipInfo(path.name), path.read_bytes(), compress_type=ZIP_DEFLATED)
