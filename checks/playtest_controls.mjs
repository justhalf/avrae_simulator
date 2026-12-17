import assert from "node:assert/strict";
import {setImmediate as tick} from "node:timers/promises";
import {applyCounterDefinitions, ensureChat} from "../dist/js/chat.js";
import {initialWorkspace} from "../dist/js/store.js";
import {createEngine} from "../dist/engine/client.js";

// Exercise the mounted forms and the worker reply path without a browser dependency.
class Element extends EventTarget {
    children = [];
    dataset = {};
    classList = {add() {}, toggle() {}};
    isConnected = true;
    constructor(tag) { super(); this.tag = tag; }
    setAttribute(name, value) { this[name] = value; }
    append(...children) { this.children.push(...children.filter(item => item instanceof Element)); }
    replaceChildren(...children) { this.children = []; this.append(...children); }
    get childElementCount() { return this.children.length; }
    querySelectorAll(selector) {
        return this.children.flatMap(item => {
            const match = item.tag === selector || item.className?.split(" ").includes(selector.slice(1)) ||
                selector === 'select[aria-label="Active character"]' && item.tag === "select" && item["aria-label"] === "Active character";
            return [...(match ? [item] : []), ...item.querySelectorAll(selector)];
        });
    }
    querySelector(selector) { return this.querySelectorAll(selector)[0]; }
    replaceWith() {}
    focus() { document.activeElement = this; }
    blur() { if (document.activeElement === this) document.activeElement = document.body; }
    showModal() {}
    close() {}
}
globalThis.document = {createElement: tag => new Element(tag), body: new Element("body")};
globalThis.Option = class extends Element { constructor(name, value) { super("option"); this.value = value; } };
const root = new Element("div");
const state = initialWorkspace();
const encounter = {active: true, combatants: [{id:"hero", name:"Aster", hp:24, maxHp:24}]};
state.sessions["3001"] = {events:[], state:encounter};
state.characters.push({id:"b", ownerId:"1001", name:"Beryl"}, {id:"c", ownerId:"1001", name:"Coral"});
const notices = [];
const counters = {counters: [{name:"Straße",value:2}, {name:"STRASSE",value:4}, {name:"Keep",value:1}]};
const replacement = {name:"Straße", profile:{name:"STRASSE",value:3}, overwriteNames:["Straße","STRASSE"]};
applyCounterDefinitions(counters, [{...replacement, overwriteNames:["Straße","STRASSE","STRASSE"]}]);
assert.equal(counters.counters.length, 3);
applyCounterDefinitions(counters, [replacement]);
assert.deepEqual(counters.counters, [{name:"STRASSE",value:3}, {name:"Keep",value:1}]);
let saved;
const engine = {
    inspect: () => ({state:encounter}),
    snapshot: () => ({}),
    execute: ({text}) => text.startsWith("!echo ")
        ? {messages: [{content: text.slice(6)}]}
        : {scopedCharacterChanges:[{scope:"channel", characterId:"b"}]},
    editCombatant({id, patch, metadata}) {
        if (metadata) return {state:{...encounter, metadata:{[metadata.key]:metadata.value}}};
        if (patch.hp < 0) throw new Error("Rejected edit");
        assert.equal(id, "hero");
        assert.deepEqual(patch, {hp:13});
        Object.assign(encounter.combatants[0], patch);
        return {state:encounter, runtime:{hp:patch.hp}, characterHealthUpdates:[{id:"aster", ...patch}]};
    },
};
const app = {state, getEngine: async () => engine, id: () => crypto.randomUUID(),
    save: () => { saved = structuredClone(state); }, notify: text => notices.push(text)};
