import {installShowcase} from "./showcase-rooms.js";
import {normalizePlayerRoles} from "./player-roles.js";
import {normalizeCharacterOwnership} from "./character-ownership.js";

const STORE = "avrae-simulator-workspace";
const LEGACY_KEY = "workspace-v1";
const KEY = "workspace-v2";
const FALLBACK_KEY = `${STORE}-v2`;
const displayDefaults = {playtestDensity: "standard", playtestDensityVersion: 2, theme: "dark"};
const serverNames = {"2001": ["Campaign Lab", "Campaign Server"], "2002": ["Rules Lab", "Rules Server"]};
const playerNames = {
  "1001": {previous: ["Aster Player", "Player John"], name: "Mark"},
  "1002": {previous: ["Sentinel Player", "Player Alice"], name: "Alicia"},
};

const attack = {
  _v: 2, name: "Ember Strike",
  automation: [{
    type: "target", target: "each", effects: [{
      type: "attack", attackBonus: "proficiencyBonus + dexterityMod",
      hit: [{type: "damage", damage: "1d6+{dexterityMod} [fire]"}], miss: [],
    }],
  }],
};

const spell = {
  name: "Mending Spark", level: 1, school: "V", casttime: "1 action", range: "30 feet",
  components: {verbal: true}, duration: "2 rounds",
  description: "Heal a target and grant a short-lived spark it can release for temporary hit points.",
  automation: [{
    type: "target", target: "each", effects: [
      {type: "damage", damage: "-(1d6+{spell}) [heal]", fixedValue: true},
      {type: "ieffect2", name: "Spark Ward", duration: 2, attacks: [{attack: {
        _v: 2, name: "Release Spark", verb: "uses", proper: true,
        automation: [{type: "target", target: "self", effects: [
          {type: "temphp", amount: "3"}, {type: "remove_ieffect"},
        ]}],
      }}]},
    ],
  }],
};

const describedAttack = {...attack, activation_type: 1,
  list_display_override: "Make an attack that deals 1d6 + your Dexterity modifier fire damage on a hit."};
const describedSpell = structuredClone(spell);
describedSpell.description = "Restore 1d6 + your spellcasting ability modifier hit points to the target and grant it Spark Ward for 2 rounds. While the ward lasts, the target can use Release Spark to gain 3 temporary hit points and remove the ward.";
describedSpell.automation[0].effects[1].attacks[0].attack.list_display_override = "Gain 3 temporary hit points and remove Spark Ward.";
const starterAttack = {...describedAttack,
  list_display_override: "To hit: +{proficiencyBonus+dexterityMod}. Hit: 1d6+{dexterityMod} [fire]",
  automation: [{type: "text", text: describedAttack.list_display_override}, ...attack.automation]};
const starterSpell = structuredClone(describedSpell);
const releaseSpark = starterSpell.automation[0].effects[1].attacks[0].attack;
releaseSpark.automation.unshift({type: "text", text: releaseSpark.list_display_override});
releaseSpark.list_display_override = "3 temp HP. Remove Spark Ward.";
starterSpell.automation.unshift({type: "text", text: starterSpell.description});
const previousStarterSpell = structuredClone(starterSpell);
const previousStarterAttack = structuredClone(starterAttack);
starterAttack.automation[1] = {...starterAttack.automation[1], target: "all"};
const deployedStarterAttack = structuredClone(starterAttack);
starterAttack.list_display_override = "{'+' if proficiencyBonus+dexterityMod >= 0 else ''}{proficiencyBonus+dexterityMod} to hit. Hit: 1d6{'+' if dexterityMod >= 0 else ''}{dexterityMod} [fire]";
starterSpell.automation[1].target = "all";
starterSpell.automation[1].effects[0].damage = "-((1d6+{spell},0)kh1) [heal]";
starterSpell.list_display_override = "1d6+{spell} healing. Grant Spark Ward for 2 rounds.";

export function localTomeName(value) {
  const name = String(value ?? "").trim().replace(/\s+/gu, " ");
  if (name.length > 60 || /^(shared|list|editor|server|subscribe|sub|unsubscribe|unsub)( |$)/i.test(name)) {
    throw new Error(`Choose a tome name of up to 60 characters that does not start with a tome command.`);
  }
  return name;
}

export function spellTomeKey(record) {
  if (record?.source === "SRD 5.1" || typeof record?.tomeName !== "string") return "";
  try {
    return localTomeName(record.tomeName).toLowerCase();
  } catch {
    return "";
  }
}

