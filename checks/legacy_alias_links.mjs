import assert from "node:assert/strict";

import {legacyAliasLinkId} from "../dist/js/chat.js";

const code = ("echo first\n" + "long output ".repeat(160)).trimEnd();
const personal = {id: "personal", kind: "alias", scope: "user", ownerId: "user", name: "support", code};
const server = {id: "server-alias", kind: "alias", scope: "server", serverId: "server", name: "support", code};
const otherServer = {...server, id: "another-server", serverId: "elsewhere"};
const otherUser = {...personal, id: "another-user", ownerId: "other"};
const cmd = text => ({type: "command", text, context: {userId: "user", serverId: "server"}});
const reply = (prefix = "!") => ({textAttachment: {text: `${prefix}alias support ${code}`}});
const target = (text, scripts, event = reply()) => legacyAliasLinkId(event, cmd(text), scripts);

assert.equal(target("!alias support", [personal, otherUser, otherServer]), "personal");
assert.equal(target('!alias "support"', [server]), "server-alias");
assert.equal(target("!servalias support", [personal, server, otherServer]), "server-alias");
assert.equal(target("!alias serve support", [personal, server]), "server-alias");
assert.equal(target(`!alias support ${code}`, [personal, server]), "personal");
assert.equal(target(`!serveralias support ${code}`, [personal, server]), "server-alias");
assert.equal(target("?alias support", [personal], reply("?")), "personal");
assert.equal(target("!alias support", [personal, server]), null);
assert.equal(target("!alias support", [personal, {...server, code: "different"}]), null);
assert.equal(target("!alias support", [otherUser, otherServer]), null);
assert.equal(target("!alias support", [{...personal, code: "updated"}]), null);
assert.equal(target("!alias support echo different", [personal]), null);
assert.equal(target("!multiline !alias support", [personal]), null);
assert.equal(target("!uvar output", [personal]), null);
assert.equal(target("!alias support", [personal], {textAttachment: {text: code}}), null);
assert.equal(legacyAliasLinkId(reply(), {...cmd("!alias support"), context: undefined}, [personal]), null);
console.log("Unambiguous legacy alias links and download fallbacks passed.");
