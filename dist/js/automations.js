import {localTomeName, spellTomeDetailsForSpells, spellTomeKey} from "./store.js";
import {editTomeDetails} from "./tome-details.js";
import * as simChat from "./chat.js";
import {prepareAutomationCounters} from "./automation-counter-setup.js";
import "../workflow-editor/automation-core.js";
import "../workflow-editor/automation-list-description.js";

const modes = {
    automations: {
        collection: "automations", singular: "action", kind: "automation", links: "automationIds",
        title: "Automations", importLabel: "Import JSON or YAML", command: "!a",
        intro: "Edit reusable action trees, assign them to characters, and test them with Avrae.",
        make(name) {
            return {_v: 2, name, activation_type: 1, automation: [
                {type: "target", target: "self", effects: [{type: "text", text: "Describe what this action does."}]},
            ]};
        },
    },
    tome: {
        collection: "spells", singular: "spell", kind: "spell", links: "spellIds",
        title: "Spell tome", importLabel: "Import Dashboard JSON", command: "!cast",
        intro: "Keep homebrew spells in one place and share them across character spellbooks.",
        make(name) {
            return {
                name, level: 1, school: "V", casttime: "1 action", range: "60 feet",
                components: {verbal: true, somatic: true}, duration: "Instantaneous",
                concentration: false, ritual: false, description: "Describe the spell.",
                automation: [{type: "target", target: "all", effects: [{type: "damage", damage: "1d6 [force]"}]}],
            };
        },
    },
};

const schools = [
    ["A", "Abjuration"], ["C", "Conjuration"], ["D", "Divination"], ["E", "Enchantment"],
    ["V", "Evocation"], ["I", "Illusion"], ["N", "Necromancy"], ["T", "Transmutation"],
];
const activations = [["", "Attack (unspecified)"], [1, "Action"], [2, "No action"], [3, "Bonus action"],
    [4, "Reaction"], [6, "Minute"], [7, "Hour"], [8, "Special"], [9, "Legendary action"],
    [10, "Mythic action"], [11, "Lair action"]];
const effectBranches = ["effects", "hit", "miss", "fail", "success", "onTrue", "onFalse", "meta"];
const editorMemory = {automations: {}, tome: {}};
const coverageLabels = {complete: "Implemented", partial: "Partial", reference: "Reference"};

function withNormalizedTargets(data) {
    return Array.isArray(data?.automation) && typeof data.name === "string" ?
        globalThis.PrestiAutomation.normalizeTargets(data) : data;
}

function defaultActionDescription(action) {
    return globalThis.PrestiListDescription.forAction(action).text;
}

function setListDefaults(data, isAction) {
    const record = structuredClone(data);
    function visitAction(action) {
        if (!action || typeof action !== "object") return;
        if (action.list_display_override == null ||
            typeof action.list_display_override === "string" && !action.list_display_override.trim()) {
            action.list_display_override = defaultActionDescription(action);
        }
        visitEffects(action.automation);
    }
    function visitEffects(effects) {
        if (!Array.isArray(effects)) return;
        for (const effect of effects) {
            if (!effect || typeof effect !== "object") continue;
            for (const branch of effectBranches) visitEffects(effect[branch]);
            if (effect.type === "ieffect2") {
                if (Array.isArray(effect.attacks)) for (const grant of effect.attacks) visitAction(grant?.attack);
                if (Array.isArray(effect.buttons)) for (const interaction of effect.buttons) visitEffects(interaction?.automation);
            }
        }
    }
    if (isAction) visitAction(record);
    else visitEffects(record.automation);
    return record;
}

function node(tag, options = {}, ...children) {
    const dom = document.createElement(tag);
    for (const [name, value] of Object.entries(options)) {
        if (name === "class") dom.className = value;
        else if (name === "text") dom.textContent = value;
        else if (name === "on") for (const [event, fn] of Object.entries(value)) dom.addEventListener(event, fn);
        else if (value !== false && value != null) dom.setAttribute(name, value === true ? "" : value);
    }
    dom.append(...children.filter(child => child != null && child !== false));
    return dom;
}

function button(text, action, className = "", options = {}) {
    return node("button", {type: "button", text, class: `button ${className}`, on: {click: action}, ...options});
}

function libraryButton(label, shortLabel, action, className = "", options = {}) {
    const control = button("", action, className, {...options, "aria-label": label, title: label,
        "data-short-label": shortLabel});
    control.append(node("span", {class: "auto-tool-label", text: label}));
    return control;
}

function canonical(data) {
    if (Array.isArray(data)) return "[" + data.map(canonical).join(",") + "]";
    if (data && typeof data === "object") {
        return "{" + Object.keys(data).sort().map(key => JSON.stringify(key) + ":" + canonical(data[key])).join(",") + "}";
    }
    return JSON.stringify(data);
}

function encodeYaml(data) {
    function scalar(value) {
        if (value && typeof value === "object") return Array.isArray(value) ? "[]" : "{}";
        if (typeof value === "number" && /e/i.test(String(value))) {
            return String(value).replace(/^(-?\d+)(e[+-]?\d+)$/i, "$1.0$2");
        }
        return JSON.stringify(value).replace(/[\u0085\u2028\u2029]/g, character =>
            "\\u" + character.codePointAt(0).toString(16).padStart(4, "0"));
    }
    function lines(value, depth) {
        const indent = "  ".repeat(depth);
        if (Array.isArray(value) && value.length) {
            return value.flatMap(item => {
                const nested = lines(item, depth + 1);
                return [indent + "- " + nested[0].trimStart(), ...nested.slice(1)];
            });
        }
        if (value && typeof value === "object" && Object.keys(value).length) {
            return Object.entries(value).flatMap(([key, item]) => {
                const name = /^[a-zA-Z_]\w*$/.test(key) && !/^(true|false|null|yes|no|on|off)$/i.test(key)
                    ? key : scalar(key);
                const nonempty = item && typeof item === "object" && Object.keys(item).length > 0;
                return nonempty ? [indent + name + ":", ...lines(item, depth + 1)] : [indent + name + ": " + scalar(item)];
            });
        }
        return [indent + scalar(value)];
    }
    return lines(data, 0).join("\n") + "\n";
}

