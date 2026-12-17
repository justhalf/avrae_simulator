"""Browser storage and Discord context adapter for the pinned Avrae engine."""

import hashlib
import json
import math
import random
from collections import Counter, defaultdict
from copy import deepcopy
from types import SimpleNamespace
from uuid import uuid4

# Import the harness first to initialize the native automation module graph.
from engine import Battle, _OfflineCharacter, _OfflineCombat
from aliasing import evaluators
from aliasing.api.combat import SimpleCombat
from counter_setup import (confirm_counter_override, counter_from_profile, counter_groups, counter_key,
                           counter_label, counter_matches, merge_runtime_counters, profile_counter, profile_counters,
                           replace_counters)
from cogs5e.initiative import CombatNotFound, CombatOptions
from cogs5e.initiative.combatant import Combatant, PlayerCombatant
from cogs5e.models.character import Character
from cogs5e.models.errors import InvalidArgument, NoCharacter
from cogs5e.models.sheet.attack import Attack, AttackList
from cogs5e.models.sheet.base import BaseStats
from cogs5e.models.sheet.player import DeathSaves
from cogs5e.models.sheet.spellcasting import SpellbookSpell
from disnake.ext.commands.view import StringView
from gamedata import Spell
from srd import ensure_unarmed_strike, include_combat_defaults
from stat_settings import STAT_DEFAULTS, validate_stat_settings
from utils.constants import SAVE_NAMES, SKILL_MAP, SKILL_NAMES
from utils.settings import ServerSettings
from utils.settings.guild import DEFAULT_DM_ROLE_NAMES
from unittest.mock import patch


SERVER_SWITCHES = {"allow_character_override", "enable_button_selection", "lookup_dm_required", "lookup_pm_dm", "lookup_pm_result"}
SERVER_SELECTORS = {"crit_type", "version"}
DEFAULT_COMMAND_PREFIX = "!"
# Older checkpoints can still carry inline_enabled, but no current command writes it.
RECORDED_SERVER_SETTINGS = SERVER_SWITCHES | SERVER_SELECTORS | STAT_DEFAULTS.keys() | {"command_prefix", "inline_enabled"}


def valid_command_prefix(value):
    return (isinstance(value, str) and 1 <= len(value) <= 16
            and all(char.isprintable() and not char.isspace() and char != "`" for char in value))


async def discard(*args, **kwargs):
    pass


def snowflake(value):
    """Give synthetic identifiers a stable numeric projection for Discord APIs."""
    key = str(value or "")
    if key.isdecimal():
        return int(key)
    return int.from_bytes(hashlib.blake2s(key.encode(), digest_size=6).digest(), "big")


def attack_from(data):
    if not isinstance(data, dict) or not isinstance(data.get("name"), str) or not data["name"].strip():
        raise InvalidArgument("An attack needs a name.")
    if not isinstance(data.get("automation"), list):
        raise InvalidArgument("An attack needs an automation node array.")
    payload = deepcopy(data)
    payload.setdefault("_v", 2)
    return Attack.from_dict(payload)


def spell_from(data):
    if not isinstance(data, dict) or not isinstance(data.get("name"), str) or not data["name"].strip():
        raise InvalidArgument("A spell needs a name.")
    if not isinstance(data.get("level"), int) or not 0 <= data["level"] <= 9:
        raise InvalidArgument("A spell needs a level from 0 to 9.")
    payload = deepcopy(data)
    payload.pop("list_display_override", None)
    return Spell.from_homebrew(payload, "Local tome")


def records(workspace, name):
    return {item["id"]: item for item in workspace.get(name, [])
            if isinstance(item, dict) and item.get("id")}


class Surface(SimpleNamespace):
    __eq__ = object.__eq__
    __hash__ = object.__hash__

    def __str__(self):
        return self.name


class LocalCharacter(_OfflineCharacter):
    async def select_consumable(self, ctx, name):
        if ctx.selected_counter is not None:
            return ctx.selected_counter
        return await ctx.choose(self.consumables, counter_key(name), lambda counter: counter_key(counter.name),
                                "counter", label=counter_label)

    def get_consumable(self, name):
        exact = super().get_consumable(name)
        if exact is not None or not isinstance(name, str):
            return exact
        matches = [counter for counter in self.consumables if counter_key(counter.name) == counter_key(name)]
        return matches[0] if len(matches) == 1 else None

    def remove_known_spell(self, override):
        if override not in self.overrides.spells:
            raise InvalidArgument("This spell is not in the overrides.")
        self.overrides.spells.remove(override)
        # Native serialized characters may also have a same-name base or linked
        # spell. Remove the override (appended last), not the base entry.
        signature = override.to_dict()
        for index in range(len(self.spellbook.spells) - 1, -1, -1):
            spell = self.spellbook.spells[index]
            if spell is override or spell.to_dict() == signature:
                self.spellbook.spells.pop(index)
                break

    def remove_all_known_spells(self):
        for override in list(self.overrides.spells):
            self.remove_known_spell(override)


def player_roles(user, server_id):
    if server_id is None:
        return []
    # Keep legacy DM recognition for imported encounters. Only the per-server
    # Players setting can grant script and tome management permissions.
    roles = []
    for role in user.get("roles") or ():
        name = role.get("name") if isinstance(role, dict) else role
        if isinstance(name, str) and name.casefold() in DEFAULT_DM_ROLE_NAMES:
            role_id = role.get("id") if isinstance(role, dict) else None
            roles.append(SimpleNamespace(id=snowflake(role_id or name), name=name))
    assignments = user.get("serverRoles")
    if isinstance(assignments, dict) and assignments.get(str(server_id)) == "dragonspeaker":
        roles.append(SimpleNamespace(id=snowflake(f"{server_id}:dragonspeaker"), name="Dragonspeaker"))
    return roles


def is_dragonspeaker(ctx):
    return any(role.name == "Dragonspeaker" for role in ctx.author.roles)


def require_dragonspeaker(ctx, resource):
    if not is_dragonspeaker(ctx):
        raise InvalidArgument(f"Only a Dragonspeaker in this server can edit {resource}. Set roles on the Players page.")


