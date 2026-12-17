import {cp, mkdtemp, readFile, readdir, rm, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createRequire} from "node:module";

const root = new URL("../", import.meta.url);
const paths = ["python-dependencies.zip", "simulator-adapter.zip"];
const runtime = await mkdtemp(join(tmpdir(), "avrae-wasm-"));
try {
    await cp(new URL("dist/engine/runtime/", root), runtime, {recursive: true});
    await writeFile(join(runtime, "package.json"), '{"type":"commonjs"}');
    const {loadPyodide} = createRequire(import.meta.url)(join(runtime, "pyodide.js"));
    const py = await loadPyodide({indexURL: runtime});
    await py.loadPackage("ssl");
    for (const archive of paths) {
        py.unpackArchive(new Uint8Array(await readFile(new URL("dist/engine/" + archive, root))), "zip", {extractDir: "/avrae"});
    }
    // A few checks load frontend fixtures outside the worker archive.
    py.FS.mkdirTree("/dist/fixtures");
    for (const name of await readdir(new URL("dist/fixtures/", root))) {
        py.FS.writeFile("/dist/fixtures/" + name, new Uint8Array(await readFile(new URL("dist/fixtures/" + name, root))));
    }
    // Standalone checks may also import their neighboring fixture helpers.
    py.FS.mkdirTree("/checks");
    const available = [];
    for (const name of await readdir(new URL("./", import.meta.url))) {
        if (name.endsWith(".py")) {
            const code = await readFile(new URL(name, import.meta.url), "utf8");
            py.FS.writeFile("/checks/" + name, code);
            if (/^async def main\(\):/m.test(code)) available.push(name.slice(0, -3));
        }
    }
    py.runPython("import sys; sys.path[:0] = ['/avrae', '/checks']");
    const requested = process.argv.slice(2);
    for (const name of requested.length ? requested : available.sort()) {
        if (!/^[a-z][a-z0-9_]*$/.test(name)) throw new Error("Expected a simple check name.");
        py.globals.set("_check_name", name);
        await py.runPythonAsync(`
import asyncio, importlib
before = asyncio.all_tasks()
await importlib.import_module(_check_name).main()
await asyncio.sleep(0)
pending = asyncio.all_tasks() - before
assert not pending, (_check_name, "unfinished tasks", pending)
`);
        console.log("PASS", name);
    }
} finally {
    await rm(runtime, {recursive: true, force: true});
}
