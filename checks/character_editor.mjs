import assert from "node:assert/strict";
import {importLibrary, saveLibrary} from "../dist/js/automations.js";
import {importCharacter, linkImportedDefinitions, mergeCharacterDraft} from "../dist/js/characters.js";
import {initialWorkspace, upgradeAutomationNodes} from "../dist/js/store.js";

// A name edit kept in Characters must not rewind later commands or a new assignment.
const workspace = initialWorkspace();
const base = workspace.characters[0];
const draft = {...structuredClone(base), name: "Edited", native: {overrides: {desc: "New description"}}};
const current = {...structuredClone(base), hp: 11, automationIds: ["new-action"],
    native: {overrides: {image: "https://example.org/image.jpg"}}};
current.spellSlots[1].current--;
const merged = mergeCharacterDraft(base, draft, current, assert.fail);
assert.equal(merged.name, draft.name);
assert.equal(merged.hp, 11);
assert.deepEqual(merged.automationIds, current.automationIds);
assert.deepEqual(merged.native.overrides, {...draft.native.overrides, ...current.native.overrides});
assert.equal(merged.spellSlots[1].current, 1);
merged.spellSlots[1].current = 0;
assert.equal(current.spellSlots[1].current, 1);
for (const keepDraft of [false, true]) {
    const result = mergeCharacterDraft(base, {...draft, hp: 17}, current, path => {
        assert.equal(path, "hp");
        return keepDraft;
    });
    assert.equal(result.hp, keepDraft ? 17 : 11);
}

// An imported override stays removable. It must never become a persistent library link.
const action = {name: "Override", automation: []};
const spell = {name: "Mending Spark", level: 1, prepared: true};
const native = {name: "Imported", max_hp: 10, attacks: [action, {name: "Base", automation: []}],
    spellbook: {spells: [spell]}, overrides: {attacks: [action], spells: [spell]}};
const imported = importCharacter(native);
let nextId = 0;
const id = () => String(++nextId);
linkImportedDefinitions(imported, workspace, native, id);
assert.deepEqual(imported.native.overrides, native.overrides);
assert.deepEqual(imported.native.attacks, []);
assert.deepEqual(imported.automationIds, ["1"]);
assert.equal(workspace.automations.at(-1).data.name, "Base");
assert.deepEqual(imported.spellIds, []);
imported.spellOverrides = [];
imported.actionOverrides = [];
const bundle = {format: "avrae-simulator-character", character: {...imported, spellIds: ["local"]},
    spells: [{id: "local", tomeName: "Moon", data: {name: "Custom"}}],
    automations: workspace.automations.slice(-1)};
const restored = importCharacter(bundle);
linkImportedDefinitions(restored, workspace, bundle, id);
assert.deepEqual(restored.spellIds, ["2"]);
assert.deepEqual(restored.automationIds, ["1"]);
assert.equal(workspace.spells.at(-1).tomeName, "Moon");
assert.deepEqual(restored.actionOverrides, []);
assert.deepEqual(restored.spellOverrides, []);
// Portable links are local to the file. An absent definition must not bind
// to a different destination record, or import an earlier valid definition.
const portable = {
    format: "avrae-simulator-character", version: 1,
    character: {...imported, automationIds: ["ember-strike"], spellIds: ["mending-spark"]},
    automations: [{id: "ember-strike", data: {name: "Portable strike", automation: []}}],
    spells: [],
};
const before = structuredClone(workspace);
assert.throws(() => linkImportedDefinitions(importCharacter(portable), workspace, portable, id),
    /missing a linked spell/i);
assert.deepEqual(workspace, before);
const duplicate = structuredClone(portable);
duplicate.automations.push({id: "ember-strike", data: {name: "Conflicting strike", automation: []}});
assert.throws(() => linkImportedDefinitions(importCharacter(duplicate), workspace, duplicate, id),
    /more than one definition for a linked action/i);
assert.deepEqual(workspace, before);

const spellData = {...structuredClone(workspace.spells[0].data), name: "Portable spark"};
portable.spells.push({id: "mending-spark", tomeName: "Star Guide", data: spellData});
const moved = importCharacter(portable);
linkImportedDefinitions(moved, workspace, portable, id);
assert.equal(workspace.automations.find(item => item.id === moved.automationIds[0]).data.name, "Portable strike");
assert.notEqual(moved.automationIds[0], "ember-strike");
assert.equal(workspace.spells.find(item => item.id === moved.spellIds[0]).tomeName, "Star Guide");
assert.notEqual(moved.spellIds[0], "mending-spark");
const retry = importCharacter(portable);
linkImportedDefinitions(retry, workspace, portable, id);
assert.deepEqual(retry.spellIds, moved.spellIds);
assert.deepEqual(retry.automationIds, moved.automationIds);
assert.deepEqual(workspace.characters, before.characters);
assert.deepEqual(workspace.spells.find(item => item.id === "mending-spark"),
    before.spells.find(item => item.id === "mending-spark"));

// Only legacy targets are normalized on reload. A custom cap is part of the authored rules.
const capped = "((1d6-4),0)kh1 [fire]";
for (const list of [workspace.automations, workspace.spells]) {
    list.push({data: {automation: [{type: "target", target: "each", effects: [{type: "damage", damage: capped}]}]}});
}
assert.equal(upgradeAutomationNodes(workspace), true);
for (const list of [workspace.automations, workspace.spells]) {
    const target = list.at(-1).data.automation[0];
    assert.equal(target.target, "all");
    assert.equal(target.effects[0].damage, capped);
}
assert.equal(upgradeAutomationNodes(workspace), false);
// Imported payloads deduplicate by content, including repeats inside the same batch.
const state = initialWorkspace();
const oldCharacters = state.characters;
const oldSpells = state.spells;
const app = {state, id, save: async () => { throw new Error("Quota exceeded"); }};
const custom = {...state.spells[0].data, name: "Moonlight"};
await assert.rejects(importLibrary(app, "tome", [custom]), /Quota exceeded/);
await assert.rejects(saveLibrary(app, "spells", [], []), /Quota exceeded/);
assert.equal(state.characters, oldCharacters);
assert.equal(state.spells, oldSpells);
let writes = 0;
app.save = async () => { writes++; };
const importedSpells = await importLibrary(app, "tome", [custom, structuredClone(custom), oldSpells[0].data]);
assert.equal(importedSpells.duplicateCount, 2);
assert.equal(importedSpells.last, oldSpells[0].id);
assert.equal(state.spells.length, 2);
assert.equal(state.characters, oldCharacters);
assert.equal((await importLibrary(app, "tome", [custom])).last, state.spells[1].id);
assert.equal(writes, 1);
console.log("PASS character_editor");