class LocalContext:
    def __init__(self, runtime, args, workspace):
        self.runtime = runtime
        self.local = dict(args)
        self.workspace = workspace
        self.channel_key = str(args.get("channelId") or f'dm:{args.get("userId", "local")}')
        self.server_key = args.get("serverId")
        self.user_key = str(args.get("userId") or "local")
        self.conversation = json.dumps([self.server_key, self.channel_key], separators=(",", ":"))
        channel = records(workspace, "channels").get(self.channel_key, {})
        self.character_scope = args.get("characterScope") or channel.get("characterScope")
        self.script_scope = None
        if self.character_scope:
            # Store only edits. In particular, do not copy the bundled MapLib scripts into each replay.
            self.script_scope = runtime.scenario_scripts.setdefault(self.character_scope, {})
            updates = dict(self.script_scope.get("records", {}))
            scripts = [updates.pop(item.get("id"), item) for item in workspace.get("scripts", ())]
            scripts.extend(updates.values())
            self.workspace = {**workspace, "scripts": [item for item in scripts if item is not None]}
        user = records(workspace, "users").get(self.user_key, {})
        user_name = args.get("userName") or user.get("name") or "Local player"
        guild = self.server_key is not None
        self.guild = Surface(id=snowflake(self.server_key), name=args.get("serverName") or "Local server",
                             get_member=self.get_member, query_members=self.query_members) if guild else None
        self.channel = Surface(id=snowflake(self.channel_key),
                               name=args.get("channelName") or ("Avrae" if not guild else "local"),
                               topic=args.get("channelTopic"), send=self.send)
        self.author = Surface(id=snowflake(self.user_key), name=user_name, discriminator="0",
                              display_name=user_name, display_avatar=SimpleNamespace(url=""),
                              mention=f"<@{snowflake(self.user_key)}>", send=self.send_dm, roles=player_roles(user, self.server_key), bot=False)
        self.members = {self.author.id: self.author}
        self.message = SimpleNamespace(id=snowflake(uuid4()), reference=None, delete=discard)
        self.invoked_with = ""
        self.view = StringView("")
        self.messages = []
        self.pending_monster_adds = []
        self.pending_counter_overrides = {}
        self.selected_counter = None
        self.script_updates = {}
        self.character_health_updates = {}
        self.character_deletes = []
        self.scenario_replay = False
        self.legacy_replay_faces = False
        self.replay_stop = None
        self.character_copies = []
        self.initial_characters = {}
        self.active_character_change = None
        self.scoped_character_changes = []
        self.script_deletes = set()
        self.bot = SimpleNamespace(
            user=SimpleNamespace(id=0),
            ddb=SimpleNamespace(get_accessible_entities=self.get_accessible_entities),
            mdb=SimpleNamespace(
                gvars=SimpleNamespace(delegate=SimpleNamespace(find_one=self.find_gvar)),
                svars=SimpleNamespace(delegate=SimpleNamespace(find_one=self.find_svar)),
                random_stats=SimpleNamespace(update_one=discard),
            ),
            get_cog=lambda _: None,
        )

    @property
    def combat(self):
        return self.runtime.combats.get(self.conversation)

    def stage_sheet_health(self, *, character_id=None, **fields):
        """Stage owned edits on the acting sheet, which may be an off-turn character."""
        if self.character_scope:
            return
        character_id = character_id or self.local["characterId"]
        update = self.character_health_updates.setdefault(character_id, {"id": character_id})
        update.update(fields)

    def stage_sheet_settings(self, character, before):
        if self.character_scope:
            return
        character_id = character.upstream
        spec = records(self.workspace, "characters").get(character_id)
        if spec is None or spec.get("ownerId", self.user_key) != self.user_key:
            return
        changed = {name: value for name, value in character.options.dict().items()
                   if not name.startswith("sync_") and before.get(name) != value}
        if changed:
            pending = self.character_health_updates.setdefault(character_id, {"id": character_id})
            pending["settingChanges"] = {**pending.get("settingChanges", {}), **changed}

    def stage_spell_overrides(self, character, before):
        if self.character_scope:
            return
        after = {spell.name: spell.to_dict() for spell in character.overrides.spells}
        changes = {name: after.get(name) for name in before.keys() | after.keys()
                   if before.get(name) != after.get(name)}
        if changes:
            character_id = self.local["characterId"]
            pending = self.character_health_updates.get(character_id, {}).get("spellOverrideChanges", {})
            self.stage_sheet_health(spellOverrideChanges={**pending, **changes})

    def stage_action_overrides(self, changes):
        if not changes or self.character_scope:
            return
        character_id = self.local["characterId"]
        pending = self.character_health_updates.get(character_id, {}).get("actionOverrideChanges", [])
        self.stage_sheet_health(actionOverrideChanges=[*pending, *changes])

    def action_sheet_sources(self):
        character_id = self.local["characterId"]
        spec = records(self.workspace, "characters").get(character_id, {})
        assets = records(self.workspace, "automations")
        linked = {counter_key(assets[item]["data"]["name"]) for item in spec.get("automationIds", spec.get("actionIds", []))
                  if item in assets}
        overrides = list(action_override_seed(spec))
        for change in self.character_health_updates.get(character_id, {}).get("actionOverrideChanges", []):
            overrides = [row for row in overrides if row["name"] != change["name"]]
            if change["value"] is not None:
                overrides.append(change["value"])
        return overrides, linked

    def authored_cvars(self, character_id=None):
        if self.character_scope:
            return {}
        spec = records(self.workspace, "characters").get(character_id or self.local["characterId"], {})
        return cvar_seed(spec)

    def stage_sheet_cvars(self, changes, *, character_id=None):
        if self.character_scope:
            return
        character_id = character_id or self.local["characterId"]
        pending = self.character_health_updates.get(character_id, {})
        next_changes = {**pending.get("cvarChanges", {}), **changes}
        base = self.authored_cvars(character_id)
        next_changes = {key: value for key, value in next_changes.items() if base.get(key) != value}
        if next_changes:
            self.stage_sheet_health(character_id=character_id, cvarChanges=next_changes)
        elif "cvarChanges" in pending:
            pending.pop("cvarChanges")
            if set(pending) == {"id"}:
                self.character_health_updates.pop(character_id)

    def authored_counters(self, character_id=None):
        if self.character_scope:
            return []
        character_id = character_id or self.local["characterId"]
        spec = records(self.workspace, "characters").get(character_id)
        rows = list(profile_counters(spec)) if spec else []
        for delta in self.character_health_updates.get(character_id, {}).get("counterDefinitions", []):
            if "overwriteNames" in delta:
                names = set(delta["overwriteNames"])
                rows = [row for row in rows if row.get("name") not in names]
            else:
                key = counter_key(delta["name"])
                rows = [row for row in rows if counter_key(row.get("name")) != key]
            if delta["profile"] is not None:
                rows.append(delta["profile"])
        return rows

    def stage_sheet_counter_definition(self, name, counter=None, *, preserve_metadata=False,
                                       overwrite_names=None, character_id=None):
        if self.character_scope:
            return
        character_id = character_id or self.local["characterId"]
        pending = self.character_health_updates.get(character_id, {})
        native = counter.to_dict() if counter is not None else None
        delta = {"name": name, "profile": profile_counter(native) if native else None, "native": native}
        if preserve_metadata:
            delta["preserveMetadata"] = True
        if overwrite_names is not None:
            delta["overwriteNames"] = overwrite_names
        fields = {"counterDefinitions": [*pending.get("counterDefinitions", []), delta]}
        if "counterValues" in pending:
            keys = {counter_key(item) for item in [name, *(overwrite_names or [])]}
            fields["counterValues"] = {key: value for key, value in pending["counterValues"].items()
                                       if counter_key(key) not in keys}
        self.stage_sheet_health(character_id=character_id, **fields)

    def stage_sheet_counter_values(self, character, before, *, character_id=None, promote_legacy=False):
        character_id = character_id or self.local["characterId"]
        authored = counter_groups(self.authored_counters(character_id), lambda row: row.get("name"))
        live = counter_groups(character.consumables, lambda counter: counter.name)
        prior = counter_groups(before, lambda counter: counter.name)
        values = {}
        for key, group in live.items():
            changed = [counter for counter in group if counter in before and before[counter] != counter.value]
            previous = prior.get(key, [])
            if not changed and len(group) == len(previous) == 1 and group[0].value != before[previous[0]]:
                changed = group
            if not changed:
                continue
            saved = authored.get(key, [])
            if len(group) > 1 or len(saved) > 1:
                if promote_legacy:
                    pending = self.pending_counter_overrides.setdefault((character_id, key), (character, set()))
                    pending[1].update(changed)
                continue
            if self.character_scope:
                continue
            counter = changed[0]
            if saved:
                values[saved[0]["name"]] = counter.value
            elif promote_legacy:
                self.stage_sheet_counter_definition(counter.name, counter, character_id=character_id)
        if values:
            pending = self.character_health_updates.get(character_id, {}).get("counterValues", {})
            self.stage_sheet_health(character_id=character_id, counterValues={**pending, **values})

    async def confirm_counter_changes(self):
        pending, self.pending_counter_overrides = self.pending_counter_overrides, {}
        sheets = records(self.workspace, "characters")
        for (character_id, key), (character, changed) in pending.items():
            keys = {key}
            live, saved = counter_matches(self, character, keys)
            options = [counter for counter in live if counter in changed]
            if not options or (len(live) <= 1 and len(saved) <= 1):
                continue
            owner = sheets.get(character_id, {}).get("ownerId")
            if owner is None:
                continue

            def counter_state(viewer):
                # The action has already been applied and may have saved other
                # resources before this prompt. Only matching rows are at stake.
                record = records(viewer.workspace, "characters").get(character_id, {})
                active = viewer.runtime.characters.get(viewer.runtime.character_key(character_id, viewer))
                authored = [row for row in viewer.authored_counters(character_id)
                            if counter_key(row.get("name")) == key]
                counters = [row.to_dict() for row in active.consumables if counter_key(row.name) == key] if active else []
                return (viewer.character_scope, record.get("ownerId"), authored, counters,
                        [(role.id, role.name) for role in viewer.author.roles])

            counter = await self.choose(options, key, lambda row: counter_key(row.name), "counter to keep",
                                        label=counter_label, guard=counter_state)
            if await confirm_counter_override(self, live, saved,
                    f"Keep {counter_label(counter)} on {character.name}'s sheet and replace the other matching counters?",
                    guard=counter_state):
                # Returning a reply can save HP or slots and rebuild the live
                # sheet object before the user answers. Keep the confirmed row
                # on that refreshed object so other resource changes survive.
                active = self.runtime.characters[self.runtime.character_key(character_id, self)]
                current, _ = counter_matches(self, active, keys)
                chosen = current[live.index(counter)]
                await replace_counters(self, active, keys, chosen.name, chosen, overwrite=True)
                if not self.character_scope and owner != self.user_key:
                    self.stage_sheet_health(character_id=character_id, encounterOwnerId=owner)
            else:
                await self.send("The counter change stays in Playtest.")

    async def get_combat(self):
        if self.combat is None:
            raise CombatNotFound()
        return self.combat

    async def get_character(self):
        return self.character_for_user(self.local.get("characterId"))

    def character_for_user(self, character_id):
        spec = records(self.workspace, "characters").get(character_id)
        if spec is None:
            raise NoCharacter()
        if "ownerId" in spec and spec["ownerId"] != self.user_key:
            raise InvalidArgument(f"{spec['name']} must be assigned to {self.author.display_name} before use.")
        character = self.runtime.character(character_id, self)
        # A multiline command or alias can switch sheets before joining initiative.
        recorded = self.local.get("recordedCharacterIds")
        if recorded is not None and character_id not in recorded:
            self.initial_characters[character_id] = deepcopy(character.to_dict())
            recorded.append(character_id)
        return character

    async def get_accessible_entities(self, *args):
        return None

    @property
    def scenario_server_key(self):
        return json.dumps([self.character_scope, str(self.server_key)], separators=(",", ":"))

    @property
    def prefix(self):
        if self.character_scope:
            settings = self.runtime.scenario_server_settings.get(self.scenario_server_key, {})
        else:
            settings = self.runtime.server_settings.get(str(self.server_key), {}) if self.guild else {}
        value = settings.get("command_prefix")
        return value if valid_command_prefix(value) else DEFAULT_COMMAND_PREFIX

    def server_setting_overrides(self):
        if self.guild is None:
            return {}
        live = self.runtime.server_settings.get(str(self.server_key), {})
        if not self.character_scope or self.scenario_server_key not in self.runtime.scenario_server_settings:
            return live
        saved = self.runtime.scenario_server_settings[self.scenario_server_key]
        # Older checkpoints did not capture stat configuration. They see live
        # stats until an edit freezes those settings inside the copy.
        excluded = RECORDED_SERVER_SETTINGS if STAT_DEFAULTS.keys() & saved.keys() else (
            RECORDED_SERVER_SETTINGS - STAT_DEFAULTS.keys()
        )
        return {**{key: value for key, value in live.items() if key not in excluded}, **saved}

    def set_server_setting(self, key, value):
        self.set_server_settings({key: value})

    def set_server_settings(self, changes):
        if not changes:
            return
        if not self.character_scope:
            self.runtime.server_settings.setdefault(str(self.server_key), {}).update(changes)
        else:
            states = self.runtime.scenario_server_settings
            saved = states.setdefault(self.scenario_server_key, self.capture_server_settings())
            if STAT_DEFAULTS.keys() & changes.keys() and not STAT_DEFAULTS.keys() & saved.keys():
                saved.update(self.capture_stat_settings())
            saved.update(changes)

    def capture_stat_settings(self):
        overrides = self.server_setting_overrides()
        return deepcopy({key: overrides.get(key, default) for key, default in STAT_DEFAULTS.items()})

    def capture_server_settings(self):
        if self.guild is None:
            return {}
        return {**self.capture_stat_settings(), "command_prefix": self.prefix,
                **{key: value for key, value in self.server_setting_overrides().items()
                   if key in SERVER_SWITCHES | SERVER_SELECTORS}}

    def prepare_server_settings_restore(self, value):
        if not self.character_scope or self.guild is None or value is None:
            return None
        if not isinstance(value, dict) or value.keys() - RECORDED_SERVER_SETTINGS:
            raise InvalidArgument("This scenario has invalid server settings.")
        for key, setting in value.items():
            if (key in SERVER_SWITCHES and type(setting) is not bool
                or key == "command_prefix" and not valid_command_prefix(setting)
                or key == "version" and setting not in ("2014", "2024")
                or key in {"crit_type", "inline_enabled"} and type(setting) is not int):
                raise InvalidArgument("This scenario has invalid server settings.")
        try:
            ServerSettings(guild_id=self.guild.id, **{key: setting for key, setting in value.items()
                                                     if key != "command_prefix"})
            validate_stat_settings({key: setting for key, setting in value.items() if key in STAT_DEFAULTS})
        except (InvalidArgument, ValueError):
            raise InvalidArgument("This scenario has invalid server settings.") from None
        return value

    async def get_server_settings(self):
        defaults = {"lookup_dm_required": False, "version": "2014", **{key: value for key, value in self.server_setting_overrides().items()
                                                  if key != "command_prefix"}}
        return ServerSettings(guild_id=snowflake(self.server_key), **defaults)

    def get_nlp_recorder(self):
        return None

    async def trigger_typing(self):
        return None

    def get_member(self, id_):
        if id_ in self.members:
            return self.members[id_]
        for user in self.workspace.get("users", []):
            if snowflake(user.get("id")) == id_:
                async def send_other(content=None, *, user_id=user["id"], **kwargs):
                    await self.send_dm(content, user_id=user_id, **kwargs)

                name = user.get("name", "Player")
                member = Surface(id=id_, name=name, display_name=name, mention=f"<@{id_}>",
                                 send=send_other, roles=player_roles(user, self.server_key), bot=False)
                self.members[id_] = member
                return member
        return None

    async def query_members(self, user_ids, **kwargs):
        return [user for member_id in user_ids if (user := self.get_member(member_id)) is not None]

    async def send(self, content=None, *, embed=None, text_attachment=None, **kwargs):
        message = {}
        if content is not None:
            content = str(content).replace(self.author.mention, self.author.display_name)
            for user in self.workspace.get("users", []):
                content = content.replace(f'<@{snowflake(user.get("id"))}>', user.get("name", "Local player"))
            message["content"] = content
        if embed is not None:
            message["embed"] = embed.to_dict()
        if text_attachment is not None:
            message["textAttachment"] = text_attachment
        if message:
            self.messages.append(message)
        return SimpleNamespace(id=snowflake(uuid4()), edit=discard, delete=discard)

    async def send_dm(self, content=None, *, user_id=None, **kwargs):
        before = len(self.messages)
        await self.send(content, **kwargs)
        if len(self.messages) != before:
            self.messages[-1].update(destination="dm", userId=user_id or self.user_key)

    def variables(self, kind, owner=None):
        """Copy the selected variable namespace on first use in a replay."""
        live = getattr(self.runtime, kind)
        if self.script_scope is None:
            return live if owner is None else live.setdefault(owner, {})
        if owner is None:
            if kind not in self.script_scope:
                self.script_scope[kind] = deepcopy(live)
            return self.script_scope[kind]
        scoped = self.script_scope.setdefault(kind, {})
        if owner not in scoped:
            scoped[owner] = dict(live.get(owner, {}))
        return scoped[owner]

    def find_svar(self, query):
        value = self.variables("svars", str(self.server_key)).get(query["name"])
        return {"value": value} if value is not None else None

    def find_gvar(self, query):
        address = str(query["key"]).lower()
        entry = self.gvar_script(address)
        if entry is not None:
            local_owner = entry.get("ownerId")
            owner_name = next((person.get("name") for person in self.workspace.get("users", [])
                               if person["id"] == local_owner), entry.get("ownerName"))
            return {
                "value": entry.get("code", ""),
                "owner": str(snowflake(local_owner)) if local_owner else "",
                "owner_name": owner_name,
                "editors": [str(snowflake(editor)) for editor in (entry.get("editorIds") or [])],
                "script_writable": bool(entry.get("scriptWritable")),
            }
        return self.variables("gvars").get(address)

    def gvar_script(self, address):
        return next((entry for entry in self.workspace.get("scripts", []) if entry.get("kind") == "gvar"
                     and str(entry.get("address", "")).lower() == address), None)

    def upsert_script(self, record):
        scripts = self.workspace.setdefault("scripts", [])
        for index, item in enumerate(scripts):
            if item["id"] == record["id"]:
                scripts[index] = record
                break
        else:
            scripts.append(record)
        if self.script_scope is not None:
            self.script_scope.setdefault("records", {})[record["id"]] = record
            return
        self.script_updates[record["id"]] = record
        self.script_deletes.discard(record["id"])

    def remove_scripts(self, records):
        remove = {entry["id"] for entry in records}
        scripts = self.workspace.setdefault("scripts", [])
        scripts[:] = [entry for entry in scripts if entry["id"] not in remove]
        if self.script_scope is not None:
            self.script_scope.setdefault("records", {}).update(dict.fromkeys(remove))
            return
        self.script_deletes.update(remove)
        for record_id in remove:
            self.script_updates.pop(record_id, None)

    def write_gvar(self, address, data):
        key = address.lower()
        # Backups created before the Scripts integration can still contain a
        # separate gvar overlay. The first write merges it into the local record.
        ids = {str(snowflake(person["id"])): person["id"] for person in self.workspace.get("users", [])}
        owner = data.get("owner") or None
        if owner == str(self.author.id):
            ids[owner] = self.user_key
        current = self.gvar_script(key)
        record = {**(current or {"id": str(uuid4()), "kind": "gvar", "name": key, "scope": "user"}),
                  "address": key, "code": data["value"], "ownerId": ids.get(owner, owner),
                  "ownerName": data.get("owner_name"),
                  "editorIds": [ids.get(editor, editor) for editor in (data.get("editors") or [])],
                  "scriptWritable": bool(data.get("script_writable"))}
        self.upsert_script(record)
        self.variables("gvars").pop(key, None)

    def remove_gvar(self, address):
        self.variables("gvars").pop(address, None)
        record = self.gvar_script(address)
        if record is not None:
            self.remove_scripts([record])

    def script(self, kind, name):
        items = self.workspace.get("scripts", [])
        matching = [item for item in items if item.get("kind") == kind and
                    str(item.get("name", "")).casefold() == name.casefold()]
        personal = next((item for item in matching if item.get("scope") != "server" and
                         item.get("ownerId") == self.user_key), None)
        if personal:
            return personal
        if self.server_key is not None:
            local_server = next((item for item in matching if item.get("scope") == "server" and
                                 item.get("serverId") in (None, "", self.server_key)), None)
            if local_server:
                return local_server
        return next((item for item in matching if item.get("scope") != "server" and
                     not item.get("ownerId")), None)


