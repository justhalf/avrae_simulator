import assert from "node:assert/strict";
import {formatWorkerDiagnostics} from "../dist/engine/client.js";

const ordinary = {messages: [{content: "Pong."}, {content: "Other reply", destination: "dm"}]};
assert.equal(formatWorkerDiagnostics(ordinary, 12), ordinary);
assert.equal(formatWorkerDiagnostics(undefined, 1), undefined);
const expectedPong = {content: "Pong.\nLocal worker round trip: 12.4 ms.\nDiscord latency is not applicable."};
const marked = {content: "Pong.", localWorkerPong: true};
const state = {active: true};
const reply = {messages: [ordinary.messages[0], marked, ordinary.messages[1], marked], state};
assert.deepEqual(formatWorkerDiagnostics(reply, 12.4), {messages: [ordinary.messages[0], expectedPong,
    ordinary.messages[1], expectedPong], state});
assert.equal(formatWorkerDiagnostics(reply, Number.NaN), reply);
assert.equal(marked.localWorkerPong, true);
assert.match(formatWorkerDiagnostics(reply, 0).messages[1].content, /0\.0 ms/);
