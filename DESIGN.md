# Avrae Simulator design and delivery plan

## Goal

Make it easy to author an Avrae character, script, action, or spell, then test it in a browser with actual Avrae mechanics. The simulated chat should answer practical questions from an automation test. Which character ran this command? Which spell slot was spent? What state did the next turn inherit? How can someone else reproduce the result?

The production site serves the app and its bundled runtime. Characters, scripts, game state, and transcripts stay in the browser. Avrae, Discord, and sheet-provider servers are outside the command runtime. The chat renderer loads browser-supported images directly from their URLs, including maps, portraits, and media supplied by commands or local records.

For a browser tool that already has its own editor, [AUTOMATION_README.md](AUTOMATION_README.md) shows how to run an automation directly or reuse the Playtest worker. The full simulator is served from [`dist/`](dist/).

## Layout comparison

| Design | Advantages | Costs |
| --- | --- | --- |
| Chat-only simulator | Familiar sequence, fast command entry, easy transcript review. | Character sheets and automation trees crowd the conversation and make it hard to inspect assignments. |
| Editor-first dashboard | Room for data grids, code editing, and validation. | Frequent switching breaks the playtest sequence. State and outputs become secondary. |
| Tabbed workbench | Dedicated editing space and a persistent chat transcript, context selector, and combatant inspector. | Requires tab changes. Links from editors to prepared commands and from combatants to sheets reduce the switching cost. |

Use the **tabbed workbench**. The primary testing loop is edit a record, open Playtest with the relevant command and actor, inspect the reply and state, then preserve the scenario. Keep editor forms and scenario state independent so changing a saved sheet is deliberate. A combatant inspector represents the live encounter and has its own editing scope.

## Workspace

| View | Main interaction | Important state and behavior |
| --- | --- | --- |
| Characters | Find or create a character from a blank sheet or preset, then edit the selected sheet. | Track HP, defenses, ability scores, skills and saves, classes and levels, speed, slots, counters, variables, and linked actions and spells. Duplicate a sheet for variants. Import and export local JSON. A portable sheet resolves links from its own included action and spell definitions, not IDs in the receiving workspace. |
| Players | Assign Player or Dragonspeaker per simulated server. | Resolve permissions independently of active sheet, initiative ownership, and editor access. |
| Scripts | Browse aliases, snippets, and gvars by type and scope. Edit source and run a local command. | Give gvars editable UUID addresses. Validate address format and uniqueness. Resolve scripts from workspace records, preserving source text and local user or server scope. |
| Playtest | Choose server, channel or DM, persona, and character. Send commands and inspect bot messages. | Retain raw command, order, and context separately from bot output. Scope transcripts and initiative to their channels. Route diagnostic DMs to the issuing persona. Surface turn order, HP, effects, notes and other combatant metadata in a live inspector. |
| Automations | Author standalone action records, then assign them to one or more characters. | Use content identity for deduplication, with metadata and character links outside the payload. Preserve array order. Validate and export the original supported format. |
| Spell Tome | Author and import spells using the Dashboard homebrew schema. Assign spells to a character's spellbook. | Preserve the spell payload and automation nodes. Test casting and slot changes through the command path. |
| Scenarios | Save the current initiative state or replay a command sequence. | Distinguish restoring an end-state snapshot from replaying commands from their starting state. Track actor context and die faces where supported. Provide a built-in example. |
| Settings | Choose the theme and Playtest display density. | Keep display preferences separate from character and server settings. |
| Project | Filter the read-only checklist and search the source-derived command inventory. | Review verification and open work by feature, plus the availability of individual command paths. |

Useful character additions include duplicating a build for comparisons, restoring resources quickly between playtests, inspecting native properties that do not yet have a field control, and choosing the active sheet independently of the chat persona. These make creating a test character less expensive than importing a new sheet for each variant.

## Component boundaries