class LocalEvaluator(evaluators.ScriptingEvaluator):
    @classmethod
    async def configure(cls, ctx, character=None):
        uvars = ctx.variables("uvars", ctx.user_key)
        instance = cls(ctx, builtins=evaluators.DEFAULT_BUILTINS, initial_names=dict(uvars))
        instance._cache["uvars"].update(uvars)
        if ctx.guild:
            instance._cache["servsettings"] = await ctx.get_server_settings()
        if character is not None:
            if isinstance(character, Character):
                instance.with_character(character)
            else:
                instance.with_statblock(character)
        return instance

    def combat(self):
        if "combat" not in self._cache:
            combat = self.ctx.combat
            self._cache["combat"] = SimpleCombat(combat, None, interpreter=self) if combat is not None else None
        self.combat_changed = True
        return self._cache["combat"]

    def save_local(self):
        ctx = self.ctx
        if self.uvars_changed:
            uvars = ctx.variables("uvars", ctx.user_key)
            for name in self.uvars_changed:
                if name in self._cache["uvars"]:
                    uvars[name] = str(self._cache["uvars"][name])
                else:
                    uvars.pop(name, None)
        for address in self.gvars_changed | self.gvars_created.keys():
            baseline = self.gvars_created.get(address) or ctx.find_gvar({"key": address}) or {}
            ctx.write_gvar(address, {**baseline, "value": str(self._cache["gvars"][address])})


