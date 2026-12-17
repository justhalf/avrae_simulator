# Avrae automation preview

Copy this entire folder into the static files of your browser app. It includes Avrae v4.2.96, Pyodide 0.27.7, the JavaScript API and a demo. The folder is about 20 MB. No package installation, build step, API key or Discord account is needed.

## Try the demo

From inside the copied folder, run `python3 -m http.server 8000` and open [http://localhost:8000/](http://localhost:8000/). Any static HTTP or HTTPS server works. Opening [index.html](index.html) directly from disk can block ES modules and workers.

The first example deals 4 fire damage to Sentinel, taking it from **12 HP to 8 HP**. Change the starting HP, pick another example or paste JSON and press **Run**. Switch between the embed, native result tree and full response. The demo accepts a node array, an exported action or spell, or a simulator library record.

## Call the API

If your own module sits beside the copied `automation/` directory, import [preview.js](preview.js) like this.

```js
import {simulate, close} from "./automation/preview.js";

const nodes = [{
  type: "target", target: "each",
  effects: [{type: "damage", damage: "4 [fire]"}]
}];

const {hp, embed, result} = await simulate(nodes, 12);
console.log(hp, embed.fields, result.children); // 8, embed fields, effect results

// Call once when your app is finished with the worker.
close();
```

- `simulate(nodes, hp = 12)` takes an array of Avrae automation nodes and the target’s starting and maximum HP. Use `action.automation` or `record.data.automation` to extract the array. HP must be a non-negative safe integer.
- The promise resolves to `{hp, embed, result}`. The new HP excludes temporary HP. The embed contains the original Avrae text and formatting. The result tree contains the individual effects and rolls.
- The first call loads the runtime. Subsequent calls queue on the same worker and each creates a fresh battle. Catch rejected promises for invalid inputs or runtime errors. An active request that exceeds 60 seconds stops the worker and rejects outstanding requests.
- `close()` releases the worker and rejects unfinished calls. A later call to `simulate` starts a new worker.

The [worker](automation-worker.js) runs the supplied nodes with Mira as caster and Sentinel as the single target. Running a spell’s nodes alone skips spell preparation and automatic slot costs. Actions that need a previous turn, a granting effect or additional game data need more context. See the [simulator integration guide](https://github.com/justhalf/avrae_simulator/blob/main/AUTOMATION_README.md#playtest-client) for stateful encounters.

## Files to keep

Serve [preview.js](preview.js), [automation-worker.js](automation-worker.js), [python-dependencies.zip](python-dependencies.zip) and the complete [runtime/](runtime/) together on the same origin as your page. Keep their relative paths and filenames intact. Leave the ZIP compressed. A bundler can copy the directory unchanged into its public assets.

Keep the [license notices](notices/) with the package. [index.html](index.html), [demo.js](demo.js) and [demo.css](demo.css) are only used by the demo.
