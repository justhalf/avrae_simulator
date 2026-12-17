import assert from "node:assert/strict";
import {setImmediate as tick} from "node:timers/promises";
import {ensureChat} from "../dist/js/chat.js";
import {initialWorkspace, normalizeWorkspace} from "../dist/js/store.js";
import {protectedRoom, showcaseRooms, showcaseServerId as serverId} from "../dist/js/showcase-rooms.js";

const fresh = initialWorkspace();
const builtIns = state => state.channels.filter(c => c.serverId === serverId);
const rooms = builtIns(fresh);
assert.deepEqual(rooms.map(c => c.name), showcaseRooms.map(c => c.name));
assert.equal(rooms[0].name, "start-here");
assert.equal(new Set(rooms.map(c => c.id)).size, rooms.length);
assert(protectedRoom("server", serverId));
for (const room of rooms) assert(protectedRoom("channel", room.id));

const backup = structuredClone(fresh);
backup.servers = backup.servers.filter(s => s.id !== serverId);
backup.channels = backup.channels.filter(c => c.serverId !== serverId);
backup.servers.push({id: "mine", name: "Display Showcase", builtIn: true});
backup.channels.push({serverId: "mine", id: "own", name: "start-here", builtIn: true});
backup.selection = {serverId: "mine", channelId: "own", userId: "1001"};
backup.sessions.own = {events: [{type: "reply", content: "keep me"}]};
const restored = normalizeWorkspace(backup);
assert.deepEqual(builtIns(restored), rooms);
assert.equal(restored.servers.find(s => s.id === "mine").name, "Display Showcase");
assert.notEqual(restored.servers.find(s => s.id === serverId).name, "Display Showcase");
assert(!protectedRoom("server", "mine") && !protectedRoom("channel", "own"));

const extra = {serverId, id: "copy", name: "Replay", characterScope: "copy"};
restored.channels = [extra, ...restored.channels.filter(c => c.id !== rooms[0].id), {...rooms[1]}];
restored.channels.find(c => c.id === rooms[1].id).name = "renamed";
restored.servers.push({id: serverId, name: "stale"});
const state = normalizeWorkspace(JSON.parse(JSON.stringify(restored)));
assert.deepEqual(builtIns(state), [...rooms, extra]);
assert.equal(state.servers.filter(s => s.id === serverId).length, 1);
assert.deepEqual(state.selection, backup.selection);
assert.deepEqual(state.sessions, backup.sessions);
assert.deepEqual(normalizeWorkspace(state), state);

// Mount the real chat, using only the DOM operations required by these examples.
class Element extends EventTarget {
    childNodes = [];
    dataset = {};
    style = {setProperty() {}};
    classList = {add() {}, toggle() {}};
    isConnected = true;
    naturalWidth = 240;
    naturalHeight = 240;
    constructor(tag) { super(); this.tag = tag; }
    get children() { return this.childNodes.filter(c => c instanceof Element); }
    get childElementCount() { return this.children.length; }
    get textContent() { return this.childNodes.map(c => c.textContent ?? c).join(""); }
    set textContent(value) { this.childNodes = [value]; }
    setAttribute(key, value) { this[key] = value; }
    append(...nodes) {
        for (const node of nodes) if (node instanceof Element) node.parent = this;
        this.childNodes.push(...nodes);
    }
    prepend(...nodes) { this.replaceChildren(...nodes, ...this.childNodes); }
    replaceChildren(...nodes) { this.childNodes = []; this.append(...nodes); }
    replaceWith(node) { this.parent.childNodes[this.parent.childNodes.indexOf(this)] = node; node.parent = this.parent; }
    querySelectorAll(key) {
        return this.children.flatMap(c => {
            const match = c.tag === key || c.className?.split(" ").includes(key.slice(1))
                || key === "[data-avrae-component]" && c.dataset.avraeComponent;
            return [...(match ? [c] : []), ...c.querySelectorAll(key)];
        });
    }
    querySelector(key) { return this.querySelectorAll(key)[0]; }
    click() { assert(!this.disabled); this.dispatchEvent(new Event("click")); }
    focus() {}
    showModal() {}
    close() {}
}
globalThis.document = {body: new Element("body"), createElement: tag => new Element(tag), baseURI: "https://example.test/"};
globalThis.Option = class extends Element { constructor(name, value) { super("option"); this.value = value; } };
const root = new Element("div");
const engine = {
    inspect: () => ({}), snapshot: () => ({}),
    execute: () => ({messages: [{messageId: "menu", content: "First page", components: [{id: "ss:menu:page", label: "Page 2"}]}]}),
    interact: () => ({messages: [{replaceMessageId: "menu", content: "Second page"}]}),
};
const chat = ensureChat({state, id: () => crypto.randomUUID(), save() {}, notify() {}, href: () => "#scripts", getEngine: async () => engine});
const button = (label, parent = root) => parent.querySelectorAll("button").find(b => b.textContent === label);
const deleteButton = kind => root.querySelectorAll("button").find(b => b["aria-label"] === "Delete " + kind);
chat.mount(root);
const removeServer = deleteButton("server"), removeChannel = deleteButton("channel");
assert(removeServer && removeChannel);
chat.select({serverId, channelId: extra.id});
assert(!deleteButton("server") && deleteButton("channel"));
chat.select({channelId: rooms[0].id});
// A stale control from an ordinary channel must also fail the handler-level guard.
removeServer.click();
removeChannel.click();
assert(!document.body.querySelector("dialog"));
const directory = () => root.querySelector(".sim-example-directory").querySelectorAll("button");
assert.equal(directory().length, rooms.length - 1);
for (const [i, room] of rooms.slice(1).entries()) {
    directory()[i].click();
    assert.equal(chat.context().channelId, room.id);
    assert(!deleteButton("server") && !deleteButton("channel"));
    assert(root.querySelector(".sim-examples").querySelector(".sim-event"), room.name);
    assert(button("Clear").disabled && !button("Copy").disabled);
    assert.deepEqual(chat.recording(), []);
    button("# start-here").click();
}

chat.select({channelId: rooms.find(c => c.name === "controls").id});
const preview = root.querySelector(".sim-control-preview");
button("Cross").click();
assert.match(preview.textContent, /Cross/);
assert.deepEqual(chat.session().events, []);
state.avraeRuntime = {serverSettings: {[serverId]: {command_prefix: "~"}}};
button("Show server settings").click();
await tick();
assert.deepEqual(chat.recording().map(step => step.text), ["~servsettings"]);
const tests = root.querySelector(".sim-live-tests");
assert.match(tests.textContent, /First page/);
button("Page 2").click();
await tick();
assert.match(tests.textContent, /Second page/);
assert.doesNotMatch(tests.textContent, /First page/);
assert.equal(root.querySelector(".sim-control-preview"), preview);
button("Clear").click();
button("Clear transcript", document.body).click();
await tick();
assert.equal(tests.children.length, 0);
assert.deepEqual(chat.recording(), []);
assert(button("Clear").disabled && button("Cross"));
assert.deepEqual(state.sessions.own, backup.sessions.own);
console.log("PASS Display Showcase protection, workspace repair, navigation, sample controls, live card updates and Clear");