1. **App shell and local store.** The shell owns navigation and workspace persistence. Views read the shared state and save edits through the app API. Characters link to stable automation and spell record IDs. Local servers, channels and personas supply the context for each command. Workspace export is the portability boundary. Saving requires the stored revision this tab last read or wrote. A conflict leaves the newer revision untouched and lets the stale tab export its data or reload. Backup restore uses the same check.
2. **Command adapter and engine.** A Web Worker boots the pinned Python engine through Pyodide. Send one request at a time with the raw command, resolved local context, references to workspace data and optional scripted dice. Native dice, initiative models, spellcasting, automation execution and Draconic remain in Python. Site code supplies substitutes for network-dependent services. The adapter identifies commands and integrations that are outside coverage.
3. **Chat and inspector.** Render native content and embeds with local DOM nodes. Use browser image elements for embed images, thumbnails, and icons from any host. Expose selection prompts and controls only when the engine provides enough information to process them. Combatant changes go through the worker, and the result refreshes the inspector.
4. **Replay.** A scenario contains its start or end state together with any ordered command records. Capture native serialized combat and the character state needed by those combatants. On replay, restore the recorded start first, then dispatch commands through the same queue. Retain roll faces for deterministic playback. Bind settings clicks to their original card-opening steps when replay creates new card IDs. Older recordings require an unambiguous match. Stop before reusing uncertain dice after a retired random generator in a legacy alias or multiline step. New recordings tag dice captured without generators. Stop a replay when a workspace-only character deletion or copy invitation is reached, including inside an alias or multiline command. Keep the live session separate from the saved record. Capture each sheet before its first use, including sheets selected within multiline. Preserve current shared resources when reopening a live channel. Explicit checkpoints restore the recorded values in a new copy. Resolve unchanged scripts from the workspace and save only script edits and deletions in the copy. User and server variable values start from the live namespace on first use in that copy.
5. **Local tome identity.** Playtest selection, sharing, and local library identity match the Spell Tome editor’s lowercase name keys. Spell definitions deduplicate within the same tome, not across separate tomes. Distinct names such as Straße and Strasse keep separate cards and spell lists. An old case-folded selection is reused only if it still identifies exactly one tome; otherwise select the tome again.
6. **Library editor.** Spell Tome and Automations keep the workflow frame and spell index loaded while the library is open. Selecting another record replaces the workflow panel and clears its undo history. A change to saved records or assignments rebuilds the catalog.
7. **Fixtures.** Keep bundled scenario, character, spell, and automation fixtures portable. Keep map aliases and gvar dependencies versioned. Strictly distinguish packaged fixtures from native integration availability in the tracker.

## Text command dispatch

Version 0.1.117 moved built-in text command resolution to Disnake. Each Playtest worker owns one [`PlaytestBot`](engine/native_dispatch.py). It never logs in to Discord or syncs slash commands. The [inventory](dist/fixtures/command-coverage.json) describes the pinned upstream registry across 15 cogs. Each command path counts once, regardless of how many aliases it has.

| Inventory | Implemented | Partial | Missing | Out of scope | Total |
| --- | ---: | ---: | ---: | ---: | ---: |
| Prefix | 162 | 0 | 36 | 56 | 254 |
| Slash | 0 | 0 | 13 | 5 | 18 |

The worker registers prefix paths marked implemented or partial. Two local commands, `servalias deleteall` and `servsnippet deleteall`, bring the total to **164 registered paths** in v0.1.117. It reads the bundled cogs’ command declarations and uses saved definitions for Core, SheetManager, Lookup and generated help. This avoids loading provider dependencies just to discover commands.

### From input to reply