def _color_options(spec):
    options = {}
    color = spec.get("color")
    if isinstance(color, str) and color:
        color = int(color.lstrip("#"), 16)
    if isinstance(color, int):
        options["color"] = color
    if spec.get("edition") in ("2014", "2024"):
        options["version"] = spec["edition"]
    return options


def _sheet_options(spec):
    native = (spec.get("native") or {}).get("options_v2") or {}
    return {**native, **_color_options(spec), "sync_outbound": False, "sync_inbound": False}


def _modifier_data(extras, keys, base_stats):
    index = {key.casefold(): key for key in keys}
    overrides = {index[key.casefold()]: value for key, value in extras.items() if key.casefold() in index}
    result = {}
    for key in keys:
        value = overrides.get(key, {})
        if isinstance(value, int):
            value = {"value": value}
        proficiency = value.get("prof", 0)
        bonus = value.get("bonus", 0)
        computed = base_stats.get_mod(SKILL_MAP[key]) + math.floor(base_stats.prof_bonus * proficiency) + bonus
        result[key] = {"value": value.get("value", computed), "prof": proficiency, "bonus": bonus,
                       "adv": value.get("adv")}
    return result


def cvar_seed(spec):
    cvars = spec.get("cvars", (spec.get("native") or {}).get("cvars")) or {}
    return {str(key): str(value) for key, value in cvars.items()} if isinstance(cvars, dict) else {}


