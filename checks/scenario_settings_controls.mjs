import assert from "node:assert/strict";
import {ensureChat} from "../dist/js/chat.js";
import {openedSettingsMenus, replaySettingsMenus, validSettingsMenus} from "../dist/js/scenario-settings-controls.js";
import {initialWorkspace} from "../dist/js/store.js";

const card = (id, kind = "ss", replace = false) => ({messageId: id, ...(replace && {replaceMessageId: id}),
  components: [{id: `${kind}:${id}:home:go_lookup`, label: "Lookup settings"}]});
const issued = (...messages) => ({messages});
const state = initialWorkspace();
let issuedCount = 0;
const engine = {
  inspect: () => ({}),
  snapshot: () => ({snapshot: {schema: 1, combat: null}}),
  execute: () => issued(card(`old-${++issuedCount}`)),
  interact: () => issued(card("old-1", "ss", true)),
};
const chat = ensureChat({state, getEngine: async () => engine, id: () => crypto.randomUUID(), save() {}});
await chat.send("!servsettings");
await chat.send("!servsettings");
await chat.interact("ss:old-1:home:go_lookup");
const recording = JSON.parse(JSON.stringify(chat.recording()));
assert.deepEqual(recording.map(step => step.settingsMenus), [["ss:old-1"], ["ss:old-2"], undefined]);
assert.equal(recording[2].settingsMenuSource, true);
assert.deepEqual(openedSettingsMenus(issued(card("old-1", "ss", true))), []);
assert.equal(validSettingsMenus(["ss:old-1", "ss:old-1"]), false);
assert.equal(validSettingsMenus(["fake"]), false);
assert.equal(validSettingsMenus(["ss:old-1", "cs:old-2"]), true);

const current = [card("new-1").components[0], card("new-2").components[0]];
const replay = replaySettingsMenus(recording);
replay.add(recording[0], issued(card("new-1")));
replay.add(recording[1], issued(card("new-2")));
assert.equal(replay.resolve(current, recording[2].componentId), current[0]);
assert.equal(replay.resolve(current.slice(1), recording[2].componentId), null);
const reordered = replaySettingsMenus(recording.slice(1)); // Remove the opening step in the scenario editor.
reordered.add(recording[1], issued(card("new-2")));
assert.equal(reordered.resolve(current.slice(1), recording[2].componentId, recording[2].settingsMenuSource), null);
const legacy = replaySettingsMenus([]);
assert.equal(legacy.resolve(current, recording[2].componentId), null);
assert.equal(legacy.resolve(current.slice(0, 1), recording[2].componentId), current[0]);
assert.equal(legacy.resolve(current, current[1].id), current[1]);
const mismatched = replaySettingsMenus(recording);
mismatched.add(recording[0], issued(card("new-1", "cs")));
assert.equal(mismatched.resolve(current.slice(1), recording[2].componentId), null);
console.log("PASS scenario_settings_controls");