1. [`client.js`](dist/engine/client.js) queues requests. [`worker.js`](dist/engine/worker.js) loads Pyodide and both archives, then passes the operation and JSON to [`bridge.dispatch`](engine/bridge.py). One Python router retains the runtime and pending selections for that worker.
2. [`Router.execute`](engine/router.py) checks for a response to a pending selection first. Otherwise `PlaytestBot.process_local` uses `get_context` to resolve the configured prefix or an Avrae mention. Built-ins take precedence. An unknown command name goes to the local alias handler, which enforces scope and dispatches expanded text again.
3. Disnake’s `invoke` resolves groups and runs checks, argument parsing and callbacks. Fourteen paths use upstream callbacks directly, including `!r` and `!i next`. The other registered paths use adapters that receive the resolved command and preserve the remaining text for Avrae’s snippet and flag parsers. For example, `!import` offers a link to **Characters** for any input. `!update` confirms the active character without modifying the sheet.
4. Each nested command gets its own Disnake context, argument cursor and error state. Command checks count the canonical path for `!commandstats`, so aliases such as `!r` contribute to `roll`. Errors return to the invocation that raised them. Alias expansions and multiline steps share the local session and dice. Multiline runs up to 20 commands, emits completed replies and waits one second before each subsequent command. The final client response includes replies already delivered through the progress callback. [Playtest](dist/js/chat.js) skips those when appending the final batch.
5. [`Chooser`](engine/chooser.py) can suspend the invocation to resolve an ambiguous action or target. Buttons or numbered replies resume it in the same worker. The chooser checks that the relevant state still matches. A restored runtime cannot resume an outstanding prompt.

### Where automations run

The [sheet adapter](engine/sheet_routes.py) resolves `!a` and `!cast` for the selected character. The [initiative adapter](engine/initiative_routes.py) and [initiative handlers](engine/initiative_parity.py) resolve the acting combatant for `!i attack` and `!i cast`. Both paths use [shared resource handling](engine/character_commands.py) around Avrae’s `actionutils` runners. Effect buttons enter through `Router.interact` with the granting effect and its saved options.

The worker returns messages, an encounter view in `state`, and serializable session data in `runtime`. The host applies explicit `characterHealthUpdates` to matching sheets, including authorized target sheets. It merges individual slot levels and counter changes. A scenario copy keeps its own resources. The [workflow editor](dist/workflow-editor/) edits payloads independently of execution.