export function stableData(value) {
  if (Array.isArray(value)) return value.map(stableData);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, stableData(value[key])]));
  }
  return value;
}

export function upgradeAutomationNodes(workspace) {
  let changed = false;
  function visit(value) {
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    if (!value || typeof value !== "object") return;
    if (value.type === "target" && value.target === "each") {
      value.target = "all";
      changed = true;
    }
    // installSRD upgrades only fingerprint-matched bundled damage expressions.
    // An explicit bound in an authored roll must survive reload and export.
    Object.values(value).forEach(visit);
  }
  for (const records of [workspace.automations, workspace.spells]) {
    for (const {data} of records) visit(data?.automation);
  }
  return changed;
}

function upgradeSample(entries, id, previous, newData) {
  const versions = previous.map(value => JSON.stringify(stableData(value)));
  return entries.map(record => record.id === id
    && versions.includes(JSON.stringify(stableData(record.data)))
    ? {...record, data: structuredClone(newData)} : record);
}

function demoSteps() {
  return [
    ["!init begin", "1001"], ["!init join -p 20", "1001"], ["!init join -p 19", "1002"],
    ["!init next", "1001"], ['!init a "Ember Strike" -t Sentinel', "1001", [16, 4]],
    ['!init cast "Mending Spark" -t Sentinel', "1001", [5]], ["!init next", "1001"],
    ['!init a "Release Spark"', "1002", []], ["!init list", "1001"],
  ].map(([text, userId, faces]) => ({
    text, faces, context: {userId, characterId: userId === "1001" ? "aster" : "sentinel"},
  }));
}

export function initialWorkspace() {
  return installShowcase({
    version: 1,
    servers: Object.entries(serverNames).map(([id, [, name]]) => ({id, name})),
    channels: [
      {id: "3001", serverId: "2001", name: "playtest"},
      {id: "3002", serverId: "2001", name: "map-table"},
      {id: "3003", serverId: "2002", name: "rules-testing"},
    ],
    users: [
      {id: "1001", name: playerNames["1001"].name, characterId: "aster"},
      {id: "1002", name: playerNames["1002"].name, characterId: "sentinel"},
    ],
    characters: [
      {id: "aster", ownerId: "1001", name: "Aster", race: "Human", background: "Scout", levels: {Ranger: 2},
        description: "A scout with a close-range fire strike and a healing spell.",
        hp: 24, maxHp: 24, tempHp: 0, ac: 14, proficiency: 2,
        stats: {strength: 10, dexterity: 16, constitution: 14, intelligence: 10, wisdom: 16, charisma: 8},
        spellMod: 3, spellDc: 13, spellAttackBonus: 5, spellSlots: {1: {current: 2, max: 2}},
        automationIds: ["ember-strike"], spellIds: ["mending-spark"], speed: {walk: 30}},
      {id: "sentinel", ownerId: "1002", name: "Sentinel", race: "Human", background: "Guard", levels: {Fighter: 2},
        description: "A sparring partner who starts the demonstration injured.",
        hp: 16, maxHp: 26, tempHp: 0, ac: 12, proficiency: 2,
        stats: {strength: 14, dexterity: 12, constitution: 14, intelligence: 10, wisdom: 10, charisma: 10},
        spellSlots: {}, automationIds: [], spellIds: [], speed: {walk: 30}},
    ],
    automations: [{id: "ember-strike", data: structuredClone(starterAttack)}],
    spells: [{id: "mending-spark", data: structuredClone(starterSpell)}],
    spellTomeDetails: {},
    scripts: [
      {id: "starter-d6", kind: "alias", scope: "user", name: "sparkroll", ownerId: "1001",
        code: "r 2d6 [fire]"},
    ],
    installedPacks: {},
    sessions: {},
    selection: {serverId: "2001", channelId: "3001", userId: "1001"},
    preferences: {...displayDefaults},
    scenarios: [
      {id: "demo-mending", name: "Mending Spark", builtIn: true, serverId: "2001",
        description: "A scripted fight that tests damage, a healing spell, a granted action, and ward removal.",
        snapshot: null, start: null, commands: demoSteps()},
      {id: "demo-context", name: "Separate initiative", builtIn: true, serverId: "2002",
        description: "Start a fresh initiative tracker and add a sparring combatant.",
        snapshot: null, start: null, commands: [
          {text: "!init begin", context: {userId: "1001", characterId: "aster"}},
          {text: '!init add 1 "Practice Dummy" -p 10 -ac 12 -hp 18', context: {userId: "1001", characterId: "aster"}},
          {text: "!init list", context: {userId: "1001", characterId: "aster"}},
        ]},
    ],
    project: {},
  });
}

