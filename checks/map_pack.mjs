import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFile} from "node:fs/promises";
import {installMapLib} from "../dist/js/map-pack.js";
import {initialWorkspace, normalizeWorkspace} from "../dist/js/store.js";

const fixture = new URL("../dist/fixtures/map-pack.json", import.meta.url);
const pack = JSON.parse(await readFile(fixture, "utf8"));
const find = (workspace, name) => workspace.scripts.find(script => script.name === name);
const sha = code => createHash("sha256").update(code).digest("hex");
let requests = 0;
globalThis.fetch = async url => {
  requests++;
  assert.equal(url.pathname, fixture.pathname);
  assert.equal(url.searchParams.get("v"), pack.version);
  return Response.json(pack);
};

const fresh = initialWorkspace();
assert.ok(await installMapLib(fresh));
assert.equal(fresh.installedPacks.maplib, pack.version);
for (const script of pack.scripts) {
  assert.equal(sha(script.code), script.sourceSHA256);
  assert.deepEqual(find(fresh, script.name), script);
}
assert.ok(find(fresh, "sparkroll"));
const reloaded = normalizeWorkspace(JSON.parse(JSON.stringify(fresh)));
assert.equal(await installMapLib(reloaded), false);
reloaded.installedPacks.maplib = "8.4.100";
assert.equal(await installMapLib(reloaded), false);
assert.equal(requests, 1);

// Recreate an older workspace with edits from Scripts, chat, and a deleted alias.
const old = initialWorkspace();
old.installedPacks.maplib = "8.4.34";
for (const script of pack.scripts) {
  if (script.introducedIn || script.name === "go") continue;
  const code = "older " + script.name;
  old.scripts.push({...script, code, sourceSHA256: sha(code), collection: "MapLib 8.4.34"});
}
find(old, "map").modified = true;
find(old, "move").code = "echo local edit";
find(old, "local-spell-overlay-presets").code = '{"custom":"circle,10,r,{aim}"}';
find(old, "distance").name = "distance2";
old.scripts.push({kind: "alias", id: "mine", name: "ViEw", code: "echo my view", scope: "user"});
const saved = structuredClone(old);
old.scenarios.push({id: "replay", start: {scripts: saved.scripts}});
assert.ok(await installMapLib(old));
assert.equal(old.installedPacks.maplib, pack.version);
for (const name of ["maplib", "maplib-board", "maplib-operations", "se", "tokenimport"]) {
  assert.deepEqual(find(old, name), find(pack, name));
}
for (const name of ["map", "move", "local-spell-overlay-presets", "distance2", "ViEw", "sparkroll"]) {
  assert.deepEqual(find(old, name), find(saved, name));
}
for (const name of ["go", "distance", "view"]) assert.equal(find(old, name), undefined);
assert.equal(find(old.scenarios.at(-1).start, "maplib").code, "older maplib");
assert.equal(await installMapLib(old), false);

// A custom gvar at the published UUID takes priority even on first install.
const custom = initialWorkspace();
const address = find(pack, "maplib").address.toUpperCase();
custom.scripts.push({id: "local", name: "mine", kind: "gvar", address, code: "# local"});
assert.ok(await installMapLib(custom));
assert.equal(find(custom, "maplib"), undefined);
assert.equal(find(custom, "mine").code, "# local");

globalThis.fetch = async () => Response.json({...pack, version: "8.4.34"});
const before = structuredClone(saved);
await assert.rejects(installMapLib(saved), /Invalid MapLib bundle/);
assert.deepEqual(saved, before);
console.log("PASS map_pack");
