import {spellTomeKey} from "./store.js";
import {accentSwatches} from "./colors.js";
import {activateCharacter, activeCharacter, canUseCharacter, normalizeCharacterOwnership, removeRosterCharacter, setCharacterOwner} from "./character-ownership.js";
import {prepareAutomationCounters} from "./automation-counter-setup.js";

const STATS = ["strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma"];
const SKILLS = {
    acrobatics: "dexterity", animalHandling: "wisdom", arcana: "intelligence", athletics: "strength",
    deception: "charisma", history: "intelligence", initiative: "dexterity", insight: "wisdom",
    intimidation: "charisma", investigation: "intelligence", medicine: "wisdom", nature: "intelligence",
    perception: "wisdom", performance: "charisma", persuasion: "charisma", religion: "intelligence",
    sleightOfHand: "dexterity", stealth: "dexterity", survival: "wisdom",
};
const RESISTANCES = {resist: "Resistance", immune: "Immunity", vuln: "Vulnerability", neutral: "Ignore modifiers"};
const MOVEMENT = ["walk", "climb", "swim", "fly", "burrow"];
const COINS = ["pp", "gp", "ep", "sp", "cp"];
const POINTS = {
    blank: {name: "New character"},
    martial: {
        name: "Martial recruit", levels: {Fighter: 1}, proficiency: 2, ac: 16, hp: 12, maxHp: 12,
        stats: {strength: 16, dexterity: 12, constitution: 14, intelligence: 10, wisdom: 10, charisma: 8},
        saves: {strength: {prof: 1}, constitution: {prof: 1}}, skills: {athletics: {prof: 1}, perception: {prof: 1}},
        counters: [{name: "Second Wind", value: 1, min: "0", max: "1", reset: "short"}],
    },
    caster: {
        name: "Apprentice mage", levels: {Wizard: 1}, proficiency: 2, ac: 12, hp: 8, maxHp: 8,
        stats: {strength: 8, dexterity: 14, constitution: 14, intelligence: 16, wisdom: 12, charisma: 10},
        saves: {intelligence: {prof: 1}, wisdom: {prof: 1}}, skills: {arcana: {prof: 1}, investigation: {prof: 1}},
        spellDc: 13, spellAttackBonus: 5, spellMod: 3, spellSlots: {1: {current: 2, max: 2}},
    },
    adept: {
        name: "Field medic", levels: {Cleric: 1}, proficiency: 2, ac: 16, hp: 10, maxHp: 10,
        stats: {strength: 12, dexterity: 10, constitution: 14, intelligence: 10, wisdom: 16, charisma: 12},
        saves: {wisdom: {prof: 1}, charisma: {prof: 1}}, skills: {medicine: {prof: 1}, insight: {prof: 1}},
        spellDc: 13, spellAttackBonus: 5, spellMod: 3, spellSlots: {1: {current: 2, max: 2}},
    },
};

const own = (object, key) => Object.hasOwn(object ?? {}, key);
const labelize = value => value.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, char => char.toUpperCase());
const signed = number => number >= 0 ? `+${number}` : String(number);
const objectData = value => value && typeof value === "object" && !Array.isArray(value) ? value : {};
const cleanRecords = value => Object.fromEntries(Object.entries(objectData(value))
    .filter(([name]) => !["__proto__", "constructor", "prototype"].includes(name)));

function numeric(value, fallback) {
    if (value === "" || value === null || value === undefined) return fallback;
    const result = Number(value);
    return Number.isFinite(result) ? result : fallback;
}

function abilityModifier(value) {
    return Math.floor((value - 10) / 2);
}

function importedModifiers(table, keys) {
    return Object.fromEntries(keys.flatMap(key => {
        const saved = table?.[key] ?? table?.[`${key}Save`];
        if (saved === null || saved === undefined) return [];
        if (typeof saved === "number") return [[key, {value: saved}]];
        return [[key, {
            ...(Number.isFinite(saved.value) ? {value: saved.value} : {}),
            ...(saved.prof ? {prof: saved.prof} : {}),
            ...(saved.bonus ? {bonus: saved.bonus} : {}),
            ...(typeof saved.adv === "boolean" ? {adv: saved.adv} : {}),
        }]];
    }));
}

function nativeSpellSlots(book) {
    return Object.fromEntries(Object.keys({...book?.slots, ...book?.max_slots}).map(level => [level, {
        current: numeric(book.slots?.[level], 0), max: numeric(book.max_slots?.[level], 0),
    }]));
}

function nativeCounters(counters = []) {
    return (Array.isArray(counters) ? counters : []).map(counter => ({
        name: counter.name, value: counter.value, min: counter.minv, max: counter.maxv, reset: counter.reset,
        resetTo: counter.reset_to, resetBy: counter.reset_by, title: counter.title, desc: counter.desc,
        displayType: counter.display_type,
    }));
}

function mergeProfile(profile) {
    const base = {
        name: "New character", ownerId: null, description: "", image: "", race: "", background: "", creatureType: "humanoid",
        edition: "2014", color: "#d7a766", ac: 10, hp: 10, maxHp: 10, tempHp: 0, proficiency: 0,
        stats: Object.fromEntries(STATS.map(stat => [stat, 10])), levels: {},
        skills: {}, saves: {}, resistances: {resist: [], immune: [], vuln: [], neutral: []}, speed: {walk: 30},
        counters: [], spellSlots: {}, spellDc: null, spellAttackBonus: null, spellMod: null,
        pactSlots: {level: null, current: null, max: null}, deathSaves: {successes: 0, fails: 0},
        coinpurse: Object.fromEntries(COINS.map(coin => [coin, 0])), cvars: {}, automationIds: [], spellIds: [],
    };
    const cleaned = cleanRecords(profile);
    return {
        ...base, ...cleaned,
        stats: {...base.stats, ...cleanRecords(cleaned.stats)},
        levels: cleanRecords(cleaned.levels),
        skills: importedModifiers(cleaned.skills, [...Object.keys(SKILLS), ...STATS]),
        saves: importedModifiers(cleaned.saves, STATS),
        resistances: {...base.resistances, ...cleanRecords(cleaned.resistances)},
        speed: {...base.speed, ...cleanRecords(cleaned.speed)},
        pactSlots: {...base.pactSlots, ...cleanRecords(cleaned.pactSlots)},
        deathSaves: {...base.deathSaves, ...cleanRecords(cleaned.deathSaves)},
        coinpurse: {...base.coinpurse, ...cleanRecords(cleaned.coinpurse)},
        cvars: cleanRecords(cleaned.cvars),
        spellSlots: cleanRecords(cleaned.spellSlots),
        automationIds: [...new Set((Array.isArray(cleaned.automationIds) ? cleaned.automationIds
            : Array.isArray(cleaned.actionIds) ? cleaned.actionIds : []).map(String))],
        spellIds: Array.isArray(cleaned.spellIds) ? [...new Set(cleaned.spellIds.map(String))] : [],
        counters: Array.isArray(cleaned.counters) ? cleaned.counters.map(counter => ({...objectData(counter)})) : [],
    };
}

