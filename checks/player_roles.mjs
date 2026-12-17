import assert from "node:assert/strict";
import {renderPlayers} from "../dist/js/players.js";
import {normalizePlayerRoles, playerRole, setPlayerRole} from "../dist/js/player-roles.js";
import {initialWorkspace, normalizeWorkspace} from "../dist/js/store.js";

const state = initialWorkspace();
const [one, two] = state.servers;
const [first, second] = state.users;
assert.equal(playerRole(first, one.id), "player");
assert.equal(setPlayerRole(first, one.id, "administrator", state.servers), false);
assert.equal(setPlayerRole(first, one.id, "dragonspeaker", state.servers), true);
assert.equal(playerRole(first, one.id), "dragonspeaker");
assert.equal(playerRole(first, two.id), "player");
assert.equal(playerRole(second, one.id), "player");
assert.equal(playerRole(first, null), "player");
const restored = normalizeWorkspace(JSON.parse(JSON.stringify(state)));
assert.equal(playerRole(restored.users[0], one.id), "dragonspeaker");
assert.equal(playerRole(restored.users[0], two.id), "player");
assert.equal(setPlayerRole(restored.users[0], one.id, "player", restored.servers), true);
assert.deepEqual(restored.users[0].serverRoles, {});
assert.deepEqual(normalizePlayerRoles({[one.id]: "admin", [two.id]: "dragonspeaker", deleted: "dragonspeaker"}, state.servers),
  {[two.id]: "dragonspeaker"});
assert.deepEqual(normalizePlayerRoles(["dragonspeaker"], state.servers), {});
// A storage failure must revert both the select and the permission used by Playtest.
const controls = [], profileForms = [], inputs = [];
globalThis.document = {createElement(tag) {
  const element = {append() {}, replaceChildren() {}, setAttribute(key, value) { this[key] = value; }};
  if (tag === "select") controls.push(element);
  if (tag === "form") profileForms.push(element);
  if (tag === "input") inputs.push(element);
  return element;
}};
renderPlayers({replaceChildren() {}}, {state, save: async () => { throw new Error("Quota exceeded"); }});
const role = controls.find(select => select["aria-label"] === "Role for " + second.name);
role.value = "dragonspeaker";
await role.onchange();
assert.equal(role.value, "player");
assert.equal(role.disabled, false);
assert.equal(playerRole(second, one.id), "player");
const event = {preventDefault() {}};
inputs[0].value = "https://example.test/avatar.png";
await profileForms[0].onsubmit(event);
assert.equal(first.avatarUrl, undefined); // Same storage failure must not persist an avatar.
const notifications = [];
renderPlayers({replaceChildren() {}}, {state, save: async () => {}, notify: text => notifications.push(text)});
inputs[2].value = "https://user:secret@example.test/avatar.png";
await profileForms[2].onsubmit(event);
assert.equal(first.avatarUrl, undefined);
assert.match(notifications.at(-1), /without credentials/);
inputs[2].value = "https://example.test/avatar.png";
await profileForms[2].onsubmit(event);
assert.equal(normalizeWorkspace(JSON.parse(JSON.stringify(state))).users[0].avatarUrl, inputs[2].value);
inputs[2].value = "";
await profileForms[2].onsubmit(event);
assert.equal(first.avatarUrl, undefined);
console.log("PASS player_roles");
