import assert from "node:assert/strict";
import {initialWorkspace} from "../dist/js/store.js";

// Mount the real startup path with failed storage. No worker or fixture should start.
const writes = [];
let action = "cancel", reloads = 0, download;
globalThis.location = {hash: "#chat", reload() { reloads++; }};
globalThis.window = new EventTarget();
globalThis.fetch = () => assert.fail("Started a fixture install during recovery");
URL.createObjectURL = blob => { download = blob; return "blob:test"; };
globalThis.setTimeout = () => {};
class Element extends EventTarget {
    children = [];
    append(...children) { this.children.push(...children); }
    querySelector(key) { return element(key); }
    showModal() { this.returnValue = action; this.dispatchEvent(new Event("close")); }
    remove() {}
    click() { this.onclick?.(); }
}
const els = new Map();
function element(key) {
    if (!els.has(key)) els.set(key, new Element());
    return els.get(key);
}
globalThis.document = Object.assign(new EventTarget(), {
    body: new Element(), createElement: () => new Element(), querySelector: element, querySelectorAll: () => [],
});
let stored;
Object.defineProperty(globalThis, "navigator", {configurable: true, value: {locks: {request: async (_, callback) => callback()}}});
globalThis.localStorage = {
    getItem() { if (stored instanceof Error) throw stored; return stored; },
    setItem(key, value) { writes.push(JSON.parse(value).workspace); },
};
async function open(caseName) {
    els.clear();
    await import("../dist/js/app.js?" + caseName);
    assert.match(element("#view").innerHTML, /Couldn’t open your workspace/);
    assert.equal(element(".app-header").hidden, true);
    assert.equal(writes.length, 0);
}
globalThis.indexedDB = {open() { throw new Error("Database blocked"); }};
await open("blocked");
assert.equal(element("p").textContent, "Database blocked");
delete globalThis.indexedDB;
stored = new Error("Read denied");
await open("read");
assert.equal(element("#export-workspace").hidden, true);
element("button").click();
assert.equal(reloads, 1);
for (stored of ['{"truncated":', '{"version":99,"characters":[]}', 'false']) {
    await open(encodeURIComponent(stored));
    element("#export-workspace").click();
    assert.equal(await download.text(), stored);
}
const file = element("#workspace-file");
file.files = [{text: async () => JSON.stringify(initialWorkspace())}];
await file.onchange();
assert.equal(writes.length, 0);
action = "restore";
await file.onchange();
assert.equal(writes.length, 1);
assert.equal(writes[0].characters[0].id, "aster");
assert.equal(reloads, 2);
console.log("PASS workspace_recovery");