export function spellTomeDetailsForSpells(details, spells) {
  const keys = new Set(spells.map(spellTomeKey).filter(Boolean));
  return Object.fromEntries(Object.entries(details).filter(([key]) => keys.has(key)));
}

export function localTomeDetails(description, image) {
  if (typeof description !== "string" || description.length > 4000) {
    throw new Error("Use up to 4,000 characters for the description.");
  }
  if (typeof image !== "string") throw new Error("Enter the thumbnail URL as text.");
  return {description: description.trim(), image: image.trim()};
}

function normalizeTomeDetails(details) {
  if (!details || typeof details !== "object" || Array.isArray(details)) {
    throw new Error("The backup has invalid spell tome details.");
  }
  return Object.fromEntries(Object.entries(details).map(([name, value]) => [
    name.trim().replace(/\s+/gu, " ").toLowerCase(),
    localTomeDetails(value?.description ?? "", value?.image ?? ""),
  ]));
}

export function normalizeWorkspace(data) {
  if (!data || data.version !== 1) throw new Error("The file is not an Avrae Simulator workspace backup.");
  const defaults = initialWorkspace();
  const result = {...defaults, ...data};
  for (const key of ["servers", "channels", "users", "characters", "automations", "spells", "scripts", "scenarios"]) {
    if (!Array.isArray(result[key]) || result[key].some(item => !item || typeof item !== "object" || typeof item.id !== "string")) {
      throw new Error(`The backup has an invalid ${key} list.`);
    }
  }
  result.spellTomeDetails = spellTomeDetailsForSpells(normalizeTomeDetails(result.spellTomeDetails), result.spells);
  for (const key of ["sessions", "selection", "installedPacks", "project"]) {
    if (!result[key] || typeof result[key] !== "object" || Array.isArray(result[key])) {
      throw new Error(`The backup has invalid ${key} data.`);
    }
  }
  const supplied = data.preferences;
  result.preferences = {...displayDefaults,
    ...(supplied && typeof supplied === "object" && !Array.isArray(supplied) ? supplied : {})};
  if (supplied?.playtestDensityVersion !== displayDefaults.playtestDensityVersion) {
    result.preferences.playtestDensity = ["standard", "comfortable"].includes(supplied?.playtestDensity)
      ? "comfortable" : "standard";
    result.preferences.playtestDensityVersion = displayDefaults.playtestDensityVersion;
  } else if (!["compact", "standard", "comfortable"].includes(result.preferences.playtestDensity)) {
    result.preferences.playtestDensity = displayDefaults.playtestDensity;
  }
  if (!["dark", "light"].includes(result.preferences.theme)) result.preferences.theme = displayDefaults.theme;
  result.servers = result.servers.map(server => {
    const replacement = serverNames[server.id];
    return replacement?.[0] === server.name ? {...server, name: replacement[1]} : server;
  });
  installShowcase(result);
  result.users = result.users.map(user => {
    const replacement = playerNames[user.id];
    return {...user, name: replacement?.previous.includes(user.name) ? replacement.name : user.name,
      serverRoles: normalizePlayerRoles(user.serverRoles, result.servers)};
  });
  result.characters = result.characters.map(character => ({...character}));
  normalizeCharacterOwnership(result);
  result.automations = upgradeSample(result.automations, "ember-strike",
    [attack, describedAttack, previousStarterAttack, deployedStarterAttack], starterAttack);
  result.spells = upgradeSample(result.spells, "mending-spark", [spell, describedSpell, previousStarterSpell], starterSpell);
  return result;
}