def action_override_seed(spec):
    native = (spec.get("native") or {}).get("overrides") or {}
    return spec.get("actionOverrides", native.get("attacks")) or []


def character_from(spec, actions, spells, owner):
    stats = {key: int(value) for key, value in (spec.get("stats") or {}).items()
             if key in BaseStats.default().to_dict() and key != "prof_bonus" and value is not None}
    saves = {key if key.casefold().endswith("save") else f"{key}Save": value
             for key, value in (spec.get("saves") or {}).items()}
    slots = spec.get("spellSlots") or {}
    limit = {str(k): int(v.get("max", v.get("current", 0)) if isinstance(v, dict) else v) for k, v in slots.items()
             if str(k) in tuple(map(str, range(1, 10)))}
    values = {str(k): int(v.get("current", v.get("max", 0)) if isinstance(v, dict) else v) for k, v in slots.items()
              if str(k) in limit}
    max_hp = int(spec.get("maxHp") if spec.get("maxHp") is not None else spec.get("hp") or 10)
    hit_points = int(spec.get("hp") if spec.get("hp") is not None else max_hp)
    raw_seed = Battle(initiative=False).actor(
        spec.get("name") or "Character",
        hp=hit_points,
        max_hp=max_hp,
        temp_hp=int(spec.get("tempHp") or 0),
        ac=int(spec["ac"]) if spec.get("ac") is not None else 10,
        stats=stats,
        proficiency=int(spec["proficiency"]) if spec.get("proficiency") is not None else 2,
        levels=spec.get("levels") or None,
        spell_dc=spec.get("spellDc"),
        spell_attack_bonus=spec.get("spellAttackBonus"),
        spell_mod=spec.get("spellMod"),
        spell_slots=limit,
        cvars=cvar_seed(spec),
        resistances=deepcopy(spec.get("resistances") or {}),
        creature_type=spec.get("creatureType"),
    ).to_dict()
    raw = {**raw_seed, **deepcopy(spec.get("native") or {})}
    # Normalized editor fields take precedence over preserved raw character fields.
    for key in ("name", "stats", "levels", "skills", "saves", "resistances", "ac",
                "max_hp", "hp", "temp_hp", "cvars", "creature_type"):
        if {"max_hp": "maxHp", "temp_hp": "tempHp", "creature_type": "creatureType"}.get(key, key) in spec:
            raw[key] = raw_seed[key]
    for key in ("name", "image", "race", "background", "description"):
        if key in spec and spec[key] is not None:
            raw[key] = spec[key]
    raw.update(upstream=str(spec["id"]), owner=str(snowflake(owner)), live=None)
    ability_scores = BaseStats.from_dict(raw["stats"])
    if "skills" in spec:
        raw["skills"] = _modifier_data(spec["skills"] or {}, SKILL_NAMES, ability_scores)
    if "saves" in spec:
        raw["saves"] = _modifier_data(saves, SAVE_NAMES, ability_scores)
    raw["options_v2"] = {**(raw.get("options_v2") or {}), **_sheet_options(spec)}
    spellbook = raw["spellbook"]
    if "spellSlots" in spec:
        spellbook.update(slots=values, max_slots=limit)
    if "pactSlots" in spec:
        pact = spec["pactSlots"] or {}
        spellbook.update(pact_slot_level=pact.get("level"), max_pact_slots=pact.get("max"),
                         num_pact_slots=pact.get("current"))
    for key, prop in (("spellMod", "spell_mod"), ("spellDc", "dc"), ("spellAttackBonus", "sab")):
        if key in spec:
            spellbook[prop] = spec[key]
    if "coinpurse" in spec:
        raw["coinpurse"] = deepcopy(spec["coinpurse"])
    if "deathSaves" in spec:
        raw["death_saves"] = deepcopy(spec["deathSaves"])
    if "counters" in spec:
        raw["consumables"] = []
    # Native exports commonly mirror overrides inside the known-spell list.
    # Strip exact mirrors first so deleting an override cannot resurrect it.
    native_overrides = (raw.get("overrides") or {}).get("spells") or []
    base_spell_rows = list(spellbook.get("spells") or [])
    for override in native_overrides:
        if override in base_spell_rows:
            base_spell_rows.remove(override)
    spellbook["spells"] = base_spell_rows
    raw["overrides"] = {**(raw.get("overrides") or {}),
                        "spells": deepcopy(spec.get("spellOverrides", native_overrides) or []),
                        "attacks": deepcopy(action_override_seed(spec))}
    character = LocalCharacter.from_dict(raw)
    for item in spec.get("counters") or []:
        name = str(item.get("name", "")).strip()
        if not name:
            continue
        character.consumables.append(counter_from_profile(character, item))
    for action_id in spec.get("automationIds", spec.get("actionIds", [])):
        if action_id in actions:
            action = attack_from(actions[action_id]["data"])
            if not any(item.name == action.name for item in character.attacks):
                character.overrides.attacks.append(action)
    for spell_id in spec.get("spellIds") or []:
        if spell_id in spells:
            spell = spell_from(spells[spell_id]["data"])
            if spell.name not in character.spellbook:
                character.spellbook.spells.append(SpellbookSpell(spell.name, level=spell.level))
    character.spellbook.spells.extend(character.overrides.spells)
    ensure_unarmed_strike(character)
    return character


