import assert from "node:assert/strict";
import {mock} from "node:test";
import {setImmediate as tick} from "node:timers/promises";
import {renderTome} from "../dist/js/automations.js";
import {initialWorkspace} from "../dist/js/store.js";

// Keep parent links so a replaced frame really does become disconnected.
class Element extends EventTarget {
    children = [];
    dataset = {};
    style = {};
    constructor(tag) { super(); this.tag = tag; }
    get isConnected() { return this === root || !!this.parent?.isConnected; }
    setAttribute(name, value) {
        if (name.startsWith("data-")) {
            const key = name.slice(5).replace(/-(.)/g, (_, letter) => letter.toUpperCase());
            this.dataset[key] = String(value);
        } else this[name] = value;
    }
    append(...nodes) {
        for (const child of nodes) if (child instanceof Element) {
            child.parent = this;
            this.children.push(child);
        }
    }
    replaceChildren(...nodes) {
        for (const child of this.children) child.parent = null;
        this.children = [];
        this.append(...nodes);
    }
    replaceWith(node) {
        this.parent.children[this.parent.children.indexOf(this)] = node;
        node.parent = this.parent;
        this.parent = null;
    }
    querySelectorAll(selector) {
        const parts = selector.split(", ").map(part => part.split(" ").at(-1));
        return this.children.flatMap(child => {
            const matches = parts.some(part => part === child.tag ||
                (part.startsWith(".") && child.className?.split(" ").includes(part.slice(1))) ||
                (part === "button[data-async]" && child.tag === "button" && child.dataset.async !== undefined));
            return [...(matches ? [child] : []), ...child.querySelectorAll(selector)];
        });
    }
    querySelector(selector) {
        return selector.split(" ").reduce((node, part) => node?.querySelectorAll(part)[0], this);
    }
}

const root = new Element("main");
let prompts = 0;
let discard = false;
globalThis.document = {createElement: tag => new Element(tag)};
globalThis.window = {confirm() { prompts++; return discard; }};
const state = initialWorkspace();
for (const name of ["Alarm", "Light"]) {
    state.spells.push({id: name, data: {...state.spells[0].data, name, automation: [{type: "text", text: name}]}});
}
renderTome(root, {state});
const normalize = mock.method(globalThis.PrestiAutomation, "normalizeTargets");
const frame = root.querySelector("iframe");
const buttons = root.querySelectorAll(".auto-title-cell");
const select = name => buttons.find(button => button.textContent === name).dispatchEvent(new Event("click"));
const mounts = [];
let ready;
frame.contentWindow = {simulatorWorkflowReady: new Promise(resolve => { ready = resolve; })};

// Switch both before the iframe loads and while its spell index is pending.
select("Light");
frame.dispatchEvent(new Event("load"));
select("Mending Spark");
assert.ok(frame.isConnected, "Changing spells should keep the loading frame connected");
ready(options => { mounts.push(options); });
await tick();
assert.equal(mounts.length, 1);
assert.deepEqual(mounts[0].input.model, state.spells[0].data.automation);
assert.equal(root.querySelector(".auto-test").disabled, false);

for (const name of ["Alarm", "Light"]) {
    select(name);
    await tick();
    assert.equal(root.querySelector("iframe"), frame);
    assert.equal(root.querySelector(".auto-editor-head h2").textContent, name);
    assert.deepEqual(mounts.at(-1).input.model, [{type: "text", text: name}]);
    assert.deepEqual(buttons.filter(b => b["aria-pressed"] === "true").map(b => b.textContent), [name]);
}
assert.equal(mounts.length, 3);
assert.equal(root.querySelector(".auto-test").disabled, true);

const edit = {valid: true, model: [{type: "text", text: "Edited"}]};
mounts[2].onResize(520);
mounts[0].onResize(700);
assert.equal(frame.style.height, "520px", "Ignore a late resize from an old spell");
mounts[0].onChange(edit);
assert.equal(root.querySelector(".auto-save").disabled, true, "Ignore a late edit from an old spell");
mounts[2].onChange(edit);
assert.equal(root.querySelector(".auto-save").disabled, false);
select("Alarm");
await tick();
assert.equal(prompts, 1);
assert.equal(mounts.length, 3, "Cancel keeps the current editor and its edits");
assert.equal(root.querySelector(".auto-editor-head h2").textContent, "Light");
assert.equal(root.querySelector(".auto-save").disabled, false);
discard = true;
select("Alarm");
await tick();
assert.equal(prompts, 2);
assert.equal(mounts.length, 4);
assert.deepEqual(mounts[3].input.model, state.spells[1].data.automation);
assert.equal(mounts[3].input.draft, null);
assert.equal(root.querySelector(".auto-save").disabled, true);
select("Light");
await tick();
assert.deepEqual(mounts.at(-1).input.model, [{type: "text", text: "Light"}], "Discard leaves the saved spell intact");

// A selection from the source view should immediately reopen the same workflow frame.
root.querySelectorAll(".auto-segment").find(b => b.textContent === "Source").dispatchEvent(new Event("click"));
assert.equal(JSON.parse(root.querySelector(".auto-source").value).name, "Light");
select("Alarm");
await tick();
assert.equal(root.querySelector("iframe"), frame);
assert.equal(root.querySelector(".auto-workflow").hidden, false);
assert.deepEqual(mounts.at(-1).input.model, state.spells[1].data.automation);
assert.equal(normalize.mock.callCount(), 0, "Selecting and editing should not reprocess the catalog");