const chat = ensureChat(app);
chat.mount(root);
const original = "!echo :x: :white_check_mark:";
await chat.send(original);
assert.equal(root.querySelector(".sim-command-text").textContent, "!echo ❌ ✅");
assert.equal(saved.sessions["3001"].events[0].text, original);
assert.equal(saved.sessions["3001"].events[1].content, ":x: :white_check_mark:");
assert.equal(chat.recording()[0].text, original);
// Exercise the client and mounted log together, with a worker paused between messages.
let resume;
globalThis.Worker = class extends EventTarget {
    postMessage({id, op}) {
        const reply = (value, progress = false) => this.dispatchEvent(new MessageEvent("message", {data: {id, value, progress}}));
        if (op === "init") return reply({version: "test"});
        assert.equal(op, "execute");
        reply({channelId: "3001", messages: [{content: "First"}]}, true);
        reply({channelId: "3001", messages: []}, true);
        resume = () => reply({messages: [{content: "Second"}], rolls: [12]});
    }
    terminate() {}
};
const streamingEngine = await createEngine();
delete globalThis.Worker;
const regularExecute = engine.execute;
engine.execute = streamingEngine.execute;
const sequence = "!multiline\n!echo First\n!echo Second";
const running = chat.send(sequence);
await tick();
assert.equal(state.sessions["3001"].events.at(-1).content, "First");
assert.equal(root.querySelectorAll(".sim-event-reply").length, 2);
assert.equal(root.querySelector(".sim-command-input").readOnly, true);
resume();
assert.deepEqual((await running).messages.map(row => row.content), ["First", "Second"]);
assert.equal(root.querySelectorAll(".sim-event-reply").length, 3);
assert.deepEqual(saved.sessions["3001"].events.slice(-3).map(row => row.text ?? row.content), [sequence, "First", "Second"]);
assert.deepEqual(chat.recording().map(step => step.text), [original, sequence]);
assert.deepEqual(chat.recording()[1].faces, [12]);
assert.equal(root.querySelector(".sim-command-input").readOnly, false);
streamingEngine.close();
engine.execute = regularExecute;
root.querySelector(".sim-combatant").dispatchEvent(new Event("click"));
const setHP = async value => {
    const form = root.querySelector(".sim-combatant-form");
    form.querySelectorAll("input")[1].value = value;
    form.dispatchEvent(new Event("submit"));
    await tick();
};
await setHP("13");
assert.equal(notices.at(-1), "Combatant updated.");
assert.equal(saved.characters[0].hp, 13);
assert.equal(saved.avraeRuntime.hp, 13);
assert.equal(root.querySelector(".sim-vitals").textContent, "13/24 HP");
await setHP("-1");
assert.equal(notices.at(-1), "Rejected edit");
assert.equal(saved.characters[0].hp, 13);
const metadata = root.querySelector(".sim-meta-form");
const json = '{"tiles":[true, null, "O\'Brien"]}';
metadata.querySelector("input").value = "map";
metadata.querySelector("textarea").value = json;
metadata.dispatchEvent(new Event("submit"));
await tick();
assert.equal(saved.sessions["3001"].state.metadata.map, json);
assert.equal(root.querySelector(".sim-metadata").querySelector("code").textContent, json);

const picker = root.querySelector('select[aria-label="Active character"]');
await chat.send("!char channel Beryl");
assert.equal(picker.value, "b");
picker.value = "c";
picker.dispatchEvent(new Event("change"));
assert.deepEqual(chat.context().characterBindings, {global:"aster", server:null, channel:"c"});
app.params = {characterId:"b", command:"!a test"};
chat.mount(root);
const composer = root.querySelector(".sim-command-input");
assert.equal(composer.value, "!a test");
assert.notEqual(document.activeElement, composer);
assert.deepEqual(chat.context().characterBindings, {global:"aster", server:null, channel:"b"});
state.channels.push({id:"copy", serverId:"2001", characterScope:"copy", name:"Replay"});
app.params = {channelId:"copy", characterId:"c", command:"!a test"};
chat.mount(root);
assert.equal(chat.context().characterId, "c");
assert.equal(state.users[0].characterId, "aster");
// Clearing a private prompt must cancel the paused server command in its original channel.
let canceled;
engine.interact = payload => { canceled = payload; };
state.sessions["dm:1001"] = {events:[{id:"card", type:"reply", selectionOrigin:{serverId:"2001",channelId:"3001"},
    components:[{id:"choose:pending:0", label:"1. Example", hidden:true},
        {id:"choose:pending:cancel", label:"Cancel", hidden:true}]}]};