export function newCharacter(preset = "blank") {
    return mergeProfile(structuredClone(POINTS[preset] ?? POINTS.blank));
}

export function importCharacter(raw) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("Choose a single character JSON object.");
    const profile = raw.character ?? raw;
    if (typeof profile?.name !== "string" || !profile.name.trim()) throw new Error("The character needs a name.");
    const book = profile.spellbook;
    if (!book && !own(profile, "max_hp") && !own(profile.stats, "prof_bonus")) {
        return mergeProfile({...structuredClone(profile), ownerId: null});
    }
    const native = structuredClone(profile);
    // Sheet export identifiers refer to real users or Discord objects. Keep editable sheet data.
    for (const key of ["_id", "owner", "ownerId", "upstream", "active", "active_channels", "active_guilds", "live", "ddb_campaign_id"]) {
        delete native[key];
    }
    if (Array.isArray(native.consumables)) {
        native.consumables.forEach(counter => { delete counter.live_id; });
    }
    const color = profile.options_v2?.color;
    return mergeProfile({
        name: profile.name, description: profile.description, image: profile.image, race: profile.race,
        background: profile.background, creatureType: profile.creature_type || "humanoid",
        edition: profile.options_v2?.version ?? "2014",
        ...(Number.isInteger(color) ? {color: `#${color.toString(16).padStart(6, "0")}`} : {}),
        stats: Object.fromEntries(STATS.flatMap(stat => own(profile.stats, stat) ? [[stat, profile.stats[stat]]] : [])),
        proficiency: numeric(profile.stats?.prof_bonus, 0), levels: profile.levels?.classes ?? profile.levels,
        ac: numeric(profile.ac, 10), hp: numeric(profile.hp, 10), maxHp: numeric(profile.max_hp, 10),
        tempHp: numeric(profile.temp_hp, 0), cvars: profile.cvars, skills: profile.skills, saves: profile.saves,
        resistances: profile.resistances, speed: profile.speeds ?? objectData(profile.speed),
        counters: nativeCounters(profile.consumables), coinpurse: profile.coinpurse, deathSaves: profile.death_saves,
        spellSlots: nativeSpellSlots(book), spellDc: book?.dc ?? null, spellMod: book?.spell_mod ?? null,
        spellAttackBonus: book?.sab ?? null, pactSlots: {level: book?.pact_slot_level ?? null,
            current: book?.num_pact_slots ?? null, max: book?.max_pact_slots ?? null},
        native,
    });
}

function node(tag, {className, text, attrs} = {}, ...children) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = String(text);
    Object.entries(attrs ?? {}).forEach(([key, value]) => {
        if (value !== null && value !== undefined && value !== false) element.setAttribute(key, value === true ? "" : value);
    });
    element.append(...children.filter(child => child !== undefined && child !== null));
    return element;
}

function button(text, onClick, className = "button", attrs) {
    const element = node("button", {text, className, attrs: {type: "button", ...attrs}});
    element.addEventListener("click", onClick);
    return element;
}

function cell(text, tag = "td") {
    return node(tag, {text});
}

function field(label, control, subtext) {
    const result = node("label", {className: "char-field"}, node("span", {text: label}), control);
    if (subtext) result.append(node("small", {text: subtext}));
    return result;
}

function input(value, set, config = {}) {
    const {type = "text", name, min, max, step, placeholder, required, onInput} = config;
    const element = node("input", {attrs: {type, "aria-label": name, min, max, step, placeholder, required}});
    element.value = value ?? "";
    element.addEventListener("input", () => {
        set(type === "number" ? numeric(element.value, null) : element.value);
        onInput?.();
    });
    return element;
}

function select(picks, value, set, name) {
    const element = node("select", {attrs: {"aria-label": name}});
    for (const [optionValue, title] of picks) element.append(node("option", {text: title, attrs: {value: optionValue}}));
    element.value = value ?? "";
    element.addEventListener("change", () => set(element.value));
    return element;
}

function area(value, set, {rows = 3, spellcheck = true, label} = {}) {
    const element = node("textarea", {attrs: {rows, spellcheck: String(spellcheck), "aria-label": label}});
    element.value = value ?? "";
    element.addEventListener("input", () => set(element.value));
    return element;
}

function panel(title, body, actions) {
    return node("section", {className: "char-panel"},
        node("div", {className: "char-panel-head"}, node("h3", {text: title}), actions), body);
}

function grid(...children) {
    return node("div", {className: "char-grid"}, ...children);
}

function table(headers, rows, caption) {
    const element = node("table", {className: "char-table"}, node("thead", {}, node("tr", {},
        ...headers.map((heading, index) => node("th", {text: heading, attrs: {
            scope: "col", "aria-label": heading || (index === 0 ? "Selection" : "Actions"),
        }})))), node("tbody", {}, ...rows));
    if (caption) element.setAttribute("aria-label", caption);
    return node("div", {className: "char-table-wrap"}, element);
}

function plainRow(...children) {
    return node("tr", {}, ...children.map(value => value instanceof HTMLElement && value.tagName === "TD"
        ? value : node("td", {}, typeof value === "string" ? document.createTextNode(value) : value)));
}

function download(filename, data) {
    const file = new Blob([JSON.stringify(data, null, 2) + "\n"], {type: "application/json"});
    const objectURL = URL.createObjectURL(file);
    const anchor = node("a", {attrs: {download: filename, href: objectURL}});
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(objectURL), 2000);
}

function displayClasses(levels) {
    return Object.entries(levels ?? {}).filter(([, level]) => level > 0)
        .map(([name, level]) => `${name} ${level}`).join(" / ");
}

function assetName(asset) {
    return asset?.name ?? asset?.data?.name ?? "Untitled";
}

function recordsEqual(first, second) {
    if (Object.is(first, second)) return true;
    if (!first || !second || typeof first !== "object" || typeof second !== "object") return false;
    if (Array.isArray(first) !== Array.isArray(second)) return false;
    const keys = Object.keys(first);
    return keys.length === Object.keys(second).length && keys.every(key => own(second, key) && recordsEqual(first[key], second[key]));
}

// A draft can stay open while Playtest or the library updates the same sheet.
export function mergeCharacterDraft(base, draft, current, keepDraft, path = "") {
    if (recordsEqual(base, draft)) return structuredClone(current);
    if (recordsEqual(base, current) || recordsEqual(draft, current)) return draft;
    if ([base ?? {}, draft, current].every(value => value && typeof value === "object" && !Array.isArray(value))) {
        const keys = new Set([...Object.keys(current), ...Object.keys(draft)]);
        return Object.fromEntries([...keys].map(key => [key, mergeCharacterDraft(
            base?.[key], draft[key], current[key], keepDraft, path ? `${path}.${key}` : key,
        )]).filter(([, value]) => value !== undefined));
    }
    return keepDraft(path) ? draft : structuredClone(current);
}

