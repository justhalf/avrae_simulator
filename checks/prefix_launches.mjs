import assert from "node:assert/strict";
import {localCommandPrefix, prefillLocalCommand} from "../dist/js/chat.js";

const live = {serverId: "s", channelId: "live"};
const copy = {serverId: "s", channelId: "copy"};
const legacy = {serverId: "s", channelId: "legacy"};
const dm = {serverId: null, channelId: "dm:user"};
const state = {
    channels: [
        {id: "live", serverId: "s"},
        {id: "copy", serverId: "s", characterScope: "copy"},
        {id: "legacy", serverId: "s", characterScope: "legacy"},
    ],
    avraeRuntime: {
        serverSettings: {s: {command_prefix: "~"}, other: {command_prefix: "d!"}, invalid: {command_prefix: "x y"}},
        scenarioServerSettings: {'["copy","s"]': {command_prefix: "/"}},
    },
};

for (const [ctx, prefix] of [[live, "~"], [copy, "/"], [legacy, "!"], [dm, "!"],
    [{serverId: "other", channelId: "another"}, "d!"], [{serverId: "invalid"}, "!"]]) {
    assert.equal(localCommandPrefix(state, ctx), prefix);
    assert.equal(prefillLocalCommand(state, ctx, '!a "My attack!"'), prefix + 'a "My attack!"');
}
assert.equal(prefillLocalCommand(state, live, "literal ! stays"), "literal ! stays");
