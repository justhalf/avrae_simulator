import assert from "node:assert/strict";
import {ensureChat} from "../dist/js/chat.js";
import {seedReplayBindings} from "../dist/js/scenarios.js";
import {scenarioCharacterBindings, updateScenarioCharacterBinding} from "../dist/js/character-ownership.js";
import {initialWorkspace} from "../dist/js/store.js";

const state = initialWorkspace();
const capture = {schema: 1, combat: null, tomeState: {personas: {}, server: []}};
const requests = [];
const layouts = [];
const engine = {
    inspect: () => ({}),
    snapshot: () => ({snapshot: capture}),
    execute: ({context, currentDice}) => {
        layouts.push(currentDice);
        requests.push(context.recordedCharacterIds);
        return {rolls: [4], initialCharacters: requests.length === 1 ? {b: {hp: 15}} : {aster: {hp: 20}}};
    },
};
const chat = ensureChat({state, getEngine: async () => engine, id: () => crypto.randomUUID(), save() {}});
await chat.send("!multiline\n!char Beryl\n!g hp -3");
await chat.send("!g hp -4");
await chat.send("!g hp", {replay: true});
assert.deepEqual(requests, [[], ["b"], undefined]);
assert.deepEqual(chat.recording().map(step => step.currentDice), [true, true, undefined]);
assert.deepEqual(layouts, [undefined, undefined, undefined]);
await chat.send("!r 1d20", {replay: true, faces: [4], currentDice: true});
assert.equal(layouts.at(-1), true);
assert.equal(chat.recording().at(-1).currentDice, true);
assert.deepEqual(chat.session().replayStart.characters, {b: {hp: 15}, aster: {hp: 20}});
assert.deepEqual(chat.session().replayStart.tomeState, capture.tomeState);
assert.equal(capture.characters, undefined);
assert.equal(chat.recording()[0].context.recordedCharacterIds, undefined);
state.characters.push({id: "b", ownerId: "1001"}, {id: "c", ownerId: "1001"});
state.users[0].serverRoles = {"2001": "dragonspeaker"};
const live = structuredClone(state);
const copied = {};
const step = (characterId, global, server, channel) => ({context: {
    userId: "1001", characterId, characterBindings: {global, server, channel},
}});
seedReplayBindings(state, copied, [step("c", "aster", "b", "c"), step("b", "aster", "b", null)]);
const bindings = () => scenarioCharacterBindings(state, "1001", copied);
assert.deepEqual(bindings(), {global: "aster", server: "b", channel: "c"});
updateScenarioCharacterBinding(state, "1001", copied, {scope: "channel", characterId: null});
assert.deepEqual(bindings(), {global: "aster", server: "b", channel: null});
updateScenarioCharacterBinding(state, "1001", copied, {scope: "resetall", characterId: null});
assert.deepEqual(bindings(), {global: "aster", server: null, channel: null});
const edited = {};
seedReplayBindings(state, edited, [step("b", "aster", "b", "c")]);
assert.deepEqual(edited, {});
assert.deepEqual(state, live);
console.log("PASS scenario_recording");
