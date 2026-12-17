import assert from "node:assert/strict";
import {initialWorkspace, storage, WorkspaceConflict} from "../dist/js/store.js";

const initial = JSON.parse(JSON.stringify(initialWorkspace()));
const saved = new Map([["avrae-simulator-workspace", JSON.stringify(initial)]]);
let pending = Promise.resolve();
Object.defineProperty(globalThis, "navigator", {configurable: true, value: {
  locks: {request(name, callback) {
    assert.equal(name, "avrae-simulator-workspace");
    const result = pending.then(callback);
    pending = result.catch(() => {});
    return result;
  }},
}});
globalThis.localStorage = {
  getItem: key => saved.get(key),
  setItem: (key, next) => saved.set(key, next),
};

const a = await storage(), b = await storage(), unread = await storage();
await assert.rejects(unread.write(initial), /Open the saved workspace/);
const first = JSON.parse(await a.read()), second = JSON.parse(await b.read());
first.preferences.theme = "light";
second.users[0].name = "Stale edit";
const [winner, loser] = await Promise.allSettled([a.write(first), b.write(second)]);
assert.equal(winner.status, "fulfilled");
assert.ok(loser.reason instanceof WorkspaceConflict);
await assert.rejects(b.write(initial), WorkspaceConflict); // Includes an explicitly confirmed restore.
first.users[1].name = "Another save in the same tab";
await a.write(first);
saved.set("avrae-simulator-workspace", JSON.stringify(second)); // A tab still running v0.1.83.
const c = await storage();
assert.deepEqual(await c.read(), first);
await c.write(initial);
assert.deepEqual(await (await storage()).read(), initial);

delete globalThis.navigator;
const readonly = await storage();
await readonly.read();
await assert.rejects(readonly.write(second), /cannot safely save/);
assert.deepEqual(await (await storage()).read(), initial);
console.log("PASS workspace_concurrent_saves");
