// The ping timer measures one queued request after it starts, not Discord latency.
export function formatWorkerDiagnostics(value, elapsedMs) {
    if (!Array.isArray(value?.messages) || !value.messages.some(message => message?.localWorkerPong === true)) return value;
    if (!Number.isFinite(elapsedMs) || elapsedMs < 0) return value;
    const messages = value.messages.map(message => {
        if (message?.localWorkerPong !== true) return message;
        const {localWorkerPong: _marker, ...reply} = message;
        return {...reply, content: `Pong.\nLocal worker round trip: ${elapsedMs.toFixed(1)} ms.\nDiscord latency is not applicable.`};
    });
    return {...value, messages};
}

/** Start the pinned Python Avrae bridge in an isolated browser worker. */
export async function createEngine({runtime} = {}) {
    const worker = new Worker(new URL("./worker.js", import.meta.url));
    const pending = new Map();
    let sequence = 0;
    let failure;
    let queue = Promise.resolve();

    function fail(error) {
        failure = error;
        worker.terminate();
        for (const request of pending.values()) {
            clearTimeout(request.timer);
            request.reject(error);
        }
        pending.clear();
    }

    function watchdog(timeout) {
        return setTimeout(() => fail(new Error("The local engine timed out. Reload to restart.")), timeout);
    }

    worker.addEventListener("message", ({data}) => {
        const request = pending.get(data.id);
        if (!request) return;
        clearTimeout(request.timer);
        const value = formatWorkerDiagnostics(data.value, performance.now() - request.started);
        if (data.progress) {
            request.timer = watchdog(request.timeout);
            if (value?.messages?.length) {
                request.messages.push(...value.messages);
                request.onMessages?.(value);
            }
            return;
        }
        pending.delete(data.id);
        if (data.error) {
            const error = new Error(data.error);
            error.detail = data.detail;
            request.reject(error);
        } else {
            // Replay and settings still need the complete response for this single command.
            if (request.messages.length) value.messages = request.messages.concat(value.messages);
            request.resolve(value);
        }
    });
    worker.addEventListener("error", event => fail(new Error(event.message || "The local engine stopped.")));

    function send(op, payload = {}, onMessages) {
        const next = queue.then(() => {
            if (failure) throw failure;
            return new Promise((resolve, reject) => {
                const id = ++sequence;
                const timeout = op === "init" ? 45000 : 20000;
                pending.set(id, {resolve, reject, timeout, onMessages, messages: [],
                    started: performance.now(), timer: watchdog(timeout)});
                worker.postMessage({id, op, payload});
            });
        });
        queue = next.catch(() => {});
        return next;
    }

    const metadata = await send("init");
    if (runtime) await send("loadRuntime", {runtime});
    return {
        version: metadata.version,
        execute: (payload, onMessages) => send("execute", payload, onMessages),
        inspect: payload => send("inspect", payload),
        editCombatant: payload => send("editCombatant", payload),
        snapshot: payload => send("snapshot", payload),
        restore: payload => send("restore", payload),
        loadRuntime: payload => send("loadRuntime", payload),
        purgePlaytest: payload => send("purgePlaytest", payload),
        validate: payload => send("validate", payload),
        describeActions: payload => send("describeActions", payload),
        prepareAutomationCounters: payload => send("prepareAutomationCounters", payload),
        interact: (payload, onMessages) => send("interact", payload, onMessages),
        close: () => fail(new Error("The local engine closed.")),
    };
}
