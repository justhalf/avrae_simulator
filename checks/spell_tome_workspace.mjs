import assert from "node:assert/strict";
import {initialWorkspace, localTomeName, normalizeWorkspace, spellTomeDetailsForSpells} from "../dist/js/store.js";
import {saveLibrary, importLibrary} from "../dist/js/automations.js";

import {importCharacter, linkImportedDefinitions} from "../dist/js/characters.js";
const olderBackup = initialWorkspace();
delete olderBackup.spellTomeDetails;
olderBackup.items = [{packName:"Old pack",data:{name:"Lantern"}}];
olderBackup.itemPackDetails = {"old pack":{description:"Legacy pack"}};
assert.deepEqual(normalizeWorkspace(olderBackup).items, olderBackup.items);
assert.deepEqual(normalizeWorkspace(olderBackup).itemPackDetails, olderBackup.itemPackDetails);
assert.equal(localTomeName("  Blue   Moon  "), "Blue Moon");
assert.throws(() => localTomeName("Server Arcana"), /command/);
assert.throws(() => localTomeName("x".repeat(61)), /60 characters/);
assert.deepEqual(normalizeWorkspace(olderBackup).spellTomeDetails, {});
const workspace = normalizeWorkspace({...olderBackup, spells: [
  ...olderBackup.spells,
  {id: "night", tomeName: "Moon Road", data: {name: "Moon Thread"}},
  {id: "day", tomeName: "Sun Road", data: {name: "Solar Thread"}},
  {id: "srd", source: "SRD 5.1", tomeName: "SRD Road", data: {name: "SRD Thread"}},
], spellTomeDetails: {
  "  MOON   ROAD ": {description: " Night ", image: " https://images.example.org/moon.png "},
  "sun road": {description: "Day"},
  "srd road": {description: "Not authored tome"},
  "orphan": {description: "No spells"},
}});
const details = {"moon road": {description: "Night", image: "https://images.example.org/moon.png"},
  "sun road": {description: "Day", image: ""}};
assert.deepEqual(workspace.spellTomeDetails, details);
assert.deepEqual(normalizeWorkspace(JSON.parse(JSON.stringify(workspace))).spellTomeDetails, details);
assert.throws(() => normalizeWorkspace({...workspace, spellTomeDetails: []}), /invalid spell tome details/);
assert.throws(() => normalizeWorkspace({...workspace, spellTomeDetails: {"moon road": {image: 42}}}), /thumbnail URL/);

const records = workspace.spells.filter(row => row.id !== "night");
const pruned = {"sun road": details["sun road"]};
assert.deepEqual(spellTomeDetailsForSpells(details, records), pruned);
const app = {state: workspace, save: async () => { throw new Error("Save failed"); }};
await assert.rejects(saveLibrary(app, "spells", records), /Save failed/);
assert.deepEqual(workspace.spellTomeDetails, details);
assert.ok(workspace.spells.some(spell => spell.id === "night"));
app.save = async () => assert.deepEqual(workspace.spellTomeDetails, pruned);
await saveLibrary(app, "spells", records);
assert.deepEqual(workspace.spellTomeDetails, pruned);

// A Dashboard import has no workspace tome metadata, so it enters Shared.
// It cannot select or modify a same-payload record in a named tome.
const namedOnly = {...workspace.spells.find(spell => spell.id === "mending-spark"),
  id: "named-spark", tomeName: "Quiet Circle"};
const namedWorkspace = {...initialWorkspace(), spells: [namedOnly]};
const importing = {state: namedWorkspace, id: () => "shared-spark", save: async () => {}};
assert.deepEqual(await importLibrary(importing, "tome", [namedOnly.data, namedOnly.data]),
  {last: "shared-spark", duplicateCount: 1});
assert.deepEqual(namedWorkspace.spells.map(spell => [spell.id, spell.tomeName]),
  [["named-spark", "Quiet Circle"], ["shared-spark", undefined]]);
const bundle = {format: "avrae-simulator-character", character: {name: "Traveler", spellIds: ["remote"]},
  spells: [{...namedOnly, id: "remote", tomeName: "  QUIET   CIRCLE  "}]};
const remapped = importCharacter(bundle);
linkImportedDefinitions(remapped, namedWorkspace, bundle, importing.id);
assert.deepEqual(remapped.spellIds, ["named-spark"]);
bundle.spells[0].tomeName = "Day Circle";
const different = importCharacter(bundle);
linkImportedDefinitions(different, namedWorkspace, bundle, () => "day-spark");
assert.deepEqual(different.spellIds, ["day-spark"]);
assert.equal(namedWorkspace.spells.length, 3);
