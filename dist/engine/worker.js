"use strict";

const localAssetPath = new URL("./", self.location.href);
const nativeFetch = self.fetch.bind(self);

self.fetch = function (input, options) {
    const url = new URL(typeof input === "object" && input.url ? input.url : input, localAssetPath);
    if (url.origin !== localAssetPath.origin || !url.pathname.startsWith(localAssetPath.pathname)) {
        throw new Error("The Avrae runner can only load its bundled runtime.");
    }
    return nativeFetch(input, options);
};

let pyodide;
let bootPromise;
let activeRequest;

async function boot() {
    const runtime = new URL("./runtime/", localAssetPath);
    importScripts(new URL("pyodide.js", runtime).href);
    const sources = Promise.all(
        ["python-dependencies.zip", "simulator-adapter.zip"].map(async name => {
            const response = await self.fetch(new URL(name, localAssetPath));
            if (!response.ok) throw new Error(`Could not open bundled resource ${name}.`);
            return response.arrayBuffer();
        }),
    );
    pyodide = await loadPyodide({indexURL: runtime.href, stdout: () => {}});
    await pyodide.loadPackage("ssl");
    for (const archive of await sources) {
        pyodide.unpackArchive(archive, "zip", {extractDir: "/avrae"});
    }
    pyodide.runPython("import sys; sys.path.insert(0, '/avrae'); import bridge");
    pyodide.globals.set("_local_progress", value => {
        if (activeRequest !== undefined) self.postMessage({id: activeRequest, progress: true, value: JSON.parse(value)});
    });
    pyodide.runPython("bridge.install_progress(_local_progress)");
}

self.addEventListener("message", async ({data}) => {
    try {
        bootPromise ??= boot();
        await bootPromise;
        if (data.op === "init") {
            const version = pyodide.runPython('bridge.command_inventory().get("avraeVersion") or "Pinned build"');
            self.postMessage({id: data.id, value: {version}});
            return;
        }
        activeRequest = data.id;
        pyodide.globals.set("_local_operation", data.op);
        pyodide.globals.set("_local_payload", JSON.stringify(data.payload));
        const value = await pyodide.runPythonAsync("await bridge.dispatch(_local_operation, _local_payload)");
        self.postMessage({id: data.id, value: JSON.parse(value)});
    } catch (error) {
        const lines = String(error.message || error).trimEnd().split("\n");
        self.postMessage({id: data.id, error: lines.at(-1), detail: String(error)});
    } finally {
        activeRequest = undefined;
    }
});
