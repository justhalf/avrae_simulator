// One reusable worker per module. Only the active job counts against its timeout.
const queue = [];
let worker;
let sequence = 0;
let timer;

function stop(error) {
    clearTimeout(timer);
    worker?.terminate();
    worker = undefined;
    for (const job of queue.splice(0)) job.reject(error);
}

function start() {
    if (!queue.length) return;
    try {
        if (!worker) {
            const current = new Worker(new URL("./automation-worker.js", import.meta.url));
            worker = current;
            current.onerror = event => {
                if (worker === current) stop(new Error(event.message || "Could not start the preview worker."));
            };
            current.onmessageerror = () => {
                if (worker === current) stop(new Error("Could not read the preview response."));
            };
            current.onmessage = ({data: {id, value, error}}) => {
                if (worker !== current || id !== queue[0]?.id) return;
                clearTimeout(timer);
                const job = queue.shift();
                if (error) job.reject(new Error(error));
                else job.resolve(value);
                start();
            };
        }
        const {id, input} = queue[0];
        timer = setTimeout(() => stop(new Error("Automation preview timed out.")), 60000);
        worker.postMessage({id, input});
    } catch (error) {
        stop(error);
    }
}

/**
 * Run an Avrae automation array against a fresh target.
 * @param {object[]} nodes The automation field of an Avrae action or spell.
 * @param {number} [hp=12] Starting and maximum hit points of the target.
 * @returns {Promise<{hp: number, embed: object, result: object}>}
 */
export async function simulate(nodes, hp = 12) {
    if (!Array.isArray(nodes)) throw new TypeError("Expected an array of automation nodes.");
    if (!Number.isSafeInteger(hp) || hp < 0) throw new RangeError("HP must be a non-negative integer.");
    // Capture edits now, even if another preview is still running.
    const input = structuredClone({nodes, hp});
    return new Promise((resolve, reject) => {
        queue.push({id: ++sequence, input, resolve, reject});
        if (queue.length === 1) start();
    });
}

/** Cancel all pending previews and free the runtime. The next call starts a new worker. */
export function close() {
    stop(new Error("Automation preview closed."));
}