chat.select({serverId:null, channelId:"dm:1001"});
assert(!root.querySelectorAll("button").some(button => button.textContent === "1. Example" || button.textContent === "Cancel"));
let textChoice;
const beforeChoice = state.sessions["3001"].events.at(-1).id;
engine.execute = (payload, onMessages) => {
    textChoice = payload;
    const messages = [{content: "Resumed in the server"}];
    onMessages({channelId:"3001", messages});
    return {originContext:{serverId:"2001",channelId:"3001",userId:"1001"},
        messages,
        privateChoice:{componentId:"choose:pending:0",text:"1. Example"}};
};
await chat.send("1");
assert.equal(textChoice.text, "1");
assert.equal(textChoice.selectionOrigin.channelId, "3001");
assert.equal(saved.sessions["dm:1001"].events.at(-1).privateStep.text, "1. Example");
assert.equal(saved.sessions["dm:1001"].events.at(-1).privateStep.anchor, beforeChoice);
assert.equal(saved.sessions["3001"].events.at(-1).content, "Resumed in the server");
engine.execute = regularExecute;
root.querySelectorAll("button").find(button => button.textContent === "Clear").dispatchEvent(new Event("click"));
document.body.querySelectorAll("button").find(button => button.textContent === "Clear transcript").dispatchEvent(new Event("click"));
await tick();
assert.equal(canceled.context.channelId, "dm:1001");
assert.equal(canceled.selectionOrigin.channelId, "3001");
assert.equal(canceled.selectionOrigin.userId, "1001");
assert.equal(saved.sessions["dm:1001"].events.length, 0);
// Message controls, including legacy text-backed buttons, must leave the composer unfocused.
state.sessions["3001"].events.push({id:"settings", type:"reply", components:[
    {id:"ss:menu:stats_dice:save_dice", label:"Save dice", type:"text", fieldLabel:"Dice", value:"4d6kh3"},
    {label:"Legacy settings", text:"!server_settings view lookup"},
]});
app.params = {};
chat.select({serverId:"2001", channelId:"3001"});
const input = root.querySelector(".sim-command-input");
input.focus();
root.querySelectorAll("button").find(button => button.textContent === "Legacy settings").dispatchEvent(new Event("click"));
await tick();
assert.notEqual(document.activeElement, input);
const edit = root.querySelector(".sim-setting-input");
edit.querySelector("input").value = "3d6";
edit.dispatchEvent(new Event("submit", {cancelable:true}));
await tick();
assert.deepEqual(canceled.values, ["3d6"]);
assert.equal(canceled.componentId, "ss:menu:stats_dice:save_dice");
assert.notEqual(document.activeElement, input);
// Switch input modes on a mounted composer, as when the screen rotates.
const modes = {"(max-width: 840px)": new EventTarget(), "(pointer: coarse)": new EventTarget()};
globalThis.matchMedia = query => modes[query];
const sent = [];
const keyboardChat = ensureChat({id:app.id, state:initialWorkspace(), save() {},
    getEngine: async () => ({...engine, execute({text}) { sent.push(text); return {}; }})});
keyboardChat.mount(root);
const form = root.querySelector(".sim-send-form");
const draft = form.querySelector("textarea");
const send = form.querySelector("button");
const enter = options => draft.dispatchEvent(Object.assign(new Event("keydown", {cancelable:true}), {key:"Enter"}, options));
const requests = [];
form.requestSubmit = submitter => {
    requests.push(submitter);
    form.dispatchEvent(Object.assign(new Event("submit", {cancelable:true}), {submitter}));
};
for (const [index, mode] of Object.values(modes).entries()) {
    mode.matches = true;
    mode.dispatchEvent(new Event("change"));
    assert.equal(draft.enterkeyhint, "enter");
    assert.doesNotMatch(draft["aria-keyshortcuts"], /Enter/);
    draft.value = "!echo first";
    assert.equal(enter(), true, "Leave Enter to the mobile textarea");
    assert.equal(requests.length, index, "No submit request on mobile Enter");
    form.dispatchEvent(new Event("submit", {cancelable:true}));
    assert.equal(draft.value, "!echo first", "An implicit submit must preserve the draft");
    draft.value += "\nsecond";
    form.requestSubmit(send);
    await tick();
    assert.equal(draft.value, "");
    assert.equal(sent.length, index + 1);
    assert.equal(sent[index], "!echo first\nsecond");
    mode.matches = false;
    mode.dispatchEvent(new Event("change"));
}
draft.value = "!echo desktop";
assert.equal(draft.enterkeyhint, "send");
assert.match(draft["aria-keyshortcuts"], /Shift\+Enter/);
for (const options of [{shiftKey:true}, {isComposing:true}, {keyCode:229}]) assert.equal(enter(options), true);
assert.equal(requests.length, 2);
assert.equal(enter(), false, "Desktop Enter should prevent the default newline");
await tick();
assert.deepEqual(requests, [send, send, send]);
assert.equal(sent.length, 3);
assert.equal(sent[2], "!echo desktop");
delete globalThis.matchMedia;
console.log("PASS mounted Playtest inspector, scoped controls, prompt cleanup, composer focus and Enter behavior");
