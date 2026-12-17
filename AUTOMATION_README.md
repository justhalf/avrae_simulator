# Run Avrae automations in a browser app

Send your editor’s automation data to a Web Worker and render the result in your own UI. Both examples run Avrae’s Python code locally through Pyodide, without Discord, a backend application or the simulator’s workflow editor.

| What your tool needs | Use | Copy from [`dist/engine/`](dist/engine/) |
| --- | --- | --- |
| Preview a node array, inspect the result of each effect and start fresh on every run | [Direct preview](#direct-preview) | `runtime/` and `python-dependencies.zip` |
| Test commands, spend slots, choose targets, keep effects and use granted actions across turns | [Playtest client](#playtest-client) | The entire directory, including `client.js`, `worker.js` and `simulator-adapter.zip` |

The `simulate()` API below is example code for your app. The repository ships [`createEngine()`](dist/engine/client.js) for the Playtest route. These examples use the engine from simulator v0.1.117, unchanged in v0.1.118, with Avrae v4.2.96 and Pyodide 0.27.7. Pin the files to the same revision when integrating.

## Try either example

1. Start with an empty directory for your test page. Inside it, create `engine/` and copy the files for your chosen route into it, preserving the `runtime/` subdirectory.
2. Save the JavaScript files from that section beside `engine/`. Use one example per directory. Save the following as `index.html`.
3. Run `python3 -m http.server 8000` in the test directory, open [localhost](http://localhost:8000/) and check the browser console. Both examples take Sentinel from **12 HP to 8 HP**.

```html
<!doctype html>
<title>Avrae automation test</title>
<p>Open the console to see the result.</p>
<script type="module" src="./demo.js"></script>
```

Serve the page and assets from the same origin over HTTP or HTTPS. If your app uses a bundler, keep the engine files as static assets with their original names. The worker loads JavaScript, WebAssembly, the standard library, SSL packages and ZIP files by relative URL.

## Direct preview

Pass the **automation array** from an action or spell as `nodes` in `simulate(nodes, hp)`. The target starts with `hp` hit points, defaulting to 12. For an exported action, pass `action.automation`. For a simulator library record, pass `record.data.automation`. The result contains the target’s remaining HP, an embed and the native result tree. For example, a damage node records the damage roll under `damage_roll`.

### demo.js

```js
import {simulate, close} from "./preview.js";

try {
  const value = await simulate([{
    type: "target", target: "each",
    effects: [{type: "damage", damage: "4 [fire]"}]
  }]);
  console.log(value.hp, value.embed, value.result);
  if (value.hp !== 8) throw new Error("Unexpected result");
} finally {
  close();
}
```

### preview.js

This module starts one worker. It associates each response with the right promise and closes the worker on a timeout. In an editor, call `simulate` repeatedly and call `close()` when disposing of the editor.

```js
const worker = new Worker(new URL("./automation-worker.js", import.meta.url));
const pending = new Map();
let sequence = 0;
let failure;

export function close(error = new Error("Preview closed")) {
  failure = error;
  worker.terminate();
  for (const call of pending.values()) {
    clearTimeout(call.timer);
    call.reject(error);
  }
  pending.clear();
}

worker.onerror = event => close(new Error(event.message));
worker.onmessage = ({data: {id, value, error}}) => {
  const call = pending.get(id);
  if (!call) return;
  pending.delete(id);
  clearTimeout(call.timer);
  if (error) call.reject(new Error(error));
  else call.resolve(value);
};

export function simulate(nodes, hp = 12) {
  return new Promise((resolve, reject) => {
    if (failure) return reject(failure);
    const id = ++sequence;
    worker.postMessage({id, input: {nodes, hp}});
    const timer = setTimeout(() => close(new Error("Preview timed out")), 60000);
    pending.set(id, {resolve, reject, timer});
  });
}
```

### automation-worker.js

The worker loads the Python archive once and queues requests. Each call builds a fresh in-memory battle. The input crosses into Python as JSON. The Python source stays fixed.

```js
importScripts("./engine/runtime/pyodide.js");

async function boot() {
  const indexURL = new URL("./engine/runtime/", self.location.href).href;
  const py = await loadPyodide({indexURL});
  await py.loadPackage("ssl");
  const zip = await fetch("./engine/python-dependencies.zip");
  if (!zip.ok) throw new Error("Missing Python dependencies");
  py.unpackArchive(await zip.arrayBuffer(), "zip", {extractDir: "/avrae"});
  py.runPython(`
import sys, json
sys.path.insert(0, "/avrae")
from engine import Battle
import disnake
from cogs5e.models.automation import Automation
from cogs5e.utils.actionutils import run_automation
from utils.argparser import argparse

async def preview(raw):
    req = json.loads(raw)
    battle = Battle()
    caster = battle.actor("Mira")
    target = battle.actor("Sentinel", hp=req["hp"], player=False)
    embed = disnake.Embed(title="Preview")
    result = await run_automation(
        battle.ctx, embed, argparse(""), caster,
        Automation.from_data(req["nodes"]), [target], battle.combat
    )
    return json.dumps({"hp": target.hp, "embed": embed.to_dict(),
                       "result": result.to_dict()})
`);
  return py;
}

let ready;
let queue = Promise.resolve();
self.onmessage = ({data: {id, input}}) => {
  queue = queue.then(async () => {
    try {
      const py = await (ready ??= boot());
      py.globals.set("request_json", JSON.stringify(input));
      const json = await py.runPythonAsync("await preview(request_json)");
      self.postMessage({id, value: JSON.parse(json)});
    } catch (error) {
      self.postMessage({id, error: String(error)});
    }
  });
};
```

### Adapt the preview

- **Actors and targets.** `Battle` comes from `engine.py` inside `python-dependencies.zip`. Adjust `battle.actor` with `ac`, `stats`, `spell_dc`, `spell_attack_bonus`, `spell_mod` or `counters`. Use a player actor for counters. Pass multiple actor objects in the ordered target list and return the fields your UI needs from each one.
- **Execution.** The worker awaits `run_automation` in Pyodide’s running event loop. The archive’s synchronous `Battle.run()` helper calls `asyncio.run()`, which would try to start another event loop. To test flags, supply them to `argparse`.
- **Limits.** This example executes only the supplied nodes with one caster and one target. It skips attack metadata, command selection, catalog installation and persistence. Running a spell’s nodes alone does not check preparation or automatically spend a spell slot. Nodes that depend on a granting effect, spell context or external game data need that context. For a full cast or follow-up action, use the client below.

## Playtest client

Use this route to keep an encounter alive. Copy [`dist/engine/`](dist/engine/) as `engine/` and save `demo.js` beside it. The client starts the bundled worker and serializes requests. The server and channel IDs identify the local conversation. The user owns the sheet, and `automationIds` links the sheet to the action by record ID.

### demo.js for Playtest

```js
import {createEngine} from "./engine/client.js";

const engine = await createEngine();
const context = {serverId: "s", channelId: "battle", userId: "p", characterId: "hero"};
const action = {
  name: "Spark",
  automation: [{
    type: "target", target: "each",
    effects: [{type: "damage", damage: "1d6 [fire]"}]
  }]
};

try {
  const {data} = await engine.validate({
    kind: "automation", format: "json", text: JSON.stringify(action)
  });
  const workspace = {
    automations: [{id: "spark", data}],
    characters: [{
      id: "hero", ownerId: "p", name: "Mira", hp: 20, maxHp: 20,
      automationIds: ["spark"]
    }]
  };

  async function run(text, faces) {
    const reply = await engine.execute({context, workspace, text, faces});
    if (reply.selection) throw new Error("This example needs unambiguous names.");
    if (!reply.ok || reply.diceMismatch)
      throw new Error(reply.diceMismatch || JSON.stringify(reply.messages));
    return reply;
  }

  await run("!i begin");
  await run("!i join -p 15");
  await run("!i add 0 Sentinel -p 10 -hp 12 -max 12");
  await run("!i next");
  const reply = await run('!a "Spark" -t Sentinel', [4]);
  const target = reply.state.combatants.find(c => c.name === "Sentinel");
  console.log(reply.rolls, target.hp, reply.messages);
  if (target.hp !== 8 || reply.rolls[0] !== 4) throw new Error("Unexpected result");
} finally {
  engine.close();
}
```

The command evaluates `1d6` with a scripted face of 4. The console should show `[4]`, `8` and the Avrae messages. The HP change is visible because Sentinel is a combatant. Outside initiative, a target supplied only by name can appear in an embed without any HP to update.

### Add a spell

To try a cast in the same encounter, insert this block immediately **before** `await run("!i begin")`. It adds a Dashboard spell, links it to Mira and gives her one first-level slot.

```js
  const spell = {
    name: "Ward", level: 1, school: "A", casttime: "1 action",
    range: "30 feet", components: {verbal: true}, duration: "Instantaneous",
    description: "Grant 3 temporary hit points.",
    automation: [{
      type: "target", target: "each",
      effects: [{type: "temphp", amount: "3"}]
    }]
  };
  const checked = await engine.validate({
    kind: "spell", format: "json", text: JSON.stringify(spell)
  });
  workspace.spells = [{id: "ward", data: checked.data}];
  workspace.characters[0].spellIds = ["ward"];
  workspace.characters[0].spellSlots = {"1": {current: 1, max: 1}};
```

Then add this block **after the Spark check**, inside the same `try`. Sentinel gains 3 temporary HP and Mira has 0 first-level slots left. A further cast can return a “Cannot cast” embed even when the command itself completed with `ok: true`.

```js
  const cast = await run('!cast "Ward" -t Sentinel');
  const sentinel = cast.state.combatants.find(c => c.name === "Sentinel");
  const hero = cast.characterHealthUpdates?.find(u => u.id === "hero");
  console.log(sentinel.tempHp, hero?.spellSlots?.["1"]?.current);
  if (sentinel.tempHp !== 3 || hero?.spellSlots?.["1"]?.current !== 0)
    throw new Error("Unexpected spell result");
```

### Handle results in your app

| Concern | What the host should do |
| --- | --- |
| Validation | Call `engine.validate({kind, format, text})` with `"automation"` or `"spell"` and `"json"` or `"yaml"`. A single object returns one object in `data`. Arrays and `attacks` or `spells` collections can return multiple entries. Give each its own ID and link it to a sheet. Validation parses the definition without running it. |
| Commands and failures | Send `{context, workspace, text}` on each `execute`. Catch rejected promises for validation, worker and bridge errors. For resolved requests inspect `ok`, `messages`, `selection` and `diceMismatch`. Use `state.combatants` for HP, effects and actions. Use the direct preview for the per-node result tree. |
| Dice | Omit `faces` for normal rolls. An explicit `[]` asserts that no dice are needed. For replay, use the returned `rolls` in order. Stop on `diceMismatch` and restart from a known state. |
| Choices | For a pending `selection`, display the prompt and skip hidden components. Resume a public choice on the same worker with `engine.interact({context, workspace, componentId: component.id})`. Numbered prompts accept a number or `c` via `execute`. Check the reply for another prompt. |
| Effect buttons | Call `interact` with the component ID and forward `effectButtonId` and `effectCardType` when present. Apply `effectControlRefresh` even on failure so expired controls disappear. See [Playtest](dist/js/chat.js) for card updates and private choices. |
| Saving | Keep the worker alive for a session. To resume later, save the workspace and the latest `reply.runtime` together. Start with `await createEngine({runtime: savedRuntime})` and call `engine.inspect({context, workspace})`. Pending choices do not survive reload. Different channels can share sheet resources. Use separate workers for independent tests. |
| Sheet updates | Calls do not mutate the host’s JavaScript objects. For persistent sheet edits, apply `characterHealthUpdates` by sheet ID and owner, checking `encounterOwnerId` for other players. Merge only the reported fields and slot levels. Keep encounter effects separate. See `publishMessages` in [`chat.js`](dist/js/chat.js). |
| Catalogs and counters | The simulator UI installs [catalog records](engine/content/README.md). Supply the records and links your app needs. Leave `tomeName` unset for a shared spell. For an action with setup instructions, `engine.prepareAutomationCounters({character, setups})` returns `counters` and `created`. Assign the returned counters to the sheet before running the action. |

## Where to change the integration

Start in your host JavaScript for rendering and input mapping. If you need a new operation on the existing worker, add a client method in [`client.js`](dist/engine/client.js) using `send` and a matching branch in [`bridge.dispatch`](engine/bridge.py). [`worker.js`](dist/engine/worker.js) already forwards operations and JSON. For new Python modules, update `MODULES` in [`engine/build.py`](engine/build.py).

Run `python3 engine/build.py` from the repository root after adapter changes, then `npm test`. For focused examples, see [selection and cancellation](checks/selection.py), [action resource updates](checks/sheet_attack_writeback.py), [spell slots](checks/sheet_cast_slot_writeback.py) and [effect buttons](checks/sheet_effect_button_writeback.py). The [dispatch design](DESIGN.md#text-command-dispatch) explains where commands enter the native runners.

Before distributing a build, review the [Avrae license](engine/notices/avrae-GPL-3.0.txt), [third-party notices](engine/notices/) and [SRD attribution](dist/fixtures/srd51-attribution.txt) for the files you include.
