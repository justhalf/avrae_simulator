"use strict";

// All assets are relative to this worker, independent of the host page's URL.
async function boot() {
    const indexURL = new URL("./runtime/", self.location.href).href;
    importScripts(new URL("pyodide.js", indexURL).href);
    const py = await loadPyodide({indexURL, stdout: () => {}});
    await py.loadPackage("ssl");
    const zip = await fetch(new URL("./python-dependencies.zip", self.location.href));
    if (!zip.ok) throw new Error("Could not load python-dependencies.zip (HTTP " + zip.status + ").");
    py.unpackArchive(await zip.arrayBuffer(), "zip", {extractDir: "/avrae"});

    // Keep the Python program constant. User input crosses the boundary as JSON.
    py.runPython(`
import json
import sys
sys.path.insert(0, "/avrae")
from engine import Battle
import disnake
from cogs5e.models.automation import Automation
from cogs5e.utils.actionutils import run_automation
from utils.argparser import argparse

async def preview(raw):
    request = json.loads(raw)
    battle = Battle()
    caster = battle.actor("Mira")
    target = battle.actor("Sentinel", hp=request["hp"], player=False)
    embed = disnake.Embed(title="Preview")
    result = await run_automation(
        battle.ctx, embed, argparse(""), caster,
        Automation.from_data(request["nodes"]), [target], battle.combat
    )
    return json.dumps({"hp": target.hp, "embed": embed.to_dict(),
                       "result": result.to_dict()})
`);
    return py;
}

// preview.js sends one job at a time. Reuse the interpreter, never the battle.
let py;
self.onmessage = async ({data: {id, input}}) => {
    try {
        py ??= await boot();
        py.globals.set("request_json", JSON.stringify(input));
        const json = await py.runPythonAsync("await preview(request_json)");
        self.postMessage({id, value: JSON.parse(json)});
    } catch (error) {
        self.postMessage({id, error: String(error)});
    }
};