function encode(data, format) {
    return format === "yaml" ? encodeYaml(data) : JSON.stringify(data, null, 2) + "\n";
}

function getLinks(character, type) {
    if (type.links === "spellIds") return character.spellIds || [];
    return [...new Set([...(character.automationIds || []), ...(character.actionIds || [])])];
}

function putLinks(character, type, links) {
    character[type.links] = [...new Set(links)];
    if (type.links === "automationIds") delete character.actionIds;
}

function libraryIdentity(type, record, data = record.data) {
    const payload = canonical(data);
    return type.kind === "spell" ? JSON.stringify([spellTomeKey(record), payload]) : payload;
}

function inventory(app, type) {
    const contents = new Map();
    for (const record of app.state[type.collection] || []) {
        if (!record?.data || !record.id) continue;
        const data = withNormalizedTargets(record.data);
        const signature = libraryIdentity(type, record, data);
        if (!contents.has(signature)) contents.set(signature, {id: record.id, ids: [], data});
        const entry = contents.get(signature);
        entry.ids.push(record.id);
        if (!entry.tomeName && spellTomeKey(record)) entry.tomeName = record.tomeName;
        if (!entry.source && record.source) {
            entry.source = record.source;
            entry.automationCoverage = record.automationCoverage;
        }
        if (!entry.compendium && record.compendium) entry.compendium = record.compendium;
    }
    const ordered = [...contents.values()];
    for (const entry of ordered) {
        entry.holders = app.state.characters.filter(character => getLinks(character, type).some(id => entry.ids.includes(id)));
    }
    return ordered.sort((left, right) => left.data.name.localeCompare(right.data.name));
}