For changes to registration or command coverage, follow [the maintenance checks](AGENTS.md#command-routing-and-coverage).

## Verification

### Historical checks

The standalone Chromium proof ran Avrae v4.2.96 in Pyodide 0.27.7. It covered dice, a stateful attack and spell, a slot change, initiative advancement, a granted action, and removal of an initiative effect. Chromium opened it from a local HTML file and reported zero HTTP requests. The earlier native harness passed 115 tests with two expected failures. Those checks give a reference for the hosted workspace but are separate from hosted QA.

Earlier browser checks covered specific command help, Playtest panel scrolling, interactive character settings, sortable catalogs, and saving an edited spell effect in the locally bundled workflow editor.

The initial browser preview opened the seven original tabs. Its nine-command Mending Spark replay reduced Sentinel from 16 HP to 9 HP, healed Sentinel to 17 HP, used one Aster spell slot, granted Spark Ward, and consumed that ward for 3 temporary HP. The inspector changed Sentinel from 17 HP to 14 HP. Capturing and loading the encounter restored a snapshot into a new channel. A newly saved alias produced an error that reached the acting persona's DM and remained after reload. The MapLib 8.4.34 fixture produced a 480 px image from OTFBM.

Editor DOM tests covered character creation, edits, damage and resource changes, assignment, active character selection, duplication, restoration, and raw upstream character import. Automation editor tests covered group-by-content behavior, assignment, common tree changes, JSON and YAML, and spell tome forms. The browser test imported an action from YAML and a spell from Dashboard JSON, assigned both to Aster, and ran them for 4 and 5 temporary HP respectively. The spell spent a slot. Reimport kept one entry per payload and preserved the assignments. Browser testing also confirmed that a newly set server variable was limited to Campaign Lab.

The Prayer of Mending Dashboard fixture passed in the packaged WebAssembly runtime against the native CPython runner. At spell level 3 it performed five heals and at spell level 4 it performed six. Every step matched native embed title, fields, footer, HP, effects, actions, and slots. That fixture covers successive wards. For overlapping grants with the same action name, Playtest now offers a choice and includes the effect and its parent combatant when available.

### Current scope and release checks

| Coverage boundary | Current scope |
| --- | --- |
| Settings commands | Native `!csettings` cosmetic and gameplay menus, a `!servsettings` summary and its Dragonspeaker controls, and scoped `!svar` behavior. Inline rolling is out of scope. |
| Character generation | Create sheets in Characters and roll server-configured ability scores with `!rollstats`. `!randchar`, `!randname`, and its `!name` alias are out of scope. |
| Excluded catalogs | Item packs, external tome subscriptions, player token generation, general rules lookups, item and feat lookups, class and class feature lookups, and backgrounds beyond Acolyte. Older backups and scenarios can still be loaded. |
| Map fixtures | MapLib 8.4.36 includes `!map`, `!go`, `!move`, `!distance`, `!view`, `!se`, and `!tokenimport` with local gvars and preset stand-ins. OTFBM renders map images. Startup checks the saved source hash before updating a built-in script and respects deleted entries. |
| Native data providers | Local sheets, imported records, and homebrew are usable without provider accounts. Official provider entitlement checks are separate. |

The Project tab contains acceptance checks for all workstreams. Before marking a task Verified, record what was exercised there. Useful release checks include:

- Create a character, assign a locally imported action and spell, send their commands, and inspect HP, slots, and effects.
- Create a second server or channel and confirm switching contexts keeps its encounter and chat events separate. Trigger an alias diagnostic and read its DM. Change server settings or variables and verify their scope.
- Import an identical action twice and confirm a single record reflects its character assignments. Cast the same exported spell after reimporting it.
- Save an encounter, change a combatant, restore the original state, and replay from a known start. Compare command ordering and deterministic rolls.
- Run the map fixture and verify its file and gvar dependencies resolve locally and its image loads from OTFBM. Check that `!embed`, `!portrait`, and a roll using the current character portrait render images from other hosts.
- Reload after making authoring changes. Confirm browser storage preserves the workspace and the backup can restore it. Check narrow-screen access to the composer, inspector, and editors.

## Review of v0.1.5 through v0.1.55

The cumulative review covered 51 releases. The fixes shipped together in v0.1.56. The archive audit found that v0.1.26 shipped older help for scoped character commands and v0.1.36 shipped an older spellbook note. Later releases had already synchronized both. The review also found duplicate checklist IDs beginning with v0.1.39. Release checks now cover both sources of drift.

| Area | Regression covered |
| --- | --- |
| Playtest | An unrelated effect-card refresh interrupted inspector saves. The mounted form test now verifies the saved reply, HP display and metadata. |
| Characters | A draft could restore old HP, a resumed channel could overwrite newer resources, and an imported override could become a permanent link. The editor and runtime checks exercise each case. |
| Commands | Initiative could replace a server role during multiline. Script errors could leave resources partially changed. Regression checks exercise role changes, off-turn actors, rollback and immediate use of new counters. |
| Scenarios | Copies could modify live scripts and variables or start from an already-spent resource. Tests cover sibling channels, reload, scoped sheet selection, and tome visibility. |
| Workspace | A failed load could trigger a save of example data. Recovery tests exercise read errors, malformed data, raw download, cancellation and confirmed restoration. |
| Coverage | The check compares the inventory, help notes, aliases, partial gaps and the worker archive. The runtime runner reports any unfinished prompts. |

A browser run of Mending Spark took Sentinel from 16 HP to 9 and then 17, followed by 3 temporary HP. An inspector edit to 14 HP survived reload in the copy. The original sheet retained 16 HP and 0 temporary HP. This review did not re-run every upstream callback independently.

## Release follow-through

Use the tracker for behavior still being implemented or verified. Read [AGENTS.md](AGENTS.md) for review and release checks, including the scheduled maintenance workflow. Extensions include additional guided automation nodes, fuller character sheet round trips, and mobile Safari and long-session testing. Native provider account access and its entitlement checks remain separate from local homebrew and imported records.

## References

[Avrae automation reference](https://avrae.readthedocs.io/en/latest/automation_ref.html), [Avrae aliasing API](https://avrae.readthedocs.io/en/latest/aliasing/api.html), [Pyodide Web Worker guide](https://pyodide.org/en/0.27.7/usage/webworker.html), [Avrae v4.2.96 source revision](https://github.com/avrae/avrae/tree/46f54842ac0a8eae2b5751491c3484ff11b5a6e0).
