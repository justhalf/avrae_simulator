import assert from "node:assert/strict";
import {copyRosterCharacter, activeCharacter} from "../dist/js/character-ownership.js";
import {initialWorkspace, normalizeWorkspace} from "../dist/js/store.js";

const state = initialWorkspace();
const [sender, recipient] = state.users;
const original = structuredClone(state.characters[0]);
const delta = {id: "copy-1", sourceId: original.id, senderId: sender.id, recipientId: recipient.id};
assert.equal(copyRosterCharacter(state, {...delta, senderId: recipient.id}), null);
assert.equal(copyRosterCharacter(state, {...delta, recipientId: "nonexistent"}), null);
const copied = copyRosterCharacter(state, delta);
assert.deepEqual(copied, {...original, id: delta.id, ownerId: recipient.id});
assert.equal(copyRosterCharacter(state, delta), null);
assert.equal(activeCharacter(state, recipient.id).id, "sentinel");
copied.stats.strength = 2;
assert.deepEqual(state.characters[0], original);
assert.equal(normalizeWorkspace(JSON.parse(JSON.stringify(state))).characters.at(-1).ownerId, recipient.id);
console.log("PASS character_copy");