const portableLinks = [["automationIds", "automations", "action"], ["spellIds", "spells", "spell"]];

function addDefinition(workspace, key, definition, id) {
    const {data, tomeName, compendium, source, automationCoverage} = definition;
    const list = workspace[key] ??= [];
    const room = key === "spells" ? spellTomeKey(definition) : "";
    const existing = list.find(item => (key !== "spells" || spellTomeKey(item) === room) &&
        recordsEqual(item.data, data));
    if (existing) return existing.id;
    const identifier = id();
    const record = {id: identifier, data};
    if (room) record.tomeName = tomeName;
    if (compendium) record.compendium = compendium;
    if (source) record.source = source;
    if (automationCoverage) record.automationCoverage = automationCoverage;
    list.push(structuredClone(record));
    return identifier;
}

function portableDefinitions(record, bundled) {
    return portableLinks.map(([reference, key, label]) => {
        const requested = new Set(record[reference]);
        const definitions = new Map();
        for (const entry of Array.isArray(bundled[key]) ? bundled[key] : []) {
            if (!requested.has(entry?.id)) continue;
            if (definitions.has(entry.id)) {
                throw new Error(`This character file has more than one definition for a linked ${label}.`);
            }
            definitions.set(entry.id, entry);
        }
        for (const id of requested) {
            const definition = definitions.get(id);
            if (!definition) throw new Error(`This character file is missing a linked ${label}. Re-export it from the original workspace.`);
            if (typeof definition.data?.name !== "string" || !definition.data.name.trim()) {
                throw new Error(`This character file has an invalid linked ${label}.`);
            }
        }
        return {reference, key, definitions};
    });
}

export function linkImportedDefinitions(record, workspace, bundled, id) {
    if (bundled?.format !== "avrae-simulator-character") {
        if (bundled && record.native) normalizeNativeLinks(record, workspace, id);
        return;
    }
    // File IDs are not destination IDs. Check both collections before adding anything.
    for (const {reference, key, definitions} of portableDefinitions(record, bundled)) {
        const ids = record[reference].map(oldId => addDefinition(workspace, key, definitions.get(oldId), id));
        record[reference] = [...new Set(ids)];
    }
}

function normalizeNativeLinks(record, workspace, id) {
    const source = record.native;
    // Preserve editable overrides as overrides, even if the native export mirrors them.
    const attacks = Array.isArray(source.attacks) ? source.attacks : [];
    source.attacks = attacks.filter(attack => {
        if (!Array.isArray(attack?.automation)) return true;
        if (!source.overrides?.attacks?.some(row => recordsEqual(row, attack))) {
            const actionId = addDefinition(workspace, "automations", {data: attack}, id);
            if (!record.automationIds.includes(actionId)) record.automationIds.push(actionId);
        }
        return false;
    });
    const names = new Set((source.spellbook?.spells ?? [])
        .filter(spell => !source.overrides?.spells?.some(row => recordsEqual(row, spell)))
        .map(spell => spell.name?.toLowerCase()));
    for (const spell of workspace.spells ?? []) {
        if (names.has(assetName(spell).toLowerCase()) && !record.spellIds.includes(spell.id)) record.spellIds.push(spell.id);
    }
}

const SHEET_TABS = [["sheet", "Sheet"], ["checks", "Skills & saves"], ["resources", "Resources"],
    ["library", "Actions & spells"], ["advanced", "Advanced"]];

function asExpression(value) {
    return value === undefined || value === null || (typeof value === "string" && !value.trim())
        ? null : String(value).trim();
}

function validResistanceList(list) {
    return Array.isArray(list) && list.every(resistance => typeof resistance === "string" ||
        (resistance && typeof resistance.dtype === "string" && resistance.dtype.trim()));
}

function normalizeNumber(record, key, label, {min, max, optional = false} = {}) {
    const value = numeric(record[key], optional ? null : NaN);
    if (value === null && optional) {
        record[key] = null;
        return;
    }
    if (!Number.isInteger(value) || !(min === undefined || value >= min) || !(max === undefined || value <= max)) {
        throw new Error(`${label} must be an integer${min !== undefined && max !== undefined
            ? ` from ${min} to ${max}` : min !== undefined ? ` of at least ${min}` : ""}.`);
    }
    record[key] = value;
}

function validateCharacter(record) {
    const value = mergeProfile(record);
    delete value.actionIds;
    value.name = String(value.name ?? "").trim();
    if (!value.name) throw new Error("Enter a character name.");
    if (value.name.length > 80) throw new Error("Use up to 80 characters for the name.");
    for (const [key, label] of Object.entries({ac: "Armor class", hp: "Current HP", maxHp: "Maximum HP",
        tempHp: "Temporary HP", proficiency: "Proficiency bonus"})) normalizeNumber(value, key, label, {min: 0});
    for (const stat of STATS) normalizeNumber(value.stats, stat, labelize(stat), {min: 1});
    for (const key of ["spellMod", "spellDc", "spellAttackBonus"]) normalizeNumber(value, key, labelize(key), {optional: true});
    for (const rolls of [value.skills, value.saves]) {
        for (const [name, roll] of Object.entries(rolls)) {
            normalizeNumber(roll, "value", `${labelize(name)} modifier`, {optional: true});
            if (roll.value === null) delete roll.value;
            if (!Number.isInteger(roll.bonus ?? 0) || ![0, .5, 1, 2].includes(roll.prof ?? 0)) {
                throw new Error(`${labelize(name)} has invalid proficiency or an invalid bonus.`);
            }
        }
    }
    for (const [name, level] of Object.entries(value.levels)) {
        if (!name.trim() || !Number.isInteger(level) || level < 0) throw new Error("Class levels must be non-negative integers.");
    }
    for (const [level, slots] of Object.entries(value.spellSlots)) {
        if (!/^([1-9])$/.test(level) || !slots || typeof slots !== "object") throw new Error("Spell slots need a level from 1 to 9.");
        normalizeNumber(slots, "current", `Level ${level} current slots`, {min: 0});
        normalizeNumber(slots, "max", `Level ${level} maximum slots`, {min: slots.current});
    }
    for (const [key, label] of [["level", "Pact slot level"], ["current", "Current pact slots"], ["max", "Maximum pact slots"]]) {
        normalizeNumber(value.pactSlots, key, label, {min: key === "level" ? 1 : 0, max: key === "level" ? 9 : undefined, optional: true});
    }
    if (value.pactSlots.level != null) {
        const {level, current, max} = value.pactSlots;
        if (current === null || max === null || current > max) throw new Error("Enter a valid current and maximum pact slot count.");
        const pools = value.spellSlots[level] ?? {};
        if (current > (pools.current ?? 0) || max > (pools.max ?? 0)) {
            throw new Error("The total slots at the pact slot level must include the pact slots.");
        }
    }
    for (const coin of COINS) normalizeNumber(value.coinpurse, coin, `${coin.toUpperCase()} balance`, {min: 0});
    for (const key of Object.keys(value.deathSaves)) normalizeNumber(value.deathSaves, key, `Death save ${key}`, {min: 0, max: 3});
    if (Object.values(value.resistances).some(list => !validResistanceList(list))) {
        throw new Error("Resistances need damage type text or an Avrae resistance object.");
    }
    const names = new Set();
    for (const counter of value.counters) {
        counter.name = String(counter.name ?? "").trim();
        if (!counter.name || names.has(counter.name.toLowerCase())) throw new Error("Every counter needs a unique name.");
        names.add(counter.name.toLowerCase());
        normalizeNumber(counter, "value", `${counter.name} current value`);
        for (const expression of ["min", "max", "resetTo", "resetBy"]) counter[expression] = asExpression(counter[expression]);
        if (counter.resetTo !== null && counter.resetBy !== null) throw new Error(`Choose Reset to or Reset by for ${counter.name}.`);
        const min = numeric(counter.min, -Infinity);
        const max = numeric(counter.max, Infinity);
        if (min > max || counter.value < min || counter.value > max) {
            throw new Error(`${counter.name} must stay within its numeric bounds.`);
        }
    }
    return value;
}