def spell_slot_seed(spec, level):
    key = str(level)
    if "spellSlots" in spec:
        entry = (spec["spellSlots"] or {}).get(key, 0)
        if isinstance(entry, dict):
            return entry.get("current", entry.get("max", 0)), entry.get("max", entry.get("current", 0))
        return entry, entry
    native = (spec.get("native") or {}).get("spellbook") or {}
    return (native.get("slots") or {}).get(key, 0), (native.get("max_slots") or {}).get(key, 0)


def pact_slot_seed(spec):
    if "pactSlots" in spec:
        pact = spec["pactSlots"] or {}
        return tuple(pact.get(key) for key in ("level", "current", "max"))
    native = (spec.get("native") or {}).get("spellbook") or {}
    return tuple(native.get(key) for key in ("pact_slot_level", "num_pact_slots", "max_pact_slots"))


class Runtime:
    def __init__(self):
        self.combats = {}
        self.characters = {}
        self.runtime_characters = {}
        self.character_fingerprints = {}
        self.uvars = {}
        self.svars = {}
        self.gvars = {}
        self.server_settings = {}
        self.scenario_server_settings = {}
        self.scenario_scripts = {}
        self.character_menus = {}
        self.active_tomes = {}
        self.monster_usage = {}
        # Worker-session diagnostics; never exported into workspace or scenario snapshots.
        self.command_counts = defaultdict(Counter)
        self.server_tomes = {}
        self.raw_combats = {}
        self.rng = random.Random()

    @staticmethod
    def character_key(character_id, ctx):
        if not ctx.character_scope:
            return character_id
        return json.dumps([ctx.character_scope, character_id], separators=(",", ":"))

    def character(self, character_id, ctx):
        key = self.character_key(character_id, ctx)
        specs = records(ctx.workspace, "characters")
        spec = specs.get(character_id)
        # Explicit scenario checkpoints have no live sheet fingerprint. Keep
        # their saved resources independent of later edits, including on reload.
        if spec is None or (ctx.character_scope and key not in self.character_fingerprints
                            and (key in self.characters or key in self.runtime_characters)):
            if key in self.characters:
                return self.characters[key]
            if key in self.runtime_characters:
                self.characters[key] = LocalCharacter.from_dict(deepcopy(self.runtime_characters[key]))
                return self.characters[key]
            raise NoCharacter()
        actions = records(ctx.workspace, "automations")
        spells = records(ctx.workspace, "spells")
        actions = {ref: actions[ref] for ref in spec.get("automationIds", spec.get("actionIds", [])) if ref in actions}
        spells = {ref: spells[ref] for ref in spec.get("spellIds", []) if ref in spells}
        fingerprint = json.dumps([spec, actions, spells], sort_keys=True)
        if self.character_fingerprints.get(key) != fingerprint or key not in self.characters:
            existing = self.characters.get(key)
            prior_fingerprint = self.character_fingerprints.get(key)
            snapshot = self.runtime_characters.get(key)
            if existing is None and snapshot and prior_fingerprint == fingerprint:
                character = LocalCharacter.from_dict(deepcopy(snapshot))
            else:
                character = character_from(spec, actions, spells, spec.get("ownerId") or ctx.user_key)
                if prior_fingerprint:
                    prior, prior_actions, prior_spells = json.loads(prior_fingerprint)
                    old_sheet = prior.get("native") or {}
                    new_sheet = spec.get("native") or {}
                    previous = existing.to_dict() if existing is not None else (snapshot or {})
                    old_settings = previous.get("options_v2", {})
                    prior_options, next_options = _sheet_options(prior), _sheet_options(spec)
                    missing = object()
                    for option, value in old_settings.items():
                        if option in character.options.__fields__ and not option.startswith("sync_") and (
                            prior_options.get(option, missing) == next_options.get(option, missing)
                        ):
                            setattr(character.options, option, value)
                    for editable, prop in (("hp", "hp"), ("tempHp", "temp_hp")):
                        if prop in previous and prior.get(editable, old_sheet.get(prop)) == spec.get(editable, new_sheet.get(prop)):
                            setattr(character, prop, previous[prop])
                    saved_book = previous.get("spellbook")
                    if saved_book:
                        prior_pact, next_pact = pact_slot_seed(prior), pact_slot_seed(spec)
                        unchanged_pact = prior_pact == next_pact
                        pact_levels = {prior_pact[0], next_pact[0]} - {None}
                        for level in range(1, 10):
                            same_seed = spell_slot_seed(prior, level) == spell_slot_seed(spec, level)
                            if same_seed and (unchanged_pact or level not in pact_levels):
                                character.spellbook.set_slots(
                                    level, saved_book.get("slots", {}).get(str(level), 0), pact=False)
                        pact_level = next_pact[0]
                        if unchanged_pact and pact_level and spell_slot_seed(prior, pact_level) == spell_slot_seed(spec, pact_level):
                            character.spellbook.num_pact_slots = saved_book.get("num_pact_slots")
                    if "cvars" in previous:
                        before_cvars, after_cvars = cvar_seed(prior), cvar_seed(spec)
                        saved_cvars = previous["cvars"]
                        for name in before_cvars.keys() | after_cvars.keys() | saved_cvars.keys():
                            if before_cvars.get(name) != after_cvars.get(name):
                                continue
                            if name in saved_cvars:
                                character.cvars[name] = saved_cvars[name]
                            else:
                                character.cvars.pop(name, None)
                    if "consumables" in previous:
                        character.consumables = merge_runtime_counters(character, prior, spec, previous["consumables"])
                    saved_overrides = previous.get("overrides")
                    old_overrides = old_sheet.get("overrides") or {}
                    new_overrides = new_sheet.get("overrides") or {}
                    if saved_overrides is not None:
                        for prop in ("desc", "image"):
                            if old_overrides.get(prop) == new_overrides.get(prop):
                                setattr(character.overrides, prop, saved_overrides.get(prop))
                        saved_attacks = saved_overrides.get("attacks", [])
                        expected_attacks = action_override_seed(spec)
                        if prior_actions == actions and action_override_seed(prior) == expected_attacks:
                            character.overrides.attacks = AttackList.from_dict(deepcopy(saved_attacks))
                        else:
                            declared = {counter_key(item["data"]["name"]) for item in prior_actions.values()}
                            declared.update(counter_key(item["name"]) for item in action_override_seed(prior))
                            declared.update(counter_key(item.name) for item in character.overrides.attacks)
                            extras = [item for item in saved_attacks if counter_key(item["name"]) not in declared]
                            character.overrides.attacks.extend(AttackList.from_dict(deepcopy(extras)))
                    if (saved_book and saved_overrides is not None and prior_spells == spells
                            and prior.get("spellIds") == spec.get("spellIds")
                            and prior.get("spellOverrides") == spec.get("spellOverrides")
                            and (old_sheet.get("spellbook") or {}).get("spells") == (new_sheet.get("spellbook") or {}).get("spells")
                            and old_overrides.get("spells") == new_overrides.get("spells")):
                        character.spellbook.spells = [SpellbookSpell.from_dict(data) for data in saved_book.get("spells", [])]
                        character.overrides.spells = [SpellbookSpell.from_dict(data) for data in saved_overrides.get("spells", [])]
                    for editable, native in (("coinpurse", "coinpurse"), ("deathSaves", "death_saves")):
                        old_seed = prior.get(editable, (prior.get("native") or {}).get(native))
                        new_seed = spec.get(editable, (spec.get("native") or {}).get(native))
                        if old_seed != new_seed:
                            continue
                        if existing is None:
                            value = (snapshot or {}).get(native)
                        else:
                            value = getattr(existing, native).to_dict()
                        if value is not None:
                            if native == "coinpurse":
                                character.coinpurse.set_currency(**value)
                            else:
                                character.death_saves = DeathSaves.from_dict(character, value)
            self.characters[key] = character
            self.character_fingerprints[key] = fingerprint
            for combat in self.combats.values():
                if combat.ctx.character_scope != ctx.character_scope:
                    continue
                for actor in combat.get_combatants():
                    if isinstance(actor, PlayerCombatant) and actor.character_id == character_id:
                        actor._character = character
        return self.characters[key]

    def load_context(self, ctx):
        if ctx.conversation in self.raw_combats:
            self.restore(ctx, self.raw_combats[ctx.conversation], resume=True)
            del self.raw_combats[ctx.conversation]
        combat = ctx.combat
        if combat:
            combat.ctx = ctx
            for actor in combat.get_combatants():
                actor.ctx = ctx
                if isinstance(actor, PlayerCombatant):
                    try:
                        self.character(actor.character_id, ctx)
                    except NoCharacter:
                        pass
            include_combat_defaults(combat)

    def new_combat(self, ctx, options=None):
        if ctx.guild is None:
            raise InvalidArgument("Initiative needs a server channel.")
        combat = _OfflineCombat(str(ctx.channel.id), 1, ctx.author.id, options or CombatOptions(), ctx)
        self.combats[ctx.conversation] = combat
        return combat

    def add_combatant(self, ctx, combat, *, name, initiative, hp=None, max_hp=None, ac=None, note=None,
                      private=False, character=None, controller_id=None):
        if combat.get_combatant(name, strict=True):
            raise InvalidArgument(f"{name} is already in initiative.")
        if character is not None:
            actor = PlayerCombatant.from_character(character, ctx, combat, controller_id or ctx.author.id,
                                                    initiative, private)
            actor.notes = note
            actor.name = name
        else:
            actor = Combatant(ctx, combat, str(uuid4()), name, controller_id or ctx.author.id, private, initiative,
                              hp=hp, max_hp=max_hp if max_hp is not None else hp, ac=ac, notes=note)
        ensure_unarmed_strike(actor)
        combat.add_combatant(actor)
        return actor

    def snapshot(self, ctx):
        combat = ctx.combat
        if combat is None:
            return None
        return {
            "schema": 1,
            "combat": deepcopy(combat.to_dict()),
            "characters": {actor.character_id: deepcopy(actor.character.to_dict()) for actor in combat.get_combatants()
                           if isinstance(actor, PlayerCombatant)},
        }

    def restore(self, ctx, snapshot, *, resume=False):
        if snapshot is None:
            self.combats.pop(ctx.conversation, None)
            return
        if "combat" not in snapshot:
            self._restore_simple(ctx, snapshot)
            return
        if snapshot.get("schema") != 1:
            raise InvalidArgument("This initiative snapshot version is unsupported.")
        raw = deepcopy(snapshot["combat"])
        # A lazily reopened combat may predate edits in a sibling channel.
        # Prefer the current shared sheet on resume, but honor explicit checkpoints.
        characters = {}
        for cid, data in snapshot.get("characters", {}).items():
            key = self.character_key(cid, ctx)
            if resume and (key in self.characters or key in self.runtime_characters):
                continue
            if raw is not None or ctx.character_scope:
                characters[cid] = LocalCharacter.from_dict(deepcopy(data))

        def find_character(_bot, _owner, character_id):
            return characters.get(character_id) or self.character(character_id, ctx)

        if raw is None:
            self.combats.pop(ctx.conversation, None)
        else:
            raw["channel"] = str(ctx.channel.id)
            with patch.object(Character, "from_bot_and_ids_sync", side_effect=find_character):
                restored = _OfflineCombat.from_dict_sync(raw, ctx)
            self.combats[ctx.conversation] = restored
        for cid, character in characters.items():
            key = self.character_key(cid, ctx)
            self.characters[key] = character
            if ctx.character_scope:
                self.character_fingerprints.pop(key, None)
            elif key not in self.character_fingerprints:
                spec = records(ctx.workspace, "characters").get(cid)
                if spec is not None:
                    actions = records(ctx.workspace, "automations")
                    actions = {ref: actions[ref] for ref in spec.get("automationIds", spec.get("actionIds", []))
                               if ref in actions}
                    spells = records(ctx.workspace, "spells")
                    spells = {ref: spells[ref] for ref in spec.get("spellIds", []) if ref in spells}
                    self.character_fingerprints[key] = json.dumps([spec, actions, spells], sort_keys=True)
            for combat in self.combats.values():
                if combat.ctx.character_scope != ctx.character_scope:
                    continue
                for actor in combat.get_combatants():
                    if isinstance(actor, PlayerCombatant) and actor.character_id == cid:
                        actor._character = character

    def _restore_simple(self, ctx, snapshot):
        combat = self.new_combat(ctx, CombatOptions(name=snapshot.get("name")))
        combat.metadata.update(snapshot.get("metadata", {}))
        for entry in snapshot.get("combatants", []):
            character = self.character(entry["characterId"], ctx) if entry.get("characterId") else None
            actor = self.add_combatant(
                ctx, combat, name=entry.get("name") or character.name, initiative=int(entry.get("initiative", 0)),
                hp=entry.get("hp"), ac=entry.get("ac"), max_hp=entry.get("maxHp"), character=character,
                note=entry.get("note"), private=bool(entry.get("isHidden", False)),
            )
            if entry.get("tempHp") is not None:
                actor.temp_hp = int(entry["tempHp"])
            if "hp" in entry and character:
                actor.hp = int(entry["hp"])
        selected = snapshot.get("current")
        if selected:
            actor = combat.get_combatant(selected, strict=True)
            if actor:
                combat.goto_turn(actor, is_combatant=True)

    def purge_playtest(self, channel_ids, server_ids, character_scopes):
        def pair(key):
            try:
                decoded = json.loads(key) if key.startswith("[") else None
            except (TypeError, ValueError):
                return None, None
            if isinstance(decoded, list) and len(decoded) == 2:
                return tuple(value if isinstance(value, str) else None for value in decoded)
            return None, None

        def remove_conversation(key):
            server_id, channel_id = pair(key)
            return channel_id in channel_ids or server_id in server_ids

        for collection in (self.combats, self.raw_combats, self.command_counts):
            for key in tuple(collection):
                if remove_conversation(key):
                    del collection[key]
        for collection in (self.characters, self.runtime_characters, self.character_fingerprints):
            for key in tuple(collection):
                if pair(key)[0] in character_scopes:
                    del collection[key]
        for menu_id, menu in tuple(self.character_menus.items()):
            if remove_conversation(menu.get("conversation", "")):
                del self.character_menus[menu_id]
        for key in tuple(self.active_tomes):
            if pair(key)[0] in character_scopes:
                del self.active_tomes[key]
        for collection in (self.server_tomes, self.scenario_server_settings):
            for key in tuple(collection):
                scope, server = pair(key)
                if scope in character_scopes or server in server_ids:
                    del collection[key]
        for scope in character_scopes:
            self.scenario_scripts.pop(scope, None)
            if scope:
                self.monster_usage.pop(scope, None)
        for server_id in server_ids:
            self.svars.pop(server_id, None)
            self.server_settings.pop(server_id, None)
        return remove_conversation

    def export(self, ctx=None):
        combats = dict(self.raw_combats)
        for key, combat in self.combats.items():
            combats[key] = self.snapshot(combat.ctx)
        self.runtime_characters.update({key: character.to_dict() for key, character in self.characters.items()})
        return {
            "schema": 1, "combats": combats, "characters": self.runtime_characters,
            "fingerprints": self.character_fingerprints, "uvars": self.uvars, "svars": self.svars,
            "activeTomes": self.active_tomes, "serverTomes": self.server_tomes, "monsterUsage": self.monster_usage,
            "gvars": self.gvars, "serverSettings": self.server_settings, "characterMenus": self.character_menus,
            "scenarioServerSettings": self.scenario_server_settings, "scenarioScripts": self.scenario_scripts,
        }

    def load(self, runtime):
        if not runtime:
            return
        if runtime.get("schema") != 1:
            raise InvalidArgument("Unsupported browser state version.")
        self.combats.clear()
        self.characters.clear()
        self.runtime_characters = deepcopy(runtime.get("characters", {}))
        self.character_fingerprints = deepcopy(runtime.get("fingerprints", {}))
        self.raw_combats = deepcopy(runtime.get("combats", {}))
        self.uvars = deepcopy(runtime.get("uvars", {}))
        self.svars = deepcopy(runtime.get("svars", {}))
        self.gvars = deepcopy(runtime.get("gvars", {}))
        self.server_settings = deepcopy(runtime.get("serverSettings", {}))
        self.scenario_server_settings = deepcopy(runtime.get("scenarioServerSettings") or {})
        self.scenario_scripts = deepcopy(runtime.get("scenarioScripts") or {})
        self.character_menus = deepcopy(runtime.get("characterMenus", {}))
        self.monster_usage = deepcopy(runtime.get("monsterUsage") or {})
        self.active_tomes = deepcopy(runtime.get("activeTomes") or {})
        self.server_tomes = deepcopy(runtime.get("serverTomes") or {})