export function upgradeLegacyGvars(workspace) {
  const runtime = workspace.avraeRuntime;
  const legacy = runtime?.gvars;
  if (!legacy || typeof legacy !== "object" || Array.isArray(legacy)) return false;
  const entries = Object.entries(legacy);
  if (!entries.length) return false;
  const scripts = [...workspace.scripts];
  const addresses = new Set(scripts.filter(script => script.kind === "gvar")
    .map(script => String(script.address ?? "").toLowerCase()));
  const ids = new Set(scripts.map(script => script.id));
  const remaining = [];
  for (const [key, variable] of entries) {
    if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(key) || typeof variable?.value !== "string") {
      remaining.push([key, variable]);
      continue;
    }
    const address = key.toLowerCase();
    if (addresses.has(address)) continue;
    let id = `legacy-gvar:${address}`;
    while (ids.has(id)) id += "-copy";
    ids.add(id);
    addresses.add(address);
    scripts.push({id, kind: "gvar", name: address, scope: "user", address, code: variable.value,
      ownerId: variable.owner ? String(variable.owner) : undefined, ownerName: variable.owner_name,
      editorIds: Array.isArray(variable.editors) ? variable.editors.map(String) : [],
      scriptWritable: Boolean(variable.script_writable)});
  }
  if (remaining.length === entries.length) return false;
  workspace.scripts = scripts;
  workspace.avraeRuntime = {...runtime, gvars: Object.fromEntries(remaining)};
  return true;
}

function dbConnection() {
  return new Promise((resolve, reject) => {
    const task = indexedDB.open(STORE, 1);
    task.onupgradeneeded = () => task.result.createObjectStore(STORE);
    task.onsuccess = () => resolve(task.result);
    task.onerror = () => reject(task.error);
    task.onblocked = () => reject(new Error("Workspace storage is busy in another tab."));
  });
}

export class WorkspaceConflict extends Error {
  constructor() {
    super("Another tab saved a newer workspace. This tab’s changes were not saved.");
  }
}

// The record wrapper is internal; exports and older bare records keep their existing format.
function unpack(record) {
  return record && typeof record === "object" && typeof record.workspaceRevision === "string" &&
    Object.hasOwn(record, "workspace") ? record : {workspace: record};
}

export async function storage() {
  // A blocked or failed database open must not create a second, empty workspace.
  const db = globalThis.indexedDB ? await dbConnection() : null;
  // The new key also protects saved work from tabs still running the old writer.
  function readFromStore(store, success) {
    const current = store.get(KEY);
    current.onsuccess = () => {
      if (current.result !== undefined) return success(current.result);
      const legacy = store.get(LEGACY_KEY);
      legacy.onsuccess = () => success(legacy.result);
    };
  }

  const readRecord = () => db ? new Promise((resolve, reject) => {
    const tx = db.transaction(STORE);
    tx.onabort = () => reject(tx.error ?? new Error("Workspace read canceled."));
    readFromStore(tx.objectStore(STORE), resolve);
  }) : Promise.resolve(localStorage.getItem(FALLBACK_KEY) ?? localStorage.getItem(STORE) ?? undefined);

  function unpackFallback(raw) {
    if (db || typeof raw !== "string") return unpack(raw);
    try {
      const parsed = unpack(JSON.parse(raw));
      if (parsed.workspaceRevision) return parsed;
    } catch { /* Return invalid legacy JSON verbatim for recovery. */ }
    return {workspace: raw};
  }

  let loaded = false, revision, legacySnapshot;
  const same = current => revision === current.workspaceRevision &&
    (revision !== undefined || legacySnapshot === JSON.stringify(current.workspace));

  return {
    async read() {
      const record = unpackFallback(await readRecord());
      revision = record.workspaceRevision;
      legacySnapshot = revision === undefined ? JSON.stringify(record.workspace) : undefined;
      loaded = true;
      return record.workspace;
    },
    async write(workspace) {
      if (!loaded) throw new Error("Open the saved workspace before writing to it.");
      const record = {workspaceRevision: crypto.randomUUID(), workspace};
      if (db) {
        await new Promise((resolve, reject) => {
          const tx = db.transaction(STORE, "readwrite");
          const store = tx.objectStore(STORE);
          let conflict;
          readFromStore(store, current => {
            if (same(unpack(current))) store.put(record, KEY);
            else {
              conflict = new WorkspaceConflict();
              tx.abort();
            }
          });
          tx.oncomplete = resolve;
          tx.onabort = () => reject(conflict ?? tx.error ?? new Error("Write canceled"));
        });
      } else {
        if (!globalThis.navigator?.locks) {
          throw new Error("This browser cannot safely save the fallback workspace. Download a backup before leaving.");
        }
        await navigator.locks.request(STORE, async () => {
          if (!same(unpackFallback(await readRecord()))) throw new WorkspaceConflict();
          localStorage.setItem(FALLBACK_KEY, JSON.stringify(record));
        });
      }
      revision = record.workspaceRevision;
      legacySnapshot = undefined;
    },
  };
}