function populatedModifier(character, row = {}, stat) {
    const automatic = abilityModifier(character.stats[stat]) + Math.floor(character.proficiency * (row.prof ?? 0)) + (row.bonus ?? 0);
    return {...row, value: row.value ?? automatic};
}

function resistanceString(resistance) {
    if (typeof resistance === "string") return resistance;
    return [...(resistance?.only ?? []), ...(resistance?.unless ?? []).map(tag => `non${tag}`),
        resistance?.dtype].filter(Boolean).join(" ");
}

function safeColor(value) {
    const hex = typeof value === "number" ? `#${value.toString(16).padStart(6, "0")}` : value;
    return /^#[0-9a-f]{6}$/i.test(hex ?? "") ? hex : "#d7a766";
}

const workspaceDrafts = new WeakMap();
const presets = [["blank", "Blank"], ["martial", "Martial"], ["caster", "Arcane caster"], ["adept", "Divine caster"]];

export function renderCharacters(root, app) {
    const workspace = app.state;
    const allCharacters = workspace.characters;
    const drafts = workspaceDrafts.get(workspace) ?? new Map();
    workspaceDrafts.set(workspace, drafts);
    const listSlot = node("div", {className: "char-roster-list"});
    const details = node("div", {className: "char-details"});
    const filter = node("input", {className: "char-search", attrs: {type: "search", "aria-label": "Find a character", placeholder: "Find a character"}});
    const uploads = node("input", {attrs: {type: "file", accept: ".json,application/json", hidden: true}});
    const picker = select(presets, "blank", () => {}, "New character preset");
    const requestedCharacter = app.params?.characterId ?? app.params?.recordId;
    let selected = allCharacters.find(entry => entry.id === requestedCharacter)?.id ?? allCharacters[0]?.id;
    let activeTab = "sheet";
    let draft;
    let baseline;
    let flags;
    let changingOwner = false;
    let savingCharacter = false;

    function showStatus(message, error = false) {
        if (!flags) return;
        flags.textContent = message;
        flags.classList.toggle("char-error", error);
    }

    function dirty() {
        drafts.set(draft.id, {draft, baseline});
        showStatus("Unsaved changes");
    }

    function open(id) {
        selected = id;
        activeTab = "sheet";
        renderList();
        renderDetails();
    }

    function addCharacter(data, message, bundled, assignUserId) {
        const user = workspace.users.find(entry => entry.id === assignUserId);
        if (assignUserId != null && !user) throw new Error("That player is no longer in this workspace.");
        const record = validateCharacter({...data, ownerId: null, id: app.id()});
        linkImportedDefinitions(record, workspace, bundled, app.id);
        allCharacters.push(record);
        if (user) activateCharacter(workspace, user.id, record.id);
        app.save();
        filter.value = "";
        open(record.id);
        app.notify(user ? `${record.name} is active for ${user.name}.` : message);
    }

    function createFromPlaytest(assignUserId) {
        const preset = select(presets, "blank", () => {});
        const name = input("", () => {}, {required: true, placeholder: "Character name"});
        name.maxLength = 100;
        const message = node("p", {className: "char-error", attrs: {role: "alert"}});
        const submit = node("button", {className: "primary", text: "Create character", attrs: {type: "submit"}});
        const dialog = node("dialog", {attrs: {"aria-labelledby": "char-create-title"}});
        const form = node("form", {className: "form-stack"},
            node("h2", {text: "Create character", attrs: {id: "char-create-title"}}),
            field("Name", name), field("Preset", preset), message,
            node("div", {className: "toolbar"}, button("Cancel", () => dialog.close()), submit));
        form.addEventListener("submit", event => {
            event.preventDefault();
            try {
                addCharacter({...newCharacter(preset.value), name: name.value.trim()}, "Character created.", undefined, assignUserId);
                dialog.close();
            } catch (error) {
                message.textContent = error.message;
            }
        });
        dialog.append(form);
        dialog.addEventListener("close", () => dialog.remove(), {once: true});
        root.append(dialog);
        dialog.showModal();
        name.focus();
    }

    function rememberBindings() {
        const saved = workspace.users.map(user => [user, user.characterId, user.scopedCharacters]);
        return () => {
            for (const [user, characterId, scopedCharacters] of saved) {
                user.characterId = characterId;
                user.scopedCharacters = scopedCharacters;
            }
        };
    }

    function confirmDeletion(record) {
        const users = workspace.users.filter(entry => entry.characterId === record.id);
        const message = users.length
            ? `Remove ${record.name} from the roster and clear its assignment for ${users.map(user => user.name).join(", ")}?`
            : `Remove ${record.name} from the roster?`;
        const dialog = node("dialog", {attrs: {"aria-labelledby": "char-delete-title"}});
        const remove = button("Delete character", async () => {
            remove.disabled = true;
            const index = allCharacters.findIndex(entry => entry.id === record.id);
            if (index === -1) return dialog.close();
            const restoreBindings = rememberBindings();
            if (!removeRosterCharacter(workspace, record.id)) {
                remove.disabled = false;
                app.notify("The character could not be uniquely identified.", "error");
                return;
            }
            try {
                await app.save();
            } catch {
                allCharacters.splice(index, 0, record);
                restoreBindings();
                remove.disabled = false;
                return;
            }
            drafts.delete(record.id);
            dialog.close();
            open(allCharacters[Math.min(index, allCharacters.length - 1)]?.id);
            app.notify(`${record.name} deleted.`);
        }, "button danger");
        dialog.append(node("h2", {text: "Delete character?", attrs: {id: "char-delete-title"}}),
            node("p", {text: message}),
            node("p", {className: "muted", text: "Saved encounters keep their captured combatants. Shared actions and spells stay in the library."}),
            node("div", {className: "toolbar"}, button("Cancel", () => dialog.close(), "button", {autofocus: true}), remove));
        dialog.addEventListener("close", () => dialog.remove(), {once: true});
        root.append(dialog);
        dialog.showModal();
    }

    const createButton = button("New character", () => addCharacter(newCharacter(picker.value), "Character created."), "button primary");
    const importButton = button("Import JSON", () => uploads.click());
    const players = workspace.users.map(user => [user.id, user.name]);
    const player = select(players.length ? players : [["", "No players"]], workspace.selection.userId, async userId => {
        const previous = {...workspace.selection};
        workspace.selection.userId = userId;
        if (!workspace.selection.serverId) workspace.selection.channelId = `dm:${userId}`;
        player.disabled = true;
        try {
            await app.save();
        } catch {
            Object.assign(workspace.selection, previous);
            player.value = previous.userId;
        } finally {
            player.disabled = false;
            renderList();
            renderDetails();
        }
    }, "Player");
    player.disabled = !players.length;
    const playerField = node("label", {className: "char-player-control"}, node("span", {text: "Player"}), player);
    const heading = node("header", {className: "section-heading char-page-heading"},
        node("div", {}, node("h1", {text: "Characters"}),
            node("p", {className: "muted", text: "Set up sheets, link automations, and prepare characters for a local encounter."})),
        node("div", {className: "char-page-actions"}, playerField, picker, createButton, importButton, uploads));
    const roster = node("aside", {className: "char-roster panel", attrs: {"aria-label": "Character roster"}},
        node("div", {className: "char-roster-head"}, node("h2", {text: "Roster"}), filter), listSlot);
    root.replaceChildren(heading, node("div", {className: "characters-layout"}, roster, details));
    filter.addEventListener("input", renderList);
    uploads.addEventListener("change", async () => {
        const file = uploads.files?.[0];
        if (!file) return;
        try {
            if (file.size > 4 * 1024 * 1024) throw new Error("Choose a character file of 4 MB or smaller.");
            const data = JSON.parse(await file.text());
            addCharacter(importCharacter(data), "Character imported.", data);
        } catch (error) {
            app.notify(error.message);
        } finally {
            uploads.value = "";
        }
    });

    function renderList() {
        const owners = new Map(workspace.users.map(user => [user.id, user]));
        const term = filter.value.trim().toLowerCase();
        const matches = allCharacters.filter(entry =>
            [entry.name, entry.race, displayClasses(entry.levels), owners.get(entry.ownerId)?.name ?? "Unassigned"]
                .join(" ").toLowerCase().includes(term));
        if (!matches.length) {
            listSlot.replaceChildren(node("p", {className: "empty", text: term ? "No matching characters." : "Create or import a character to start."}));
            return;
        }
        listSlot.replaceChildren(...matches.map(entry => {
            const row = button("", () => open(entry.id), "char-roster-row",
                {"aria-current": entry.id === selected ? "true" : null});
            const circle = node("span", {className: "char-avatar", text: entry.name.trim().charAt(0).toUpperCase(), attrs: {"aria-hidden": "true"}});
            circle.style.setProperty("--character-color", safeColor(entry.color));
            const owner = owners.get(entry.ownerId);
            const subtitle = [displayClasses(entry.levels) || entry.race, owner?.name ?? "Unassigned"].filter(Boolean).join(" · ");
            row.append(circle, node("span", {className: "char-roster-label"},
                node("strong", {text: entry.name}),
                node("small", {text: subtitle, attrs: {title: subtitle}})));
            if (entry.id === owner?.characterId) row.append(node("span", {className: "char-active-tag", text: "Active"}));
            return row;
        }));
    }

    function resolveConflict(path) {
        return window.confirm(`The saved sheet and your draft both changed ${path}. Keep the draft value? Cancel uses the latest saved value.`);
    }

    function renderDetails() {
        const record = allCharacters.find(entry => entry.id === selected);
        if (!record) {
            details.replaceChildren(node("div", {className: "panel char-empty-sheet"}, node("h2", {text: "No sheet selected"}),
                node("p", {className: "muted", text: "Choose a preset or import a sheet to edit a character."})));
            return;
        }
        const pending = drafts.get(record.id);
        baseline = mergeProfile(structuredClone(record));
        draft = pending ? mergeCharacterDraft(pending.baseline, pending.draft, baseline, resolveConflict)
            : structuredClone(baseline);
        const user = workspace.users?.find(entry => entry.id === workspace.selection?.userId);
        const isActive = activeCharacter(workspace, user?.id)?.id === record.id;
        const owner = workspace.users.find(entry => entry.id === record.ownerId);
        flags = node("p", {className: "char-status muted", text: "", attrs: {role: "status"}});
        async function saveCharacter() {
            if (changingOwner || savingCharacter) return;
            savingCharacter = true;
            details.inert = true;
            details.setAttribute("aria-busy", "true");
            try {
                const current = allCharacters.find(entry => entry.id === draft.id);
                if (!current) throw new Error("The character is no longer in this workspace.");
                const latest = mergeProfile(structuredClone(current));
                const merged = mergeCharacterDraft(baseline, draft, latest, resolveConflict);
                const normalized = validateCharacter({...merged, ownerId: current.ownerId ?? null});
                const oldActions = new Set([...(current.automationIds ?? []), ...(current.actionIds ?? [])]);
                const oldSpells = new Set(current.spellIds ?? []);
                const links = new Set([...normalized.automationIds.filter(id => !oldActions.has(id)),
                    ...normalized.spellIds.filter(id => !oldSpells.has(id))]);
                const setupRecords = [...workspace.automations, ...workspace.spells].filter(item => links.has(item.id));
                const setup = await prepareAutomationCounters(app, normalized, setupRecords);
                if (setup.created.length) normalized.counters = setup.counters;
                const previous = allCharacters.indexOf(current);
                if (previous === -1 || workspace.characters !== allCharacters ||
                    !recordsEqual(latest, mergeProfile(current))) {
                    throw new Error("The character changed while preparing setup. Reopen the sheet and try again.");
                }
                allCharacters[previous] = normalized;
                try {
                    await app.save();
                } catch (error) {
                    if (allCharacters[previous] === normalized) allCharacters[previous] = current;
                    throw error;
                }
                drafts.delete(normalized.id);
                renderList();
                renderDetails();
                const message = setup.created.length ? `Created ${setup.created.join(", ")}.` : "Character saved.";
                if (selected === normalized.id) showStatus(message);
                app.notify(message);
            } catch (error) {
                showStatus(error.message, true);
                app.notify(error.message, "error");
            } finally {
                savingCharacter = false;
                details.inert = false;
                details.removeAttribute("aria-busy");
            }
        }
        const save = button("Save changes", saveCharacter, "button primary");
        const usable = canUseCharacter(record, user?.id);
        const use = button(isActive ? "Active in simulator" : "Use in simulator", () => {
            if (!usable) return;
            updateOwnership(() => activateCharacter(workspace, user.id, record.id),
                `${record.name} is active for ${user.name}.`);
        }, "button", {disabled: changingOwner || !usable || isActive,
            title: owner && !usable ? `Owned by ${owner.name}` : null});
        const ownerControl = select([["", "Unassigned"], ...workspace.users.map(entry => [entry.id, entry.name])],
            owner?.id, id => {
                const nextOwner = workspace.users.find(entry => entry.id === id);
                updateOwnership(() => setCharacterOwner(workspace, record.id, id || null),
                    nextOwner ? `${record.name} now belongs to ${nextOwner.name}.` : `${record.name} is unassigned.`);
            }, "Character owner");
        ownerControl.disabled = changingOwner;
        const ownerField = field("Owner", ownerControl);
        ownerField.classList.add("char-owner-control");

        async function updateOwnership(change, message) {
            if (changingOwner || savingCharacter) return;
            changingOwner = true;
            ownerControl.disabled = true;
            use.disabled = true;
            const previousOwner = record.ownerId;
            const restoreBindings = rememberBindings();
            try {
                change();
                await app.save();
                app.notify(message);
            } catch (error) {
                record.ownerId = previousOwner;
                restoreBindings();
                app.notify(error.message || String(error), "error");
            } finally {
                changingOwner = false;
                renderList();
                renderDetails();
            }
        }
        const clone = button("Duplicate", () => {
            try {
                addCharacter({...structuredClone(draft), name: `${draft.name} copy`}, "Character duplicated.");
            } catch (error) {
                showStatus(error.message, true);
            }
        });
        const exportButton = button("Export JSON", () => {
            try {
                const data = validateCharacter(draft);
                delete data.ownerId;
                const bundled = {format: "avrae-simulator-character", version: 1, character: data,
                    automations: workspace.automations.filter(item => data.automationIds.includes(item.id)),
                    spells: workspace.spells.filter(item => data.spellIds.includes(item.id))};
                portableDefinitions(data, bundled);
                download(`${data.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "character"}.json`, bundled);
            } catch (error) {
                showStatus(error.message, true);
            }
        });
        const remove = button("Delete character", () => confirmDeletion(record), "button danger");
        const actions = node("div", {className: "char-detail-actions"}, use, clone, exportButton, remove, save);
        const tabs = node("div", {className: "char-subnav", attrs: {"aria-label": "Character sections"}});
        const content = node("div", {className: "char-content"});
        function openTab(tab) {
            activeTab = tab;
            [...tabs.children].forEach(element =>
                element.setAttribute("aria-pressed", String(element.dataset.key === tab)));
            const sections = {sheet: buildSheet, checks: buildChecks, resources: buildResources,
                library: buildLibrary, advanced: buildAdvanced};
            content.replaceChildren(...sections[tab]());
        }
        for (const [key, title] of SHEET_TABS) {
            const tab = button(title, () => openTab(key), "char-subnav-button", {"aria-pressed": key === activeTab ? "true" : "false"});
            tab.dataset.key = key;
            tabs.append(tab);
        }
        const identityTitle = node("h2", {text: record.name});
        const subtitle = node("p", {className: "muted", text: displayClasses(record.levels) || "Custom character"});
        const detailHeader = node("div", {className: "char-detail-head"},
            node("div", {className: "char-detail-title"}, identityTitle, subtitle),
            node("div", {className: "char-detail-controls"}, ownerField, actions));
        details.replaceChildren(node("section", {className: "panel char-editor"}, detailHeader, tabs, content,
            node("div", {className: "char-form-footer"}, flags,
                button("Save sheet", saveCharacter, "button primary"))));
        openTab(activeTab);
        if (!recordsEqual(draft, baseline)) dirty();
        else drafts.delete(record.id);
    }

    function edit(record, key, label, config = {}) {
        return field(label, input(record[key], value => {
            record[key] = value;
            dirty();
        }, config), config.hint);
    }

    function buildSheet() {
        const edition = field("Rules", select([["2014", "2014"], ["2024", "2024"]], draft.edition, value => {
            draft.edition = value;
            dirty();
        }));
        const updateColor = value => {
            draft.color = value;
            swatches.update(value);
            dirty();
        };
        const custom = input(safeColor(draft.color), updateColor, {type: "color", name: "Custom embed accent"});
        const swatches = accentSwatches(safeColor(draft.color), value => {
            custom.value = value;
            updateColor(value);
        });
        const color = node("div", {className: "char-field char-color-field"}, node("span", {text: "Embed accent"}),
            swatches.element, field("Custom color", custom));
        const classes = buildClasses();
        const stats = grid(...STATS.map(stat => {
            const value = node("small", {text: `Modifier ${signed(abilityModifier(draft.stats[stat]))}`});
            const control = input(draft.stats[stat], statValue => {
                draft.stats[stat] = statValue;
                dirty();
            }, {type: "number", min: 1,
                onInput: () => { value.textContent = `Modifier ${signed(abilityModifier(draft.stats[stat] ?? 10))}`; }});
            const column = field(labelize(stat), control);
            column.append(value);
            return column;
        }));
        const health = grid(edit(draft, "ac", "Armor class", {type: "number", min: 0}),
            edit(draft, "hp", "Current HP", {type: "number", min: 0}),
            edit(draft, "maxHp", "Maximum HP", {type: "number", min: 0}),
            edit(draft, "tempHp", "Temporary HP", {type: "number", min: 0}),
            edit(draft, "proficiency", "Proficiency bonus", {type: "number", min: 0}));
        const resistanceFields = grid(...Object.entries(RESISTANCES).map(([key, label]) =>
            field(label, input((draft.resistances[key] ?? []).map(resistanceString).join(", "), text => {
                draft.resistances[key] = text.split(",").map(value => value.trim()).filter(Boolean);
                dirty();
            }, {placeholder: "e.g. fire, nonmagical slashing"}))));
        return [
            panel("Identity", grid(edit(draft, "name", "Name", {required: true}), edit(draft, "race", "Ancestry"),
                edit(draft, "background", "Background"), edit(draft, "creatureType", "Creature type"), edition, color)),
            panel("Ability scores", stats),
            panel("Combat stats", health, button("Restore HP", () => {
                draft.hp = draft.maxHp;
                draft.tempHp = 0;
                dirty();
                renderDetails();
            })),
            classes,
            panel("Movement in feet", grid(...MOVEMENT.map(key => edit(draft.speed, key, labelize(key), {type: "number", min: 0})))),
            panel("Damage adjustments", resistanceFields),
        ];
    }

    function buildClasses() {
        const rows = node("div", {className: "char-class-rows"});
        const name = input("", () => {}, {name: "Class name", placeholder: "Class name"});
        const level = input(1, () => {}, {name: "Class level", type: "number", min: 1});
        function renderClasses() {
            rows.replaceChildren(...Object.keys(draft.levels).map(key => node("div", {className: "char-class-row"},
                node("span", {text: key}), input(draft.levels[key], value => {
                    draft.levels[key] = value;
                    dirty();
                }, {name: `${key} level`, type: "number", min: 0}),
                button("Remove", () => {
                    delete draft.levels[key];
                    dirty();
                    renderClasses();
                }, "button", {"aria-label": `Remove ${key}`}))));
            if (!rows.childElementCount) rows.append(node("p", {className: "muted", text: "No class levels yet."}));
        }
        const add = button("Add class", () => {
            const key = name.value.trim();
            if (!key || !/^[a-z][a-z0-9 '-]{0,49}$/i.test(key) || ["constructor", "prototype"].includes(key)) {
                showStatus("Enter a class name using letters, spaces, and apostrophes or hyphens.", true);
                return;
            }
            const number = Number(level.value);
            if (!Number.isInteger(number) || number < 1) {
                showStatus("Enter a level of at least 1.", true);
                return;
            }
            draft.levels[key] = number;
            dirty();
            name.value = "";
            renderClasses();
        });
        renderClasses();
        return panel("Class levels", node("div", {}, rows, node("div", {className: "char-inline-form"}, name, level, add)));
    }

    function buildChecks() {
        const sheet = (entries, rows, title) => table(["Roll", "Modifier", "Proficiency", "Extra bonus", "Roll mode"],
            entries.map(([key, stat]) => {
                const current = rows[key] ??= {};
                const label = labelize(key);
                const calculated = () => populatedModifier(draft, {...current, value: undefined}, stat).value;
                const modifier = input(current.value, value => {
                    if (value === null) delete current.value;
                    else current.value = value;
                    dirty();
                }, {type: "number", name: `${label} modifier`, placeholder: signed(calculated())});
                const prof = select([["0", "None"], ["0.5", "Half"], ["1", "Proficient"], ["2", "Expertise"]],
                    String(current.prof ?? 0), value => {
                        current.prof = Number(value);
                        modifier.placeholder = signed(calculated());
                        dirty();
                    }, `${label} proficiency`);
                const bonus = input(current.bonus ?? 0, value => {
                    current.bonus = value ?? 0;
                    modifier.placeholder = signed(calculated());
                    dirty();
                }, {type: "number", name: `${label} extra bonus`});
                const mode = select([["", "Normal"], ["true", "Advantage"], ["false", "Disadvantage"]],
                    current.adv === undefined ? "" : String(current.adv), value => {
                        if (value === "") delete current.adv;
                        else current.adv = value === "true";
                        dirty();
                    }, `${label} roll mode`);
                return plainRow(label, modifier, prof, bonus, mode);
            }), title);
        return [
            node("p", {className: "muted char-hint", text: "Clear a modifier to calculate it from the ability score, proficiency, and extra bonus."}),
            panel("Saving throws", sheet(STATS.map(stat => [stat, stat]), draft.saves, "Saving throws")),
            panel("Skills and ability checks", sheet([...Object.entries(SKILLS), ...STATS.map(stat => [stat, stat])],
                draft.skills, "Skills and ability checks")),
        ];
    }

    function buildResources() {
        const casting = grid(edit(draft, "spellDc", "Spell save DC", {type: "number", placeholder: "Unset"}),
            edit(draft, "spellAttackBonus", "Spell attack bonus", {type: "number", placeholder: "Unset"}),
            edit(draft, "spellMod", "Spellcasting modifier", {type: "number", placeholder: "Unset"}));
        const slotsTable = table(["Level", "Remaining", "Maximum"],
            Array.from({length: 9}, (_, index) => {
                const level = index + 1;
                const slots = draft.spellSlots[level] ?? {current: 0, max: 0};
                function set(key, value) {
                    slots[key] = value ?? 0;
                    draft.spellSlots[level] = slots;
                    dirty();
                }
                return plainRow(String(level), input(slots.current, value => set("current", value),
                    {type: "number", min: 0, name: `Level ${level} remaining slots`}),
                input(slots.max, value => set("max", value), {type: "number", min: 0, name: `Level ${level} maximum slots`}));
            }), "Spell slots");
        return [
            panel("Spellcasting", casting),
            panel("Spell slots", slotsTable, button("Refill slots", () => {
                Object.values(draft.spellSlots).forEach(slots => { slots.current = slots.max; });
                if (draft.pactSlots.level != null) draft.pactSlots.current = draft.pactSlots.max;
                dirty();
                renderDetails();
            })),
            panel("Pact magic", grid(edit(draft.pactSlots, "level", "Pact slot level", {type: "number", min: 1, max: 9}),
                edit(draft.pactSlots, "current", "Pact slots remaining", {type: "number", min: 0}),
                edit(draft.pactSlots, "max", "Pact slots maximum", {type: "number", min: 0}))),
            buildCounters(),
            panel("Death saves", grid(edit(draft.deathSaves, "successes", "Successes", {type: "number", min: 0, max: 3}),
                edit(draft.deathSaves, "fails", "Failures", {type: "number", min: 0, max: 3}))),
            panel("Coin purse", grid(...COINS.map(coin => edit(draft.coinpurse, coin, coin.toUpperCase(), {type: "number", min: 0})))),
        ];
    }

    function buildCounters() {
        const list = node("div", {className: "char-counter-list"});
        function renderCounters() {
            list.replaceChildren(...draft.counters.map((counter, index) => {
                const reset = field("Reset at", select([["", "Never"], ["short", "Short rest"], ["long", "Long rest"],
                    ["hp", "Gaining HP"], ["reset", "Manual counter reset"]], counter.reset === "none" ? "" : counter.reset ?? "", value => {
                    counter.reset = value || null;
                    dirty();
                }));
                const display = field("Display", select([["", "Number"], ["bubble", "Circles"],
                    ["square", "Squares"], ["hex", "Hexagons"], ["star", "Stars"]],
                counter.displayType === "none" ? "" : counter.displayType ?? "", value => {
                    counter.displayType = value || null;
                    dirty();
                }));
                const description = field("Description", area(counter.desc, value => {
                    counter.desc = value;
                    dirty();
                }, {rows: 3}));
                return node("fieldset", {className: "char-counter"},
                    node("legend", {text: counter.name || `Counter ${index + 1}`}),
                    grid(edit(counter, "name", "Name"), edit(counter, "value", "Current value", {type: "number"}),
                        edit(counter, "min", "Minimum"), edit(counter, "max", "Maximum"), reset,
                        edit(counter, "resetTo", "Reset to"), edit(counter, "resetBy", "Reset by"),
                        edit(counter, "title", "Display title"), display), description,
                    button("Remove counter", () => {
                        draft.counters.splice(index, 1);
                        dirty();
                        renderCounters();
                    }, "button", {"aria-label": `Remove counter ${counter.name || index + 1}`}));
            }));
            if (!list.childElementCount) list.append(node("p", {className: "muted", text: "No custom counters."}));
        }
        renderCounters();
        return panel("Custom counters", list, button("Add counter", () => {
            draft.counters.push({name: "", value: 0, min: "0", max: null, reset: null});
            dirty();
            renderCounters();
            list.lastElementChild.querySelector("input")?.focus();
        }));
    }

    function buildLibrary() {
        const panels = [["Actions", "automationIds", workspace.automations, "automations"],
            ["Spellbook", "spellIds", workspace.spells, "tome"]];
        return panels.map(([heading, key, items, route]) => {
            const box = node("div", {className: "char-library-items"});
            function renderLinks() {
                const assigned = draft[key];
                const available = (items ?? []).filter(item => !assigned.includes(item.id));
                const choice = select([["", `Choose ${key === "spellIds" ? "a spell" : "an action"}`],
                    ...available.map(item => [item.id, assetName(item)])], "", () => {}, `Add to ${heading.toLowerCase()}`);
                const links = assigned.map(id => {
                    const item = items?.find(asset => asset.id === id);
                    return plainRow(item ? button(assetName(item), () => app.navigate(route, {recordId: id}), "char-text-button") :
                        "Missing record", button("Remove", () => {
                        draft[key] = draft[key].filter(keyId => keyId !== id);
                        dirty();
                        renderLinks();
                    }, "button", {"aria-label": `Remove ${item ? assetName(item) : "missing record"}`}));
                });
                box.replaceChildren(links.length ? table(["Name", ""], links, heading) :
                    node("p", {className: "muted", text: "No linked records."}),
                node("div", {className: "char-inline-form"}, choice, button("Link", () => {
                    if (!choice.value) return;
                    draft[key].push(choice.value);
                    dirty();
                    renderLinks();
                }, "button", {disabled: !available.length}),
                button(`Open ${heading === "Actions" ? "Automations" : "Tome"}`, () => app.navigate(route))));
                if (key === "automationIds") {
                    const actions = draft.actionOverrides ?? draft.native?.overrides?.attacks ?? [];
                    if (actions.length) box.append(node("h4", {text: "Action overrides"}),
                        table(["Action", ""], actions.map(action => plainRow(action.name,
                            button("Remove", () => {
                                draft.actionOverrides = actions.filter(row => row !== action);
                                dirty();
                                renderLinks();
                            }, "button", {"aria-label": `Remove action override ${action.name}`})
                        )), "Action overrides"));
                }
                const overrides = key === "spellIds"
                    ? draft.spellOverrides ?? draft.native?.overrides?.spells ?? [] : [];
                if (overrides.length) {
                    box.append(node("h4", {text: "Spell overrides"}),
                        table(["Spell", "Casting overrides", ""], overrides.map(spell => plainRow(
                            spell.name,
                            [spell.dc != null && `DC ${spell.dc}`, spell.sab != null && `Attack bonus ${spell.sab}`,
                                spell.mod != null && `Modifier ${spell.mod}`].filter(Boolean).join(", ") || "Sheet defaults",
                            button("Remove", () => {
                                draft.spellOverrides = overrides.filter(row => row !== spell);
                                dirty();
                                renderLinks();
                            }, "button", {"aria-label": `Remove spell override ${spell.name}`})
                        )), "Spell overrides"));
                }
                if (key === "spellIds" && draft.native?.spellbook?.spells?.length) {
                    box.append(node("p", {className: "muted", text:
                        `Imported sheet lists ${draft.native.spellbook.spells.length} known spells. Link a local spell definition to cast it here.`}));
                }
            }
            renderLinks();
            return panel(heading, box);
        });
    }

    function buildAdvanced() {
        const raw = area(JSON.stringify(draft.native ?? {}, null, 2), () => {}, {rows: 9, spellcheck: false, label: "Additional Avrae sheet data"});
        const cvars = area(JSON.stringify(draft.cvars ?? {}, null, 2), () => {}, {rows: 5, spellcheck: false, label: "Character variables JSON"});
        const importRaw = (control, apply, success) => {
            try {
                const value = JSON.parse(control.value);
                if (value === null || typeof value !== "object" || Array.isArray(value)) throw new Error("Enter a JSON object.");
                apply(value);
                showStatus(success);
            } catch (error) {
                showStatus(error.message, true);
            }
        };
        const descriptionOverride = field("Description override", area(draft.native?.overrides?.desc ?? "", value => {
            const native = draft.native ??= {};
            native.overrides = {...native.overrides, desc: value.trim() ? value : null};
            dirty();
        }));
        descriptionOverride.append(node("small", {className: "muted", text: "Leave blank to use the default description."}));
        const portraitOverride = field("Portrait override URL", area(draft.native?.overrides?.image ?? "", value => {
            const native = draft.native ??= {};
            native.overrides = {...native.overrides, image: value.trim() || null};
            dirty();
        }, {rows: 1, spellcheck: false}));
        portraitOverride.append(node("small", {className: "muted", text: "Leave blank to use the default portrait."}));
        return [
            panel("Character details", grid(
                field("Description", area(draft.description, value => { draft.description = value; dirty(); })),
                descriptionOverride,
                edit(draft, "image", "Portrait URL", {hint: "Stored with the sheet."}), portraitOverride)),
            panel("Character variables", node("div", {className: "char-code-block"}, cvars,
                button("Apply variables", () => importRaw(cvars, value => { draft.cvars = value; dirty(); }, "Variables changed. Save changes to keep them.")))),
            panel("Additional sheet data", node("div", {className: "char-code-block"},
                node("p", {className: "muted", text: "Edit fields preserved from a JSON import. The sheet controls take precedence for fields displayed elsewhere."}),
                raw, button("Apply JSON", () => importRaw(raw, value => { draft.native = value; dirty(); }, "Sheet data changed. Save changes to keep it.")))),
        ];
    }

    renderList();
    renderDetails();
    if (app.params?.create) createFromPlaytest(app.params.assignUserId);
}
