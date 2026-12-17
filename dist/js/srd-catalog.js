import {stableData} from "./store.js";

const source = "SRD 5.1";
const pack = "srd51Catalog";
const version = 3;

async function loadFixture(name) {
    const response = await fetch(new URL(`../fixtures/${name}.json`, import.meta.url));
    if (!response.ok) throw new Error(`Cannot open bundled catalog file ${name}.`);
    return response.json();
}

async function fingerprint(data) {
    const bytes = new TextEncoder().encode(JSON.stringify(stableData(data)));
    const hash = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
}

export async function installSRD(workspace) {
    const installed = workspace.installedPacks?.[pack];
    if (installed === version) return false;
    const files = [["automations", "srd51-actions"]];
    if (installed !== 2) files.push(["spells", "srd51-spells"]);
    const baseline = {1: "srd51-v1-fingerprints", 2: "srd51-v2-action-fingerprints"}[installed];
    const [previous, ...catalogs] = await Promise.all([
        baseline ? loadFixture(baseline) : null,
        ...files.map(([, fixture]) => loadFixture(fixture)),
    ]);
    const entries = await Promise.all(files.map(async ([key], index) => {
        const records = catalogs[index];
        if (!Array.isArray(records) || !records.every(record => record?.id?.startsWith("srd51-") && record.data?.name)) {
            throw new Error(`Invalid bundled ${source} ${key}.`);
        }
        const destination = workspace[key] ?? [];
        const catalog = new Map(records.map(record => [record.id, record]));
        const existing = new Set(destination.map(record => record.id));
        const updated = await Promise.all(destination.map(async record => {
            const fixture = catalog.get(record.id);
            if (!fixture || !previous?.[record.id] || await fingerprint(record.data) !== previous[record.id]) return record;
            return {...record, ...fixture};
        }));
        return [key, [...updated, ...records.filter(record => !existing.has(record.id) && !previous?.[record.id])]];
    }));
    for (const [key, records] of entries) workspace[key] = records;
    (workspace.installedPacks ??= {})[pack] = version;
    return true;
}

export async function installAttackCompendium(workspace) {
    const pack = "erAddAttack";
    if (workspace.installedPacks?.[pack]) return false;
    const records = await loadFixture("er-addattack-actions");
    if (!Array.isArray(records) || !records.every(record => record?.id?.startsWith("er-addattack-") && record.data?.name)) {
        throw new Error("Invalid bundled ER attack compendium.");
    }
    const destination = workspace.automations;
    const ids = new Set(destination.map(record => record.id));
    const contents = new Set(destination.map(record => JSON.stringify(stableData(record.data))));
    for (const record of records) {
        const content = JSON.stringify(stableData(record.data));
        if (ids.has(record.id) || contents.has(content)) continue;
        destination.push(record);
        ids.add(record.id);
        contents.add(content);
    }
    (workspace.installedPacks ??= {})[pack] = 1;
    return true;
}
