import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {cp, mkdtemp, readFile, readdir, rm, writeFile} from "node:fs/promises";
import {createRequire} from "node:module";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {test} from "node:test";
import {fileURLToPath, pathToFileURL} from "node:url";
import {runInNewContext} from "node:vm";

const standalone = new URL("../automation/", import.meta.url);
const engine = new URL("../dist/engine/", import.meta.url);

test("standalone automation uses the simulator's pinned runtime", async () => {
  const runtime = await readdir(new URL("runtime/", engine));
  assert.deepEqual((await readdir(new URL("runtime/", standalone))).sort(), runtime.sort());
  for (const file of ["python-dependencies.zip", ...runtime.map(name => "runtime/" + name)]) {
    const expected = await readFile(new URL(file, engine));
    assert.ok(expected.equals(await readFile(new URL(file, standalone))), file);
  }
});

// Run the published classic worker. Only the message transport and local file loading
// are simulated. The browser client, Python bridge, WebAssembly and Avrae are real.
class LocalWorker {
  constructor(location) {
    const scope = {
      location, URL,
      postMessage: data => this.onmessage({data: structuredClone(data)}),
      fetch: async url => new Response(await readFile(new URL(url, location))),
      importScripts(url) {
        const {loadPyodide} = createRequire(location)(fileURLToPath(new URL(url, location)));
        scope.loadPyodide = options => loadPyodide({...options, indexURL: fileURLToPath(options.indexURL)});
      },
    };
    scope.self = scope;
    runInNewContext(readFileSync(location, "utf8"), scope);
    this.scope = scope;
  }
  postMessage(message) {
    const data = structuredClone(message);
    queueMicrotask(() => this.scope?.onmessage({data}));
  }
  terminate() {
    this.scope = null;
  }
}

test("a copied folder runs independent previews and recovers from failure and close", async t => {
  const dir = await mkdtemp(join(tmpdir(), "avrae preview "));
  t.after(() => rm(dir, {recursive: true, force: true}));
  await cp(standalone, dir, {recursive: true});
  // Pyodide's Node loader expects CommonJS. Keep the public API as an ES module.
  await writeFile(join(dir, "package.json"), '{"type":"module"}');
  await writeFile(join(dir, "runtime", "package.json"), '{"type":"commonjs"}');
  globalThis.Worker = LocalWorker;
  t.after(() => { delete globalThis.Worker; });
  const {simulate, close} = await import(pathToFileURL(join(dir, "preview.js")));
  t.after(() => close());

  const nodes = [{type: "target", target: "each", effects: [{type: "damage", damage: "4 [fire]"}]}];
  await assert.rejects(simulate({automation: nodes}), TypeError);
  await assert.rejects(simulate(nodes, -1), RangeError);

  const active = simulate(nodes);
  const queued = simulate(nodes);
  close();
  await Promise.all([assert.rejects(active, /closed/i), assert.rejects(queued, /closed/i)]);

  const draft = structuredClone(nodes);
  const previews = Promise.all([
    simulate(nodes), assert.rejects(simulate([{type: "invalid"}])), simulate(draft, 20),
  ]);
  draft[0].effects[0].damage = "9 [fire]"; // A later edit must not change the queued run.
  const [first, , second] = await previews;
  assert.equal(first.hp, 8);
  assert.match(first.embed.fields[0].name, /Sentinel/);
  assert.equal(first.result.type, "root");
  assert.equal(first.result.children[0].results[0].results[0].damage, 4);
  assert.equal(second.hp, 16);
  assert.equal((await simulate(nodes)).hp, 8);
});
