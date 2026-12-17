# Run Avrae automations in a browser app

Send your editor’s automation data to a Web Worker and render the result in your own UI. Both examples run Avrae’s Python code locally through Pyodide, without Discord, a backend application or the simulator’s workflow editor.

| What your tool needs | Use | Copy this directory |
| --- | --- | --- |
| Preview an automation array, inspect each effect and start fresh on every run | [Direct preview](#direct-preview) | [`automation/`](automation/) |
| Test commands, spend slots, choose targets, keep effects and use granted actions across turns | [Playtest client](#playtest-client) | [`dist/engine/`](dist/engine/) |

Both routes use Avrae v4.2.96 and Pyodide 0.27.7. Keep the files for your chosen route at the same revision. Serve them from the same origin as your page over HTTP or HTTPS, preserving the relative URLs.

## Direct preview

Copy [`automation/`](automation/) into your static site. The folder includes its own runtime, [JavaScript module](automation/preview.js), [worker](automation/automation-worker.js) and [HTML demo](automation/index.html). To try it from the repository root, run the following command and open [localhost](http://localhost:8000/).

```sh
python3 -m http.server 8000 --directory automation
```

The demo starts with 4 fire damage against a target with 12 HP. Edit the JSON or choose a sample and press **Run** to see the embed, result tree and full response. To use the API from your own ES module beside the folder, import `simulate` directly.

```js
import {simulate, close} from "./automation/preview.js";

const nodes = [{
  type: "target", target: "each",
  effects: [{type: "damage", damage: "4 [fire]"}]
}];
const {hp, embed, result} = await simulate(nodes, 12);
console.log(hp, embed, result); // 8 HP, the Avrae embed and the native result tree
close(); // For a single preview. An editor can keep the worker alive.
```

For a full action or spell definition, pass `action.automation`. For a simulator library record, pass `record.data.automation`. Keep the worker alive across previews and call `close()` when disposing of your editor. The [API reference](automation/README.md) covers inputs, results, errors and deployment.

### Adapt the preview

- **Actors and targets.** `Battle` comes from `engine.py` inside `python-dependencies.zip`. Adjust `battle.actor` with `ac`, `stats`, `spell_dc`, `spell_attack_bonus`, `spell_mod` or `counters`. Use a player actor for counters. Pass multiple actor objects in the ordered target list and return the fields your UI needs from each one.
- **Execution.** The worker awaits `run_automation` in Pyodide’s running event loop. The archive’s synchronous `Battle.run()` helper calls `asyncio.run()`, which would try to start another event loop. To test flags, supply them to `argparse`.
- **Limits.** This example executes only the supplied nodes with one caster and one target. It skips attack metadata, command selection, catalog installation and persistence. Running a spell’s nodes alone does not check preparation or automatically spend a spell slot. Nodes that depend on a granting effect, spell context or external game data need that context. For a full cast or follow-up action, use the client below.

## Playtest client

Use this route to keep an encounter alive. Copy [`dist/engine/`](dist/engine/) as `engine/` and save `demo.js` beside it. The client starts the bundled worker and serializes requests. The server and channel IDs identify the local conversation. The user owns the sheet, and `automationIds` links the sheet to the action by record ID.

Create an `index.html` beside `demo.js`, run `python3 -m http.server 8000` in that directory, then open [localhost](http://localhost:8000/) and check the browser console.

```html
<!doctype html>
<title>Avrae automation test</title>
<p>Open the console to see the result.</p>
<script type="module" src="./demo.js"></script>
```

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

Start in your host JavaScript for rendering and input mapping. The direct preview builds its battle in [`automation/automation-worker.js`](automation/automation-worker.js). When upgrading dependencies, copy the matching `dist/engine/runtime/`, `dist/engine/python-dependencies.zip` and `engine/notices/` into `automation/`. Run `node --test checks/direct_automation.mjs` to check asset parity and run the copied API in isolation.

For the Playtest client, start with [the dispatch design](DESIGN.md#text-command-dispatch). If you need a new operation on the existing worker, add a client method in [`client.js`](dist/engine/client.js) using `send` and a matching branch in [`bridge.dispatch`](engine/bridge.py). [`worker.js`](dist/engine/worker.js) already forwards operations and JSON. For new Python modules, update `MODULES` in [`engine/build.py`](engine/build.py).

Run `python3 engine/build.py` from the repository root after adapter changes, then `npm test`. For focused examples, see [selection and cancellation](checks/selection.py), [action resource updates](checks/sheet_attack_writeback.py), [spell slots](checks/sheet_cast_slot_writeback.py) and [effect buttons](checks/sheet_effect_button_writeback.py).

Before distributing a build, review the [Avrae license](engine/notices/avrae-GPL-3.0.txt), [third-party notices](engine/notices/) and [SRD attribution](dist/fixtures/srd51-attribution.txt) for the files you include.