function download(name, contents, format) {
    const mime = format === "yaml" ? "application/yaml" : "application/json";
    const file = new Blob([contents], {type: mime});
    const url = URL.createObjectURL(file);
    const link = node("a", {href: url, download: `${name}.${format}`});
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function safeFilename(name) {
    return name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "avrae-export";
}

function countNodes(nodes) {
    if (!Array.isArray(nodes)) return 0;
    return nodes.reduce((total, item) => total + 1
        + effectBranches.reduce((count, key) => count + countNodes(item?.[key]), 0)
        + (Array.isArray(item?.attacks) ? item.attacks.reduce((count, grant) => count + countNodes(grant.attack?.automation), 0) : 0)
        + (Array.isArray(item?.buttons) ? item.buttons.reduce((count, grant) => count + countNodes(grant.automation), 0) : 0), 0);
}

function choice(value, values, setter, options = {}) {
    const select = node("select", options, ...values.map(([key, label]) => node("option", {value: key, text: label})));
    select.value = String(value ?? "");
    select.addEventListener("change", () => setter(select.value));
    return select;
}

function field(label, control) {
    return node("label", {class: "form-field auto-field"}, node("span", {text: label}), control);
}

function textControl(value, setter, options = {}) {
    const control = node(options.multiline ? "textarea" : "input", {
        type: options.multiline ? null : options.type || "text", rows: options.multiline ? options.rows ?? 4 : null,
        placeholder: options.placeholder, maxlength: options.maxLength, spellcheck: options.spellcheck,
    });
    control.value = value ?? "";
    control.addEventListener("input", () => setter(control.value));
    return control;
}

function check(label, value, setter) {
    const input = node("input", {type: "checkbox"});
    input.checked = !!value;
    input.addEventListener("change", () => setter(input.checked));
    return node("label", {class: "auto-check"}, input, node("span", {text: label}));
}

function entryDetail(mode, data) {
    if (mode === "tome") return `${Number(data.level) === 0 ? "Cantrip" : `Level ${data.level}`} · ${schools.find(([id]) => id === data.school)?.[1] || data.school || "Other"}`;
    return activations.find(([value]) => value === (data.activation_type ?? ""))?.[1] || "Unspecified";
}

function catalogSource(entry) {
    if (!entry?.source) return entry?.tomeName || "";
    const coverage = {complete: "Automated", partial: "Partial automation", reference: "Reference only"};
    return [entry.source, entry.tomeName, coverage[entry.automationCoverage]].filter(Boolean).join(" · ");
}

function spellCoverage(entry) {
    const coverage = entry.automationCoverage;
    return Object.hasOwn(coverageLabels, coverage) ? coverage : entry.data.automation?.length ? "complete" : "reference";
}

function quickValidate(type, data) {
    if (!data || Array.isArray(data) || typeof data !== "object") throw new Error(`An Avrae ${type.singular} is a JSON or YAML object.`);
    if (typeof data.name !== "string" || !data.name.trim()) throw new Error(`The ${type.singular} needs a name.`);
    if (type.kind === "automation" && !Array.isArray(data.automation)) throw new Error("An action needs an automation array.");
    if (data.automation != null && !Array.isArray(data.automation)) throw new Error("Automation needs to be an array of Avrae nodes.");
    if (type.kind === "spell") {
        if (!Number.isInteger(data.level) || data.level < 0 || data.level > 9) throw new Error("Choose a spell level from 0 to 9.");
        for (const key of ["school", "casttime", "range", "duration", "description"]) {
            if (typeof data[key] !== "string") throw new Error(`The spell needs a ${key === "casttime" ? "casting time" : key}.`);
        }
        if (!data.components || typeof data.components !== "object" || Array.isArray(data.components)) {
            throw new Error("Spell components must be a Dashboard JSON object.");
        }
    }
    return withNormalizedTargets(data);
}

// Imports, edits and deletions must commit the library and its assignments together.
export async function saveLibrary(app, collection, records, characters = app.state.characters) {
    const previousRecords = app.state[collection];
    const previousCharacters = app.state.characters;
    const previousDetails = app.state.spellTomeDetails;
    const details = collection === "spells" ? spellTomeDetailsForSpells(previousDetails ?? {}, records) : previousDetails;
    if (collection === "spells") app.state.spellTomeDetails = details;
    app.state[collection] = records;
    app.state.characters = characters;
    try {
        await app.save();
    } catch (error) {
        if (collection === "spells" && app.state.spellTomeDetails === details) {
            app.state.spellTomeDetails = previousDetails;
        }
        if (app.state[collection] === records) app.state[collection] = previousRecords;
        if (app.state.characters === characters) app.state.characters = previousCharacters;
        throw error;
    }
}

export async function importLibrary(app, mode, items) {
    const type = modes[mode];
    const records = [...app.state[type.collection]];
    const known = new Map(inventory(app, type).map(entry => [libraryIdentity(type, entry), entry.id]));
    let last;
    let duplicateCount = 0;
    for (const data of items) {
        const signature = libraryIdentity(type, {data});
        last = known.get(signature);
        if (last) {
            duplicateCount++;
            continue;
        }
        last = app.id();
        records.push({id: last, data});
        known.set(signature, last);
    }
    if (duplicateCount < items.length) await saveLibrary(app, type.collection, records);
    return {last, duplicateCount};
}

function renderLibrary(root, app, mode) {
    const type = modes[mode];
    const remembered = editorMemory[mode];
    let query = remembered.query || "";
    let selectedId = app.params?.recordId || remembered.id;
    let selectedTab = "Workflow";
    let draft = null;
    let draftTome = "";
    let holders = new Set();
    let isNew = false;
    let dirty = false;
    let sourceDirty = false;
    let format = "json";
    let source = "";
    let workflowDraft = null;
    let sort = remembered.sort || {key: "name", ascending: true};
    let descriptions = null;
    let descriptionRequest;
    let describing = false;
    let previewCharacter;
    let status = "";
    let statusKind = "";
    let busy = false;
    let entries = inventory(app, type);
    let selectedRow;
    const wrapper = node("div", {class: "auto-catalog"});
    const listHead = node("div", {class: "auto-list-head"});
    const contextLabel = node("span", {class: "muted auto-preview-context"});
    const results = node("div", {class: "auto-results"});
    const list = node("section", {class: "panel auto-list", "aria-label": `${type.title} library`}, listHead, results);
    const controls = node("div");
    const workflow = logicPanel();
    const otherView = node("div");
    const footer = node("footer", {class: "auto-editor-foot"}, button("Delete", remove, "danger", {"data-async": true}));
    const editor = node("section", {class: "panel auto-editor"}, controls, workflow.panel, otherView, footer);
    wrapper.append(node("header", {class: "section-heading auto-heading"},
        node("div", {}, node("h1", {text: type.title}), node("p", {class: "muted", text: type.intro}))),
        node("div", {class: "auto-grid"}, list, editor));
    root.replaceChildren(wrapper);

    function chosen() {
        return entries.find(entry => entry.ids.includes(selectedId));
    }

    // Rebuild the index only after the library or its character assignments change.
    function reloadLibrary(id) {
        entries = inventory(app, type);
        accept(id == null ? entries[0] : entries.find(entry => entry.id === id));
    }

    function accept(entry) {
        selectedId = entry?.id || null;
        remembered.id = selectedId;
        draft = entry ? structuredClone(entry.data) : null;
        draftTome = entry?.tomeName || "";
        holders = new Set(entry?.holders.map(holder => holder.id) || []);
        workflowDraft = null;
        isNew = false;
        dirty = false;
        sourceDirty = false;
        source = "";
        status = "";
        statusKind = "";
        remembered.draft = null;
    }

    function retainDraft() {
        if (!dirty) return;
        remembered.draft = {
            workspace: app.state, selectedId, draft, draftTome, holders, isNew, sourceDirty,
            source, format, selectedTab, workflowDraft, status, statusKind,
        };
    }

    function canLeave() {
        return !dirty || window.confirm("Discard the unsaved changes?");
    }

    function begin(template = null) {
        if (!canLeave()) return;
        const name = mode === "tome" ? "Untitled spell" : "Untitled action";
        selectedId = null;
        draftTome = "";
        draft = template ? structuredClone(template) : type.make(name);
        if (template) draft.name += " (copy)";
        holders.clear();
        dirty = true;
        isNew = true;
        sourceDirty = false;
        workflowDraft = null;
        source = "";
        status = "";
        statusKind = "";
        selectedTab = "Workflow";
        highlight(selectedRow, false);
        selectedRow = null;
        refreshEditor();
        editor.querySelector(".auto-save")?.focus();
    }

    function highlight(row, selected) {
        if (!row) return;
        row.dataset.selected = String(selected);
        row.querySelector(".auto-title-cell").setAttribute("aria-pressed", String(selected));
    }

    function selection(entry, row) {
        if (busy || (entry.id === selectedId && !isNew) || !canLeave()) return;
        const scrolling = document.scrollingElement;
        const pageScroll = scrolling?.scrollTop;
        accept(entry);
        selectedTab = "Workflow";
        highlight(selectedRow, false);
        selectedRow = row;
        highlight(row, true);
        refreshEditor();
        if (scrolling && scrolling.scrollTop !== pageScroll) scrolling.scrollTop = pageScroll;
    }

    function setStatus(message = "", kind = "") {
        status = message;
        statusKind = kind;
        const indicator = editor.querySelector(".auto-status");
        if (indicator) {
            indicator.textContent = status || (dirty ? "Unsaved changes" : "");
            indicator.dataset.kind = status ? kind : "dirty";
            indicator.hidden = !indicator.textContent;
        }
    }

    function mark() {
        dirty = true;
        setStatus();
        retainDraft();
        const save = editor.querySelector(".auto-save");
        if (save) {
            save.dataset.disabled = "false";
            save.disabled = busy;
        }
        const test = editor.querySelector(".auto-test");
        if (test) {
            test.dataset.disabled = "true";
            test.disabled = true;
        }
    }

    function change(data, key, value) {
        value === undefined ? delete data[key] : data[key] = value;
        mark();
    }

    async function parseWithEngine(text, selectedFormat) {
        if (selectedFormat === "json") JSON.parse(text);
        const engine = await app.getEngine();
        const result = await engine.validate({kind: type.kind, text, format: selectedFormat});
        if (result.errors?.length) throw new Error(result.errors.join("\n"));
        return result.data;
    }

    async function synchronizeSource() {
        if (workflowDraft?.valid === false) throw new Error(workflowDraft.error || "Resolve the workflow issue before saving.");
        if (!sourceDirty) return;
        const result = await parseWithEngine(source, format);
        draft = quickValidate(type, result);
        sourceDirty = false;
        workflowDraft = null;
    }

    function stageRecord(data, previous, selectedHolders, selectedTome) {
        const records = app.state[type.collection];
        const signature = libraryIdentity(type, {data, source: previous?.source, tomeName: selectedTome});
        const duplicate = entries.find(entry => libraryIdentity(type, entry) === signature &&
            !entry.ids.some(id => previous?.ids.includes(id)));
        const id = duplicate?.id || previous?.id || app.id();
        const oldIds = new Set(previous?.ids || []);
        const mergedIds = new Set(duplicate?.ids || []);
        const assignments = new Map();
        for (const character of app.state.characters) {
            const links = getLinks(character, type);
            const wasLinked = links.some(link => oldIds.has(link) || mergedIds.has(link));
            if (!wasLinked && !selectedHolders.has(character.id)) continue;
            const mergeHolder = links.some(link => mergedIds.has(link));
            const retained = links.filter(link => !oldIds.has(link) && !mergedIds.has(link));
            const linked = mergeHolder || selectedHolders.has(character.id);
            if (linked) retained.push(id);
            const next = {...character};
            putLinks(next, type, retained);
            assignments.set(character.id, {original: character, next, newlyLinked: linked && !wasLinked});
        }
        const remove = new Set([...oldIds, ...mergedIds]);
        const record = {...records.find(item => item.id === id), id, data};
        if (mode === "tome" && selectedTome !== undefined && !duplicate && record.source !== "SRD 5.1") {
            if (selectedTome) record.tomeName = selectedTome;
            else delete record.tomeName;
        }
        const compendiumSource = duplicate?.compendium ? duplicate : previous;
        if (!record.compendium && compendiumSource?.compendium) {
            record.compendium = compendiumSource.compendium;
            record.source ??= compendiumSource.source;
            record.automationCoverage ??= compendiumSource.automationCoverage;
        }
        const nextRecords = records.filter(item => !remove.has(item.id) && item.id !== id);
        nextRecords.push(record);
        return {id, merged: !!duplicate, record, records: nextRecords, assignments};
    }

    async function save() {
        if (busy || !draft) return;
        setStatus("Validating with Avrae…", "working");
        busy = true;
        updateBusy();
        try {
            await synchronizeSource();
            const sourceData = setListDefaults(quickValidate(type, draft), mode === "automations");
            const parsed = await parseWithEngine(encode(sourceData, "json"), "json");
            const previousRecords = app.state[type.collection];
            const previousCharacters = app.state.characters;
            const result = stageRecord(quickValidate(type, parsed), chosen(), holders,
                mode === "tome" ? localTomeName(draftTome) : undefined);
            const counterMessages = [];
            if (result.record.compendium?.setup?.counters?.length) {
                for (const assignment of result.assignments.values()) {
                    if (!assignment.newlyLinked) continue;
                    setStatus("Preparing character counters…", "working");
                    const {counters, created} = await prepareAutomationCounters(app, assignment.original, [result.record]);
                    if (created.length) {
                        assignment.next.counters = counters;
                        counterMessages.push(`Created ${created.join(", ")} for ${assignment.next.name}.`);
                    } else {
                        counterMessages.push(`Kept the existing counters for ${assignment.next.name}.`);
                    }
                }
            }
            if (app.state[type.collection] !== previousRecords || app.state.characters !== previousCharacters ||
                [...result.assignments.values()].some(({original}) => !previousCharacters.includes(original))) {
                throw new Error("The library or character sheets changed during saving. Try again.");
            }
            const nextCharacters = result.assignments.size ?
                previousCharacters.map(character => result.assignments.get(character.id)?.next ?? character) : previousCharacters;
            await saveLibrary(app, type.collection, result.records, nextCharacters);
            reloadLibrary(result.id);
            const saved = result.merged ? "Saved as the existing matching entry." : "Saved and validated.";
            setStatus([saved, ...counterMessages].join(" "), "success");
            app.notify(result.merged ? "Matching entries merged." : `${mode === "tome" ? "Spell" : "Action"} saved.`);
        } catch (error) {
            setStatus(error.message || String(error), "error");
        } finally {
            busy = false;
            paint();
        }
    }

    async function changeTab(next) {
        if (selectedTab === next || busy) return;
        if (workflowDraft?.valid === false) {
            setStatus(workflowDraft.error || "Resolve the workflow issue before switching views.", "error");
            return;
        }
        if (sourceDirty) {
            setStatus("Checking source…", "working");
            busy = true;
            updateBusy();
            try {
                await synchronizeSource();
                setStatus();
            } catch (error) {
                setStatus(error.message || String(error), "error");
                busy = false;
                updateBusy();
                return;
            }
            busy = false;
        }
        selectedTab = next;
        source = encode(draft, format);
        refreshEditor();
    }

    async function changeFormat(next) {
        if (next === format || busy) return;
        try {
            if (sourceDirty) {
                busy = true;
                updateBusy();
                await synchronizeSource();
            }
            format = next;
            source = encode(draft, format);
            busy = false;
            refreshEditor();
        } catch (error) {
            setStatus(error.message || String(error), "error");
            busy = false;
            refreshEditor();
        }
    }

    function updateBusy() {
        wrapper.setAttribute("aria-busy", String(busy));
        for (const control of listHead.querySelectorAll("button[data-async]")) control.disabled = busy;
        for (const control of editor.querySelectorAll("button[data-async], input, select, textarea")) {
            control.disabled = busy || control.dataset.disabled === "true";
        }
    }

    async function remove() {
        const entry = chosen();
        if (!entry || !window.confirm(`Delete ${entry.data.name}${entry.holders.length ? " and remove it from its characters" : ""}?`)) return;
        const ids = new Set(entry.ids);
        const characters = app.state.characters.map(character => {
            const links = getLinks(character, type);
            if (!links.some(id => ids.has(id))) return character;
            const next = {...character};
            putLinks(next, type, links.filter(id => !ids.has(id)));
            return next;
        });
        const records = app.state[type.collection].filter(record => !ids.has(record.id));
        busy = true;
        updateBusy();
        try {
            await saveLibrary(app, type.collection, records, characters);
            reloadLibrary();
            app.notify(`${mode === "tome" ? "Spell" : "Action"} deleted.`);
        } catch (error) {
            setStatus(error.message || String(error), "error");
        } finally {
            busy = false;
            paint();
        }
    }

    function startTest() {
        const selected = simChat.chatContext(app).characterId;
        const characterId = holders.has(selected) ? selected : holders.values().next().value;
        if (!characterId || dirty) return;
        app.navigate("chat", {command: `${type.command} ${JSON.stringify(draft.name)}`, characterId});
    }

    function exportRecord(selectedFormat) {
        if (!draft || sourceDirty) return;
        download(safeFilename(draft.name), encode(draft, selectedFormat), selectedFormat);
    }

    async function copySource() {
        const input = editor.querySelector(".auto-source");
        if (!input) return;
        try {
            await navigator.clipboard.writeText(input.value);
            app.notify(`${format.toUpperCase()} copied.`);
        } catch {
            input.focus();
            input.select();
            app.notify("Source selected. Use your browser’s copy command.");
        }
    }

    function openImport() {
        if (!canLeave()) return;
        const dialog = node("dialog", {class: "auto-dialog"});
        let importFormat = "json";
        const sourceInput = textControl("", () => {}, {multiline: true, rows: 10});
        sourceInput.className = "auto-source";
        sourceInput.placeholder = `Paste Avrae ${mode === "tome" ? "spell JSON" : "action JSON or YAML"}`;
        const errorText = node("p", {class: "auto-status", role: "status", hidden: true});
        const importLabel = mode === "tome" ? "Dashboard spell JSON" : "Avrae action export";
        const file = node("input", {type: "file", accept: ".json,.yaml,.yml,.txt,application/json,application/yaml"});
        let importType = null;
        if (mode === "automations") {
            importType = choice("json", [["json", "JSON"], ["yaml", "YAML"]], value => importFormat = value);
        }
        file.addEventListener("change", async () => {
            const picked = file.files[0];
            if (!picked) return;
            if (picked.size > 2_000_000) {
                errorText.textContent = "Choose a file under 2 MB.";
                errorText.dataset.kind = "error";
                errorText.hidden = false;
                return;
            }
            sourceInput.value = await picked.text();
            if (importType && /\.ya?ml$/i.test(picked.name)) {
                importFormat = "yaml";
                importType.value = "yaml";
            }
        });
        async function doImport() {
            const payload = sourceInput.value.trim();
            if (!payload) {
                errorText.textContent = "Paste an export or choose a file.";
                errorText.dataset.kind = "error";
                errorText.hidden = false;
                return;
            }
            importButton.disabled = true;
            errorText.textContent = "Validating with Avrae…";
            errorText.dataset.kind = "working";
            errorText.hidden = false;
            try {
                const parsed = await parseWithEngine(payload, importFormat);
                const items = (Array.isArray(parsed) ? parsed : [parsed]).map(value => quickValidate(type, value));
                if (!items.length) throw new Error("The export is empty.");
                const {last, duplicateCount} = await importLibrary(app, mode, items);
                reloadLibrary(last);
                selectedTab = "Workflow";
                dialog.close();
                const added = items.length - duplicateCount;
                app.notify(duplicateCount ? `${added} added. ${duplicateCount} already in the library.` : `${added} ${type.singular}${added === 1 ? "" : "s"} imported.`);
                paint();
            } catch (error) {
                errorText.textContent = error.message || String(error);
                errorText.dataset.kind = "error";
                importButton.disabled = false;
            }
        }
        const importButton = button("Validate and import", doImport, "primary");
        dialog.append(node("h2", {text: `Import ${type.singular}s`}), node("p", {class: "muted",
            text: mode === "tome" ? "Paste a spell or a list exported in Dashboard JSON." : "An export can contain one action or a list of actions."}),
            node("div", {class: "auto-import-options"}, field("Choose file", file), importType && field("Format", importType)),
            field(importLabel, sourceInput), errorText,
            node("div", {class: "auto-actions"}, button("Cancel", () => dialog.close()), importButton));
        dialog.addEventListener("close", () => dialog.remove(), {once: true});
        root.append(dialog);
        dialog.showModal();
    }

    function metadataFields() {
        const body = node("div", {class: "auto-fields"});
        const set = (key, value) => change(draft, key, value);
        body.append(field("Name", textControl(draft.name, value => set("name", value), {maxLength: 100})));
        if (mode === "automations") {
            const defaultDescription = defaultActionDescription(draft);
            const listDescription = textControl(draft.list_display_override || defaultDescription,
                value => set("list_display_override", value || undefined), {multiline: true, rows: 3});
            listDescription.addEventListener("blur", () => {
                if (!listDescription.value) listDescription.value = defaultDescription;
            });
            body.append(field("Activation", choice(draft.activation_type ?? "", activations,
                value => set("activation_type", value ? Number(value) : undefined))),
                field("Custom verb", textControl(draft.verb, value => set("verb", value || undefined), {placeholder: "attacks with"})),
                field("Flavor text", textControl(draft.phrase, value => set("phrase", value || undefined), {multiline: true, rows: 3})),
                node("div", {class: "auto-span"}, field("List description", listDescription)),
                node("div", {class: "auto-span"}, check("Use a proper name", draft.proper, value => set("proper", value))));
        } else {
            if (chosen()?.source !== "SRD 5.1") {
                body.append(field("Local tome", textControl(draftTome, value => {
                    draftTome = value;
                    mark();
                }, {maxLength: 60, placeholder: "Blank means shared"})),
                node("p", {class: "muted", text: "Name a group, then select it in Playtest with !tome <name>."}));
                const savedTome = chosen()?.tomeName;
                if (savedTome) {
                    body.append(node("div", {class: "auto-span"},
                        button(`Edit tome details: ${savedTome}`,
                            () => editTomeDetails(root, app, savedTome))));
                }
            }
            body.append(field("Level", choice(draft.level, Array.from({length: 10}, (_, i) => [i, i ? `Level ${i}` : "Cantrip"]),
                value => set("level", Number(value)))),
                field("School", choice(draft.school, schools, value => set("school", value))),
                field("Casting time", textControl(draft.casttime, value => set("casttime", value))),
                field("Range", textControl(draft.range, value => set("range", value))),
                field("Duration", textControl(draft.duration, value => set("duration", value))),
                field("Material component", textControl(typeof draft.components?.material === "string" ? draft.components.material : "",
                    value => change(draft.components ??= {}, "material", value || undefined))),
                node("div", {class: "auto-span auto-toggles"},
                    check("Verbal", draft.components?.verbal, value => change(draft.components ??= {}, "verbal", value)),
                    check("Somatic", draft.components?.somatic, value => change(draft.components ??= {}, "somatic", value)),
                    check("Concentration", draft.concentration, value => set("concentration", value)),
                    check("Ritual", draft.ritual, value => set("ritual", value))),
                node("div", {class: "auto-span"}, field("Description", textControl(draft.description, value => set("description", value),
                    {multiline: true, rows: 5}))),
                node("div", {class: "auto-span"}, field("At higher levels", textControl(draft.higherlevels,
                    value => set("higherlevels", value || undefined), {multiline: true, rows: 3}))));
        }
        return body;
    }

    function assignmentPanel() {
        const characters = [...app.state.characters].sort((a, b) => a.name.localeCompare(b.name));
        const title = mode === "tome" ? "Character spellbooks" : "Assigned characters";
        const panel = node("section", {class: "auto-assignment"},
            node("div", {class: "auto-assignment-head"}, node("h3", {text: title}),
                node("span", {class: "auto-count", text: String(holders.size)})));
        if (!characters.length) {
            panel.append(node("p", {class: "muted", text: "Create a character to use this in the simulator."}),
                button("Open Characters", () => app.navigate("characters")));
            return panel;
        }
        const list = node("div", {class: "auto-assignment-list"});
        const counter = panel.querySelector(".auto-count");
        for (const character of characters) {
            const toggle = check(character.name, holders.has(character.id), value => {
                if (value) holders.add(character.id);
                else holders.delete(character.id);
                counter.textContent = String(holders.size);
                mark();
            });
            const open = button("View", () => {
                if (canLeave()) app.navigate("characters", {recordId: character.id});
            }, "auto-plain", {"aria-label": `View ${character.name}`});
            list.append(node("div", {class: "auto-holder"}, toggle, open));
        }
        panel.append(list);
        return panel;
    }

    function compendiumPanel(info) {
        if (!info) return null;
        const {setup = {}, dependencies = {}} = info;
        const addRow = (label, value) => value
            ? [node("dt", {text: label}), node("dd", {}, value)]
            : [];
        const codeList = lines => lines?.length
            ? node("div", {class: "auto-compendium-code"},
                ...lines.map(text => node("code", {text: String(text)})))
            : null;
        const counterSettings = setup.counters?.length ? node("div", {class: "auto-compendium-code"},
            ...setup.counters.map(({name, args}) => node("div", {}, node("div", {text: name}),
                args && node("code", {text: args})))) : null;
        const cvars = setup.cvars?.map(cvar => typeof cvar === "string" ? cvar : `${cvar.name} = ${cvar.value}`);
        const textEntities = dependencies.textEntities?.map(ref => `${ref.typeId}/${ref.id}`);
        return node("section", {class: "auto-assignment auto-compendium"},
            node("h3", {text: "Compendium details"}),
            node("dl", {},
                ...addRow("Entry", info.entry),
                ...addRow("Required counters", dependencies.counterNames?.join(", ")),
                ...addRow("Counter settings", counterSettings),
                ...addRow("Character variables", codeList(cvars)),
                ...addRow("Spell slot levels", dependencies.spellSlots?.join(", ")),
                ...addRow("Referenced spells", dependencies.spellIds?.join(", ")),
                ...addRow("Referenced text", textEntities?.join(", ")),
                ...addRow("Runtime choices", dependencies.runtimeChoice ? "May require a choice when run." : null),
                ...addRow("Source gvar", info.gvar ? node("code", {text: info.gvar}) : null)),
            counterSettings && node("p", {class: "muted", text: "Saving a new character assignment creates its missing counters."}));
    }

    function logicPanel() {
        const title = mode === "tome" ? "Spell automation workflow" : "Action automation workflow";
        const note = node("p", {class: "muted auto-workflow-note", text: "Opening workflow editor…", role: "status"});
        const frame = node("iframe", {class: "auto-workflow-frame", title, allow: "clipboard-write"});
        const panel = node("div", {class: "auto-workflow"}, note, frame);
        let mount;
        let revision = 0;

        function showError(error) {
            note.textContent = error.message || "The workflow editor could not open. Use Source to edit this record.";
            note.hidden = false;
            frame.hidden = true;
        }

        function refresh() {
            const current = ++revision;
            panel.hidden = !draft || selectedTab !== "Workflow";
            if (panel.hidden || !mount) return;
            const active = () => current === revision && frame.isConnected;
            try {
                frame.hidden = false;
                mount({
                    input: {
                        kind: type.kind,
                        model: mode === "tome" ? draft.automation || [] : draft,
                        draft: workflowDraft,
                    },
                    onChange(update) {
                        if (!active()) return;
                        workflowDraft = structuredClone(update);
                        if (!update.valid) {
                            mark();
                            setStatus(update.error || "Resolve the workflow issue before saving.", "error");
                            retainDraft();
                            return;
                        }
                        const model = structuredClone(update.model);
                        const previous = mode === "tome" ? draft.automation || [] : draft;
                        if (canonical(previous) !== canonical(model)) {
                            if (mode === "tome") draft.automation = model;
                            else draft = model;
                            source = "";
                            mark();
                            const name = editor.querySelector(".auto-editor-head h2");
                            if (name) name.textContent = draft.name;
                            const summary = editor.querySelector(".auto-subtitle");
                            if (summary) summary.textContent = editorSubtitle();
                        } else if (statusKind === "error") setStatus();
                        retainDraft();
                    },
                    onResize(height) {
                        if (active()) frame.style.height = `${Math.max(420, height)}px`;
                    },
                    onSave() {
                        if (active()) return save();
                    },
                });
                note.hidden = true;
            } catch (error) {
                showError(error);
            }
        }

        // The iframe and its spell index load once. Read the latest selection when ready.
        frame.addEventListener("load", async () => {
            if (!frame.isConnected) return;
            try {
                const ready = await frame.contentWindow.simulatorWorkflowReady;
                if (!frame.isConnected) return;
                if (typeof ready !== "function") throw new Error("The workflow editor did not load.");
                mount = ready;
                refresh();
            } catch (error) {
                showError(error);
            }
        }, {once: true});
        const url = new URL("../workflow-editor/index.html", import.meta.url);
        if (app.state.preferences?.theme === "light") url.searchParams.set("theme", "light");
        frame.src = url.href;
        return {panel, refresh};
    }

    function sourcePanel() {
        if (!source) source = encode(draft, format);
        const editor = textControl(source, value => {
            source = value;
            sourceDirty = true;
            mark();
        }, {multiline: true, rows: 20, spellcheck: "false"});
        editor.className = "auto-source";
        const formatControl = choice(format, mode === "tome" ? [["json", "JSON"]] : [["json", "JSON"], ["yaml", "YAML"]],
            changeFormat, {"aria-label": "Source format"});
        return node("div", {class: "auto-code"},
            node("div", {class: "auto-code-toolbar"}, formatControl, button("Copy source", copySource)),
            field(mode === "tome" ? "Dashboard spell payload" : "Avrae action payload", editor));
    }

    function selectedContent() {
        if (selectedTab === "Source") return sourcePanel();
        return node("div", {class: "auto-details"}, metadataFields(),
            node("div", {class: "auto-editor-aside"}, assignmentPanel(), compendiumPanel(chosen()?.compendium)));
    }

    function editorSubtitle() {
        return [entryDetail(mode, draft), `${countNodes(draft.automation)} steps`, catalogSource(chosen())]
            .filter(Boolean).join(" · ");
    }

    function refreshEditor() {
        retainDraft();
        renderControls();
        footer.hidden = !draft || isNew;
        if (draft && selectedTab !== "Workflow") otherView.replaceChildren(selectedContent());
        else otherView.replaceChildren();
        workflow.refresh();
        updateBusy();
    }

    function renderControls() {
        if (!draft) return controls.replaceChildren(node("div", {class: "auto-empty"},
            node("h2", {text: `No ${type.singular}s yet`}),
            node("p", {class: "muted", text: `Create an Avrae ${type.singular} or import an existing export.`}),
            button(`New ${type.singular}`, () => begin(), "primary")));
        const saveButton = button("Save changes", save, "primary auto-save", {
            "data-async": true, "data-disabled": String(!dirty), disabled: !dirty,
        });
        const testButton = button("Test in simulator", startTest, "auto-test", {
            disabled: dirty || !holders.size, title: !holders.size ? "Assign a character to test this entry" : null,
            "data-async": true, "data-disabled": String(dirty || !holders.size),
        });
        const exportMenu = node("details", {class: "auto-menu"},
            node("summary", {class: "button", text: "Export"}),
            node("div", {class: "auto-menu-stack"},
                button("Download JSON", () => exportRecord("json"), "", {disabled: sourceDirty}),
                mode === "automations" && button("Download YAML", () => exportRecord("yaml"), "", {disabled: sourceDirty})));
        const statusMessage = node("p", {class: "auto-status", "data-kind": status ? statusKind : "dirty", role: "status",
            text: status || (dirty ? "Unsaved changes" : ""), hidden: !status && !dirty});
        controls.replaceChildren(
            node("header", {class: "auto-editor-head"},
                node("div", {}, node("h2", {text: draft.name || `Untitled ${type.singular}`}),
                    node("p", {class: "muted auto-subtitle",
                        text: editorSubtitle()})),
                node("div", {class: "auto-actions"}, testButton, saveButton)),
            node("div", {class: "auto-switch-row"},
                node("div", {class: "auto-switch", role: "group", "aria-label": "Editor view"},
                    ...["Workflow", "Details", "Source"].map(tab => button(tab, () => changeTab(tab), "", {
                        class: "auto-segment", "aria-pressed": String(selectedTab === tab), "data-async": true,
                    }))),
                node("div", {class: "auto-actions"}, !isNew && button("Duplicate", () => begin(draft), "", {"data-async": true}), exportMenu)),
            statusMessage);
    }

    const columns = mode === "tome"
        ? [["name", "Name"], ["level", "Level"], ["type", "Casting time"], ["description", "Description"], ["holders", "Assigned"]]
        : [["name", "Name"], ["type", "Activation"], ["description", "List display"], ["holders", "Assigned"]];

    function descriptionFor(entry) {
        if (mode === "tome") return {text: entry.data.description || ""};
        const override = entry.data.list_display_override;
        const description = descriptions?.[entry.id] ?? {text: override || (describing ? "" : defaultActionDescription(entry.data))};
        // A literal plus before a negative annotation can evaluate to "+-1".
        let text = String(description.text ?? "").replace(
            /\bTo hit:[ \t]*(?:\+(?=-))?([+-](?:\d+(?:\.\d+)?|\{\{[^{}\n]+\}\}|\{[^{}\n]+\}))(?=$|[\s.,;:!?()[\]–—·*_])/gi,
            "$1 to hit",
        );
        if (!override) text = text.replace(/\bAttack: (?=(?:[+-](?:\d+|nan)|\*Variable\*) to hit\b)/gi, "");
        return {...description, text};
    }

    function sortable(entry, key) {
        if (key === "name") return entry.data.name;
        if (key === "level") return Number(entry.data.level);
        if (key === "type") return mode === "tome" ? entry.data.casttime || "" : entryDetail(mode, entry.data);
        if (key === "holders") return entry.holders.length;
        return descriptionFor(entry).text;
    }

    function compare(left, right) {
        const a = sortable(left, sort.key);
        const b = sortable(right, sort.key);
        return typeof a === "number" && typeof b === "number" ? a - b :
            String(a).localeCompare(String(b), undefined, {numeric: true, sensitivity: "base"});
    }

    function renderTable(entries) {
        const search = query.trim().toLocaleLowerCase();
        const selectedEntries = entries.filter(entry => !search ||
            [entry.data.name, sortable(entry, "type"), descriptionFor(entry).text, catalogSource(entry), entry.compendium?.entry ?? "",
                ...entry.holders.map(character => character.name)]
                .some(value => String(value).toLocaleLowerCase().includes(search)));
        selectedEntries.sort((left, right) => compare(left, right) * (sort.ascending ? 1 : -1) ||
            left.data.name.localeCompare(right.data.name));
        const header = node("tr", {}, ...columns.map(([key, label]) => {
            const direction = key === sort.key ? (sort.ascending ? "ascending" : "descending") : null;
            const control = button(label, () => {
                sort = remembered.sort = {key, ascending: key === sort.key ? !sort.ascending : true};
                refreshCatalog();
                wrapper.querySelector(`[data-sort="${key}"]`)?.focus();
            }, "auto-sort", {"data-sort": key});
            control.append(node("span", {class: "auto-sort-mark", "aria-hidden": "true",
                text: direction === "ascending" ? "▲" : direction === "descending" ? "▼" : ""}));
            return node("th", {scope: "col", class: `auto-col-${key}`, "aria-sort": direction}, control);
        }));
        const body = node("tbody");
        if (!selectedEntries.length) {
            body.append(node("tr", {}, node("td", {colspan: columns.length, class: "muted auto-no-results",
                text: search ? "No matching entries." : "No entries yet."})));
        }
        selectedRow = null;
        for (const entry of selectedEntries) {
            const active = entry.ids.includes(selectedId);
            const name = button(entry.data.name, () => selection(entry, row), "auto-title-cell", {
                "aria-pressed": String(active), title: catalogSource(entry) || null,
            });
            const kind = sortable(entry, "type") || "—";
            const display = descriptionFor(entry);
            const description = node("td", {class: "auto-description", title: display.error || null});
            const preview = node("div", {class: mode === "tome" ? "auto-spell-description" : ""});
            if (!display.text) preview.textContent = describing ? "…" : "—";
            else if (typeof simChat.richText === "function") simChat.richText(preview, display.text);
            else preview.textContent = display.text;
            description.append(preview);
            if (mode === "tome" && display.text) description.title = preview.textContent;
            if (display.error) description.append(node("small", {class: "auto-description-note", text: "Expression unavailable"}));
            const coverage = mode === "tome" ? spellCoverage(entry) : null;
            const row = node("tr", {class: "auto-record", "data-selected": String(active), "data-record-id": entry.id},
                node("td", {class: "auto-name-cell"}, node("div", {class: "auto-name-line"}, name,
                    coverage && node("span", {class: "auto-coverage-tag", "data-coverage": coverage, text: coverageLabels[coverage]})),
                    mode === "tome" && entry.tomeName && node("small", {class: "muted", text: entry.tomeName})),
                mode === "tome" && node("td", {class: "auto-level-cell"}, Number(entry.data.level) === 0 ? "Cantrip" : String(entry.data.level)),
                node("td", {class: "auto-type-cell", title: kind}, kind), description,
                node("td", {class: "auto-holder-cell", title: entry.holders.map(character => character.name).join(", ")},
                    node("span", {class: "auto-count", text: String(entry.holders.length)})));
            row.addEventListener("click", event => {
                if (!event.target.closest("a,button") && !window.getSelection()?.toString()) selection(entry, row);
            });
            if (active) selectedRow = row;
            body.append(row);
        }
        return node("table", {class: "auto-table", "data-kind": type.kind, "aria-label": `${type.title} entries`},
            node("thead", {}, header), body);
    }

    async function loadDescriptions(entries) {
        if (mode === "tome" || !entries.length) return;
        const context = simChat.chatContext(app);
        const workspace = {
            characters: app.state.characters,
            automations: app.state[type.collection],
            spells: app.state.spells,
            channels: app.state.channels,
        };
        const key = JSON.stringify([context.characterId, context.channelId, context.serverId]);
        if (descriptionRequest?.key === key &&
            Object.keys(workspace).every(name => workspace[name] === descriptionRequest.workspace[name])) return;
        const request = {key, workspace};
        descriptionRequest = request;
        descriptions = null;
        previewCharacter = null;
        describing = true;
        try {
            const engine = await app.getEngine();
            if (typeof engine.describeActions !== "function") return;
            const result = await engine.describeActions({workspace, context, characterId: context.characterId,
                ids: entries.map(entry => entry.id)});
            if (request !== descriptionRequest) return;
            descriptions = result.descriptions;
            previewCharacter = result.character;
        } catch {
            // Literal overrides and metadata remain available while the worker is unavailable.
        } finally {
            if (request === descriptionRequest) {
                describing = false;
                if (wrapper.isConnected) refreshCatalog();
            }
        }
    }

    function refreshCatalog() {
        const scroll = results.scrollTop;
        const horizontal = results.scrollLeft;
        results.replaceChildren(renderTable(entries));
        results.scrollTop = scroll;
        results.scrollLeft = horizontal;
        contextLabel.textContent = previewCharacter ? `Descriptions for ${previewCharacter}` : "";
    }

    function paint() {
        const search = textControl(query, value => {
            query = remembered.query = value;
            refreshCatalog();
        }, {type: "search", placeholder: "Search library"});
        search.setAttribute("aria-label", `Search ${type.title.toLowerCase()}`);
        listHead.replaceChildren(
            node("div", {class: "auto-catalog-title"},
                node("h2", {text: mode === "tome" ? "Spell list" : "Action list"}),
                node("span", {class: "auto-count", text: String(entries.length)}), contextLabel),
            node("div", {class: "auto-catalog-toolbar"},
                search,
                node("div", {class: "auto-library-buttons"},
                    libraryButton(type.importLabel, "Import", openImport, "", {"data-async": true}),
                    libraryButton(`New ${type.singular}`, "New", () => begin(), "primary", {"data-async": true}),
                    entries.length > 0 && libraryButton("Export library", "Export", () => download(
                        mode === "tome" ? "spell-tome" : "action-library",
                        encode(entries.map(entry => entry.data), "json"), "json"), "auto-library-export"))));
        loadDescriptions(entries);
        refreshCatalog();
        refreshEditor();
    }

    const pending = remembered.draft;
    if (pending?.workspace === app.state && (!app.params?.recordId || app.params.recordId === pending.selectedId)) {
        ({selectedId, draft, draftTome = "", holders, isNew, sourceDirty, source, format, selectedTab, workflowDraft, status, statusKind} = pending);
        dirty = true;
    } else accept(chosen() || entries[0]);
    paint();
}

export function renderAutomations(root, app) {
    renderLibrary(root, app, "automations");
}

export function renderTome(root, app) {
    renderLibrary(root, app, "tome");
}
