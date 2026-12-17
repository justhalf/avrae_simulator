# Avrae Simulator

A static browser workbench for local Avrae characters, scripts, actions, spells, and encounter testing. The command engine uses Avrae v4.2.96 (`46f54842ac0a8eae2b5751491c3484ff11b5a6e0`) with Pyodide 0.27.7 in a dedicated worker. The app serves the runtime from its own origin and keeps workspace data in the browser. Playtest displays browser-loadable images from any host, including maps, character portraits, embed images, thumbnails, and icons. The browser loads each image directly from its source. Playtest reserves space for images and thumbnails as soon as their dimensions are available and reuses recent sizes in the same tab. Click or tap a full-size embed image to open the viewer. Pinch or use the mouse wheel to zoom, and drag to pan.

**For developers** · [Host the simulator](#run-locally) · [Copy the automation API and demo](automation/) · [Browser integration guide](AUTOMATION_README.md) · [Understand the design](DESIGN.md)

## Display Showcase

Open **Playtest**, choose **Display Showcase** from the Server menu and start at **#start-here**. Each built-in channel has a direct link, such as `#chat?showcase=embeds`. The server and its built-in channels are permanent. You can add, rename and delete your own channels there.

Use **#messages**, **#formatting**, **#embeds** and **#images-and-maps** to compare replies, all supported emoji shortcuts, embed layouts, thumbnails and the image viewer. **#code-blocks** shows plain and highlighted examples. Paste your own code into **#syntax-lab** to preview any of the 192 bundled languages without running it. **#layout-tests** includes deliberately broken images and long lines.

Try temporary card edits in **#controls**. Open a live menu, follow a private lookup in **#files-and-dms** or start a two-NPC encounter in **#initiative**. Built-in examples appear above live messages and stay out of saved scenarios and command history. **Clear** removes your test messages and preserves the examples and encounter. Live commands have the usual Playtest effects on the current workspace.

The compass beside the sample footer in **#embeds** comes from the embed’s `footer.icon_url`. Avrae sets that field automatically for some replies, including homebrew spell casts. The `-footer` argument in `!embed` and `!tembed` takes text only. For a similar effect, use `-footer "🧭 West watch"`.

## Start a playtest

In the command box, press Enter for a new line on mobile and tap **Send** to run the command. On desktop, press Shift+Enter for a new line and Enter to send. The mobile behaviour applies at widths up to 840 pixels and on devices with a coarse primary pointer.

Playtest runs up to 20 commands in a `!multiline` or `!multi` message and displays each command’s replies as it finishes. The next command starts one second later. History and scenario recordings keep the batch as one command.

Temporary notifications block taps on covered controls. Swipe a notification left or right to dismiss it, or wait for it to disappear.

Text fields, commands, code and editors use Consolas when available. Otherwise the browser selects a local monospace font.

For syntax highlighting in chat or embeds, type a language name immediately after the opening three backticks, then put the code on the next line. Playtest supports all 192 bundled Highlight.js definitions, including Swift, Python (py), Markdown (md), JSON and YAML (yml). The drac2 and draconic tags use Python colours. Untagged blocks, unknown languages and inline code stay plain.

Try `!embed -title "Save :white_check_mark:" -desc "Miss :x:" -thumb ./favicon.png`. Playtest displays common emoji shortcuts in messages and embeds, including ✅ and ❌. Code spans, code blocks, and unknown shortcuts stay literal. Command history and scenario recordings keep the original text. The thumbnail appears at the top right beside the text. Use `-image` for a full-size picture below the text.

Embed descriptions, field values, and bot replies support Discord subtext. Start a line with `-# ` (including the space) to make that line smaller and muted. Blank lines and inline formatting are preserved.

Embed descriptions, field values, and bot replies also support Markdown lists. Start each line with `-`, `*`, `+`, or a number followed by `.` or `)`, then a space. Indent subitems with two spaces. Footers use 86% of the main text size and match its colour in both themes. A quoted `-footer` value preserves line breaks and blank lines in both `!embed` and `!tembed`. Paste this example as a single multiline command. Plain `!embed` keeps a typed `\n` literal.

```text
!embed -title "Supplies" -desc "- **Rope** :white_check_mark:
  - Silk
- Torch" -f "Steps|1. Light the torch
2. Explore" -footer "Day 1
Camp supplies"
```

- **Playtest** opens local servers, channels, players, and private Avrae DMs. The local Avrae engine starts in the background when the workspace opens. Outside scenario copies, `!g hp`, `!g thp`, short rest, long rest, and reset-all save changes to Characters. Initiative HP and temporary HP edits, including `!i opt -hp` for a combatant or group, also save when made by the player, controller, or combat DM. Successful native actions, spells, and effect buttons save resource changes on the affected local sheets, including authorized targets owned by a different persona. A uniquely named legacy counter saves its definition the first time automation changes it. When counters share a normalized name, Playtest asks which result to keep and confirms the replacement. After an automation or bulk reset, declining keeps the changed counter values in Playtest without replacing overlapping saved definitions. Initiative effects and encounter maximums stay in the encounter. Use `!help cc` for help in the current chat, `!i list private` for a private initiative list, or `!multiline` to run commands in sequence with a one-second pause between them. Clear resets the transcript and retains the current encounter. Rename servers and channels from the sidebar. On phones, swipe inward from either edge to open a panel, or flick outward to close it. On desktop, Ctrl+Z recalls the previous command immediately after sending. Use `!mfav` to see which local monsters the active persona adds most frequently; scenario copies keep their own history.
- **Characters** edits sheets and links actions and spells. A sheet has one owner. Each player can own several sheets and keep one active. In Playtest, `!character list` lists owned sheets, and `!char <name>` switches between them. Scenario copies keep separate selections. Use a preset, import local JSON, or start from a blank sheet. Actions & spells lists action and spellbook overrides separately from linked records. Playtest action edits and spellbook override changes save back to the same sheet.
- Use `!character delete <name>` in Playtest to remove an owned character after confirmation. It clears that sheet’s live bindings but preserves saved encounters and shared actions and spells. Scenario copies cannot remove workspace sheets.
- Use `!transferchar <player>` to offer another persona a copy of your active character. Only that recipient can accept in the same live channel. No existing sheet or assignment is replaced.
- **Players** sets Player or Dragonspeaker per simulated server. Use `!servsettings` to see the current lookup, stat roll, and critical damage settings. Dragonspeakers can edit those settings with the card's controls. Players can read the same summary. Use Lookup Settings to choose whether ambiguous matches use buttons or numbered replies. Private choices reach the issuing player’s Avrae DM. These roles are independent of sheet ownership and editor access. Players also saves optional local avatar URLs for `!avatar [player]`, independently of character portraits.
- **Scripts** manages editable local aliases, snippets, and gvars. When an alias is too long to display inline, the Playtest reply links to its Scripts record. Long snippets and variables are downloadable as plain text. A changed alias that exists only in a scenario can be expanded in that transcript. The bundled [MapLib 8.4.36](https://avrae-maplib.justhalf.page/) includes `!map`, `!go`, `!move`, `!distance`, `!view`, `!se`, and `!tokenimport`. On reload, the simulator updates unchanged built-ins and adds new aliases when their names are free. Local edits and deletions are preserved.
- **Automations** imports action YAML or JSON, edits workflows in the bundled editor, and tracks character assignments by exact content. Sort by name, activation, native list description, or assignment count.
- **Spell Tome** imports Dashboard spell JSON, edits effects in the same workflow editor, and links spells to character spellbooks. Save a spell in a named local tome, then use **Details → Edit tome details** to add a description and thumbnail to its `!tome` card. The catalog marks automation coverage as complete, partial, or reference. See the [SRD catalog guide](engine/content/README.md) for the counts and manual steps.
- **Scenarios** captures a checkpoint and its ordered commands. Select a row to edit one command in place, or use **Edit commands** to edit and reorder the sequence. Replay opens a fresh channel, uses recorded dice, and applies the selected delay. New recordings capture starting character resources, scoped selections, active tomes, and supported server settings, including stat rolls. Commands in a replay keep their script and variable edits inside the copy. Unchanged scripts still come from Scripts. Older recordings can restore only the state they captured. Workspace character deletions and copy invitations stop a replay at the affected command. Edit the saved commands to replay without them. An older alias or multiline step that mixes retired random generators and recorded dice stops without guessing which faces to use. Remove the retired call and review or clear that step’s dice. A scripted dice mismatch also stops at the affected command; a blank dice field still rolls normally.
- **Project** contains the read-only checklist and searchable command inventory. Coverage uses the 2014 rules and excludes external sheet imports and refreshes, D&D Beyond, Workshop, 5.5e, external bestiaries, Natural Language Training, message deletion, command file uploads, reply references, inline dice rolling, and `!help` DM delivery or `-here`. Item packs, external tome subscriptions, player token generation, tutorials, and general rules, item, feat, class, and class feature lookups are out of scope. The `!randchar`, `!randname`, and `!name` commands are out of scope. Legacy item data stays in workspace backups. Playtest changes to authored sheets must save back to Characters. Partial entries describe remaining in-scope behavior. Individual `!help` output uses the same audit.
- Use `!prefix` to see the server prefix. Dragonspeakers can set a new one, for example `!prefix ~`, after confirming. Use `@Avrae prefix !` to recover the default. DMs still use `!`; a scenario uses its recorded prefix and keeps changes inside the copy.
- Use `!ping` to measure a local browser-worker round trip or `!about` for the engine build, uptime, and workspace counts. Neither reports Discord service metrics.
- Use `!commandstats` for built-in command counts in the current conversation since the browser worker started. A negative limit (for example, `!commandstats -3`) shows the least-used entries. Reloading resets the counts without deleting transcripts; other channels, DMs, and scenario copies keep separate counts. No command arguments, custom alias names, or Discord analytics are tracked.
- Use `!rollstats` to roll ability scores using the server’s stat roll settings.
- Use `!br` for a play-by-post scene break and `!pythag 3 4` to calculate a diagonal. Neither changes initiative or deletes messages.
- **Settings** offers Dark and Light themes and three Playtest display densities.

The bundled SRD 5.1 catalog supplies 2014-rules spells, monsters, combat actions, and Unarmed Strike. Use `!spell` and `!monster` to look up entries, and `!i madd` to add monsters to an encounter. For automated Multiattack routines, use one `-t` for every attack or one `-t` per attack in order. Bandit Captain and Centaur default to melee; use `-choice ranged` for their ranged routines. This works with `!monattack` and `!i attack` for newly added monsters. Follow the stat-block text for any steps without automation, such as the centaur’s Charge. Use initiative to track a monster’s spell slots across casts. Individual automations identify manual resolutions. See [SRD content attribution](dist/fixtures/srd51-attribution.txt) and [CC BY 4.0](dist/fixtures/srd51-CC-BY-4.0.txt). Use `!background Acolyte` for the bundled 2014 background reference. Its source links to the suggested characteristics tables. Use `!condition` or `!status` for the 2014 condition cards.

Automations also includes 82 actions from the 63 entries in the archived ER `!addAttack` compendium that have no installer arguments. Assigning an action creates its declared custom counters and preserves any counters already on the character. Details shows the counters, character variables, and compendium data a particular action may need. Rebuild the fixture with `python3 engine/content/build_er_addattack.py <archived-fixtures-directory>`.

To spend a spell slot from an action, add a **Use counter** step in the workflow editor, choose **Spell slot**, then set the level and amount. The exported payload uses Avrae’s native spell-slot reference.

To see a full encounter, open **Scenarios → Mending Spark → Replay commands**. It exercises an attack, targeted spell, initiative turns, and a granted action. Use **Workspace → Export all local data** for a portable backup.

## Run locally

To host the full app, serve [`dist/`](dist/) as the static site root. Its entry point is [`index.html`](dist/index.html). For a local test, run this from the repository root and open [the simulator](http://localhost:8000/).

```sh
python3 -m http.server 8000 --directory dist
```

The browser loads the worker, Pyodide, WebAssembly and Python archives over HTTP from the same origin. Preserve their relative paths. The server needs no Python application, Discord credentials or sheet provider accounts.

To preview automations in another browser app, copy the self-contained [`automation/` folder](automation/). Run `python3 -m http.server 8000 --directory automation` from the repository root to try its [HTML demo](automation/index.html). See [AUTOMATION_README.md](AUTOMATION_README.md) for the API and a stateful alternative using the Playtest client.

## Command routing

Since v0.1.117, Playtest uses Disnake to resolve built-in text commands, aliases and nested groups locally. A built-in such as `!r` takes precedence over a script with the same name. If the command name is unregistered, Playtest checks local aliases subject to its scope rules. The expanded text goes through the same dispatcher. The Project inventory also lists unavailable and excluded paths, including slash commands. See [how routing works](DESIGN.md#text-command-dispatch).

`!import` ignores its arguments and offers an **Open Characters** link. `!update` requires an active character and returns the usual confirmation without changing the sheet. Neither command contacts a provider.

## Source and checks

| Location | Purpose |
| --- | --- |
| [`dist/engine/`](dist/engine/) | Browser client, worker, Pyodide runtime and two Python archives. |
| [`engine/`](engine/) | Editable Python adapter, build script, content generators and notices. |
| [`checks/`](checks/) | Regression tests, comparison tools and generators for command coverage and SRD actions. |

Run `python3 engine/build.py` after editing adapter modules or the [packaged fixtures](engine/build.py). The build replaces `dist/engine/simulator-adapter.zip` and leaves the pinned Python dependencies in place. Run `npm test` to check archive contents, command coverage, browser modules and the bundled runtime. For a focused routing test, use `node checks/run_bundled_runtime.mjs native_routing`. The separate native comparison in [`checks/prayer.py`](checks/prayer.py) needs its original spell fixture and runtime.

Upstream Avrae and Pyodide source and third-party notices are identified under `engine/notices/`. The MapLib fixture identifies the published source and version for its bundled scripts. The local sample object presets and empty spell-overlay catalog are identified in the pack.

Run `sh tools/build-syntax.sh` to regenerate the local Lowlight and Highlight.js bundles and [licences](dist/vendor/syntax-licenses.txt). Playtest loads 37 common languages on demand and only fetches the second bundle for other supported tags.

For precise checkpoint and command parity, use the Project tab acceptance checks. Provider integrations, Discord gateway features, and the complete set of Avrae command cogs remain tracked separately.

## Maintenance

Follow [the review checklist](AGENTS.md) for each scheduled update. Rebuild the worker archive before testing any engine or coverage change. If the saved workspace cannot be opened, the app pauses setup so the bundled examples cannot overwrite it. Retry, download the saved data when available, or restore a known backup.
