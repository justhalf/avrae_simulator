const statuses = [
  ["planned", "Planned"],
  ["active", "In progress"],
  ["review", "Ready to verify"],
  ["done", "Verified"],
  ["blocked", "Blocked"],
];

const workstreams = {
  Foundation: "Browser execution, workspace data, and publication",
  Characters: "Create, edit, and reuse local characters",
  Scripts: "Author local aliases, snippets, and gvars",
  Playtest: "Exercise commands and inspect the live encounter",
  Automations: "Author reusable actions and spells",
  Scenarios: "Capture, restore, and replay encounters",
  Parity: "Extend and verify behavior against native Avrae",
};

const followup = [
  {id: "local-parity-120", number: 120, area: "Playtest", title: "Show multiline replies as each command finishes", status: "done", view: "chat", check: "Send three commands with !multiline. Look for the first reply during processing, then each later reply one second apart. Reload and verify each appeared once."},
  {id: "local-parity-119", number: 119, area: "Foundation", title: "Block taps behind notifications and dismiss by swiping", status: "done", view: "chat", check: "Copy a transcript, tap the notification over a control and verify the control stays inactive. Swipe left and right on separate notifications. Check that short taps still allow automatic dismissal."},
  {id: "local-parity-118", number: 118, area: "Playtest", title: "Keep a permanent Display Showcase server", status: "done", view: "chat", check: "Open the directory and every example channel. Test the syntax lab, map viewer, form controls, DM prompt and encounter. Clear live messages and reload. Confirm that only user-created rooms can be renamed or deleted and older backups recover the examples."},
  {id: "local-parity-117", number: 117, area: "Playtest", title: "Highlight language-tagged code blocks", status: "done", view: "chat", check: "Compare Swift, Python, Markdown, JSON and YAML in chat and embeds in both themes. Check that unlabelled blocks stay plain and that copying preserves the original code."},
  {id: "local-parity-116", number: 116, area: "Playtest", title: "Keep Enter for new lines on mobile", status: "done", view: "chat", check: "On a phone or tablet, enter a two-line command and verify only Send submits it. On desktop use Shift+Enter for a new line and Enter to send. Check the draft survives a layout change."},
  {id: "local-parity-115", number: 115, area: "Playtest", title: "Reserve image space during loading", status: "done", view: "chat", check: "Load a slow image and thumbnail. Compare their dimensions and the footer position before and after the last bytes arrive. Check a repeat, a failed image, a narrow layout and scrolling up while an image loads."},
  {id: "local-parity-114", number: 114, area: "Playtest", title: "Render Discord subtext", status: "done", view: "chat", check: "Start a line with -# and a space in an embed description, field value or reply. Verify smaller muted text, preserved blank lines, and literal markers in code."},
  {id: "local-parity-113", number: 113, area: "Playtest", title: "Size embed footers and use Consolas in text fields", status: "done", view: "chat", check: "Compare a multiline footer with the body at each density. Check that the footer is 86% of the body size in both themes and the author stays unchanged. Check the Consolas preference in text fields, searches, code and workflow editors."},
  {id: "local-parity-112", number: 112, area: "Playtest", title: "Prefer Consolas for commands and code", status: "done", view: "chat", check: "Check the command box, sent commands, inline code, code blocks and script and YAML editors. Each should prefer Consolas and use a local monospace fallback when unavailable."},
  {id: "local-parity-111", number: 111, area: "Playtest", title: "Match embed footers to the main text colour", status: "done", view: "chat", check: "Send !embed and !tembed with different border colours. In both themes, verify that each footer matches its description and the borders keep their colours."},
  {id: "local-parity-110", number: 110, area: "Playtest", title: "Preserve line breaks in embed footers", status: "done", view: "chat", check: "Send !embed and !tembed with a quoted footer containing several lines, a blank line and emoji shortcuts. Verify the spacing after reload and check that long lines wrap inside the card."},
  {id: "local-parity-109", number: 109, area: "Playtest", title: "Render Markdown lists in embeds and replies", status: "done", view: "chat", check: "Send !embed with a bulleted description, an indented sublist, and a numbered field. Verify emoji and bold text inside the items. Check that fenced code stays literal and a numbered list beginning at 11 keeps its starting number."},
  {id: "local-parity-108", number: 108, area: "Automations", title: "Switch spells without reloading the workflow editor", status: "done", view: "tome", check: "Select several spells in quick succession. Check that the workflow and assignment match the selected spell. Cancel discarding an edit, then discard it and verify the next spell starts with a clean undo history."},
  {id: "local-parity-107", number: 107, area: "Playtest", title: "Show emoji shortcuts and side thumbnails", status: "done", view: "chat", check: "Send !echo :x: :white_check_mark: and check for ❌ and ✅. Use !embed with -thumb and -image. The thumbnail belongs beside the text and the full image below it. Recall the command to see its original shortcuts."},
  {id: "scope-no-tutorial", area: "Parity", title: "Keep tutorials out of scope", status: "done", view: "chat", check: "Confirm tutorial commands are out of scope in Playtest and Project while regular command help still works."},
  {id: "local-parity-106", number: 106, area: "Automations", title: "Keep matching spell definitions in separate tomes", status: "done", view: "tome", check: "Place identical Spell JSON in two tomes. Edit or move one copy, confirm the other keeps its details and assignments, and check both after reload."},
  {id: "local-parity-105", number: 105, area: "Characters", title: "Keep portable character links tied to their file", status: "done", view: "characters", check: "Reject a character bundle with missing or duplicate linked definitions without changing the roster. Restore a complete bundle and verify its actions and spells after reload."},
  {id: "local-parity-104", number: 104, area: "Automations", title: "Author spell slot usage without YAML", status: "done", view: "automations", check: "Add a Use counter step, choose Spell slot, and save it. Run the assigned action in Playtest and verify the slot charge persists after reload."},
  {id: "local-parity-103", number: 103, area: "Playtest", title: "Keep distinct local spell tomes separate", status: "done", view: "chat", check: "Select local tomes whose names differ as Straße and Strasse. Verify cards, spell visibility and server sharing stay separate, including after reload."},
  {id: "local-parity-100", number: 100, area: "Scenarios", title: "Protect legacy replay dice", status: "done", view: "scenarios", check: "Replay an older multiline step with retired name generation and recorded dice. Verify it stops before reusing the old faces. Record a new step and verify the supported roll replays."},
  {id: "local-parity-99", number: 99, area: "Playtest", title: "Keep random character generation out of scope", status: "done", view: "chat", check: "Check that !randchar is out of scope in Playtest and help. Replay a saved !randchar step with recorded faces and check that the next step runs. Verify !rollstats uses the server’s stat roll settings."},
  {id: "local-parity-98", number: 98, area: "Scenarios", title: "Stop replay at a live-only roster command", status: "done", view: "scenarios", check: "Capture a character copy invitation or deletion command and replay it. Verify the replay reports the first blocked step, runs no later commands, and keeps the live roster unchanged."},
  {id: "local-parity-97", number: 97, area: "Characters", title: "Offer a copy of a character to another player", status: "done", view: "chat", check: "Offer the active sheet with !transferchar. Decline once, then accept a new offer as its recipient; reload and verify the original and the recipient’s active sheet are unchanged."},
  {id: "local-parity-96", number: 96, area: "Scenarios", title: "Replay the original settings card", status: "done", view: "scenarios", check: "Open two identical settings menus, use the first card, save and replay. Verify the first replayed card changes and the second stays untouched."},
  {id: "local-parity-95", number: 95, area: "Playtest", title: "Keep random name generation out of scope", status: "done", view: "chat", check: "Check that !randname and !name are out of scope in Playtest and help. Replay a saved name command with recorded choices and check that the next step runs."},
  {id: "local-parity-94", number: 94, area: "Playtest", title: "Set and show a local player avatar", status: "done", view: "players", check: "Save avatars in Players, reload, and use !avatar for yourself or a named local player. Clear the URL for the default. Character portraits remain separate."},
  {id: "local-parity-93", number: 93, area: "Characters", title: "Delete an owned character from Playtest", status: "done", view: "chat", check: "Run !character delete for an owned sheet. Decline, then confirm. Reload Characters and verify the sheet and its live assignments are removed while other sheets, actions, spells, and snapshots remain."},
  {id: "local-parity-92", number: 92, area: "Playtest", title: "Keep inline dice out of scope", status: "done", view: "chat", check: "Open !servsettings and verify Lookup, Stat Roll, and Miscellaneous. Replay a recording with dice faces saved for a [[1d20]] chat message. Check that the message stays text and the next !roll uses its recorded faces."},
  {id: "local-parity-91", number: 91, area: "Foundation", title: "Protect newer workspace saves across tabs", status: "done", view: "players", check: "Open the same workspace in two tabs. Save in one, then edit in the stale tab. Check that the warning stays available and reload keeps the first save. Verify a new edit can save after reload."},
  {id: "local-parity-90", number: 90, area: "Playtest", title: "Summarize and edit server settings in chat", status: "done", view: "chat", check: "Open !servsettings as both roles. Check current values, interact with the card as a Dragonspeaker, and confirm controls update it without focusing the composer."},
  {id: "local-parity-89", number: 89, area: "Characters", title: "Ask before overriding matching counters", status: "done", view: "chat", check: "Import counters with matching normalized names, then edit, spend, reset, or replace one. Decline once and then confirm. Verify the saved counter and unrelated rows after reload."},
  {id: "local-parity-88", number: 88, area: "Automations", title: "Check form spacing at phone widths", status: "done", view: "players", check: "Open Players and Spell Tome on desktop and at phone widths. Check panel padding, spacing between fields, long labels, and the tome details dialog."},
  {id: "local-parity-87", number: 87, area: "Playtest", title: "Check local command usage in the current conversation", status: "done", view: "chat", check: "Run !r or !roll, !i begin, then !commandstats. Check canonical paths, a negative limit, and that a sibling channel or a reloaded browser has fresh counts."},
  {id: "local-parity-84", number: 84, area: "Playtest", title: "Set and recover the simulated server command prefix", status: "done", view: "chat", check: "A Dragonspeaker can confirm !prefix ~; a Player cannot. Check ~help, generated commands, reload, other servers, and scenario copies. Recover with @Avrae prefix !."},
  {id: "local-parity-82", number: 82, area: "Playtest", title: "Select melee or ranged SRD Multiattack", status: "done", view: "chat", check: "Use Bandit Captain or Centaur Multiattack with and without -choice ranged. Confirm the chosen routine rolls the correct attacks and invalid choices or target counts do not change HP."},
  {id: "local-parity-81", number: 81, area: "Playtest", title: "Run fixed two-attack SRD Multiattacks", status: "done", view: "chat", check: "Use Brown Bear Multiattack against one target, then two. Verify separate rolls, saved HP, and no rolls for excess targets. A newly added Owlbear supports the same flow in initiative."},
  {id: "local-parity-79", number: 79, area: "Playtest", title: "Look up the Acolyte background offline", status: "done", view: "chat", check: "Send !background Acolyte. Check the 2014 references, private result routing, and that looking up a missing entry never changes a sheet."},
  {id: "local-parity-78", number: 78, area: "Playtest", title: "Check the local Avrae worker and build", status: "done", view: "chat", check: "Send !ping and !about in Playtest or an Avrae DM. Check that actual browser timing and the bundled build appear without changing the encounter."},
  {id: "local-parity-75", number: 75, area: "Playtest", title: "Track a player's favorite monsters", status: "done", view: "chat", check: "Add monsters with !i madd. In !mfav, check counts, recency, and reload. Another persona must have its own list, and replay must not change the live list."},
  {id: "local-parity-74", number: 74, area: "Automations", title: "Add descriptions and thumbnails to local spell tomes", status: "done", view: "tome", check: "Save a spell in a named tome, edit the group's details, and run !tome <name>. Reload and verify the card keeps its description and thumbnail without changing the sibling tome."},
  {id: "local-parity-72", number: 72, area: "Playtest", title: "Edit lookup privacy from server settings", status: "done", view: "chat", check: "Open Lookup Settings as a Dragonspeaker, toggle private results, and verify a lookup goes to your DM after reload. Other servers and scenario copies must stay separate."},
  {id: "local-parity-71", number: 71, area: "Playtest", title: "Use scene breaks and calculate diagonals", status: "done", view: "chat", check: "Send !br and !pythag 3 4. Check the scene break and 5.0 appear, malformed inputs fail, and existing transcript entries remain after reload."},
  {id: "local-parity-69", number: 69, area: "Playtest", title: "Browse 2014 environment and rest rules offline", status: "done", view: "chat", check: "Browse categories with !rule, find falling and Long Rest, and check that private lookup results and choices stay in the acting player's DM without applying game effects."},
  {id: "local-parity-67", number: 67, area: "Playtest", title: "Choose buttons or numbered replies per server", status: "done", view: "chat", check: "Set enable_button_selection off as a Dragonspeaker, then answer an ambiguous monster choice with a number in the issuing player's DM. Check pagination, cancellation, isolation, and the saved setting after reload."},
  {id: "local-parity-66", number: 66, area: "Playtest", title: "Configure native stat rolls per server", status: "done", view: "chat", check: "As a Dragonspeaker, use !servsettings stats to edit dice, set size, names, totals, or thresholds. Verify !rollstats uses them, a Player cannot edit, and a restored copy leaves the live server unchanged."},
  {id: "local-parity-65", number: 65, area: "Characters", title: "Save legacy counters changed by automation", status: "done", view: "chat", check: "Spend a legacy counter in an action, spell, or granted button. On matching names, confirm the override before checking the saved sheet after reload. Skipped and scenario-only changes stay in Playtest."},
  {id: "local-parity-64", number: 64, area: "Characters", title: "Save legacy counters when explicitly changed", status: "done", view: "characters", check: "Change or reset a Playtest-only counter. Verify its current value and definition in Characters. Untouched counters stay where they were, and matching names require confirmation."},
  {id: "local-parity-63", number: 63, area: "Foundation", title: "Protect saved workspaces during recovery", status: "done", check: "Simulate a blocked database, a failed read, and malformed saved data. Check that setup cannot overwrite the workspace and that restoring a backup requires confirmation."},
  {id: "local-parity-62", number: 62, area: "Scenarios", title: "Isolate replay edits and capture starting resources", status: "done", view: "scenarios", check: "Replay a character switch and HP spend before initiative. Change an alias and a shared tome in the copy. Confirm the live sheet, Scripts, variables, and server selections stay unchanged after reload."},
  {id: "local-parity-61", number: 61, area: "Playtest", title: "Verify edits across commands, the inspector, and reload", status: "done", view: "chat", check: "Edit HP and metadata in the inspector. Test failed aliases and successful snippets, then run an initiative command before a role-restricted command in multiline. Verify the acting sheet and server role."},
  {id: "local-parity-60", number: 60, area: "Characters", title: "Save spell slots spent by action automation", status: "done", view: "characters", check: "Run an action with a Use Counter spell-slot node. Verify regular and pact slots in Characters, and verify a replay copy does not edit the original sheet."},
  {id: "local-parity-57", number: 57, area: "Scenarios", title: "Keep recorded server switches local to scenario copies", status: "done", view: "scenarios", check: "Record a settings command in a fresh channel, replay after changing the live setting, and check the copied mode survives reload without changing the server setting."},
  {id: "local-parity-56", number: 56, area: "Scenarios", title: "Replay with the recorded active tomes", status: "done", view: "scenarios", check: "Record a spell lookup after configuring a local tome and before initiative. Change the live selection and replay. Verify the copy uses the recorded selections without changing the live workspace."},
  {id: "local-parity-55", number: 55, area: "Playtest", title: "Enable a local tome on a simulated server", status: "done", view: "chat", check: "As that server’s Dragonspeaker, select a tome and enable it. Verify Players can use its spells only in the target server and cannot change the server list."},
  {id: "local-parity-54", number: 54, area: "Playtest", title: "Choose a local spell tome", status: "done", view: "chat", check: "Assign a spell to a named Local tome in Spell Tome Details. Try !tome list, activate it by name, and verify the spell is visible only when the tome is active."},
  {id: "local-parity-53", number: 53, area: "Playtest", title: "Roll a set of ability scores", status: "done", view: "chat", check: "Run !rollstats without a character. Verify six 4d6 keep-highest-three results and their sum, then inspect Stat Roll Settings."},
  {id: "local-parity-51", number: 51, area: "Playtest", title: "Load portraits and embed media from any image host", status: "done", view: "chat", check: "Set a portrait from a host other than OTFBM. Verify it renders in !portrait and in a roll that uses the character thumbnail. Check that embed images, thumbnails, and icons load independently.", note: "Browser checks loaded a saved portrait, automatic roll thumbnail, images from separate hosts in one embed, and an OTFBM map. Renderer and runtime checks covered icons and lookup thumbnails."},
  {id: "local-parity-50", number: 50, area: "Playtest", title: "Look up 2014 conditions offline", status: "done", view: "chat", check: "Open !condition, look up Exhaustion with !status, and check the rule in a server configured for private lookup. The condition cards do not change combat."},
  {id: "local-parity-49", number: 49, area: "Characters", title: "Save counter definitions changed by Draconic aliases", status: "done", view: "characters", check: "Create a counter and change its value in the same alias. Verify that Characters shows the new definition and final value after reload, while !test and scenario copies leave authored counters alone."},
  {id: "local-parity-48", number: 48, area: "Playtest", title: "View the current simulated server settings", status: "done", view: "chat", check: "Open !server_settings, navigate to Lookup Settings and back, and compare two simulated servers. Use only the preexisting text route for setting changes."},
  {id: "local-parity-47", number: 47, area: "Playtest", title: "Send ambiguous monster picks to the requester’s DM", status: "done", view: "chat", check: "Run !i madd dragon in a server encounter. Pick the monster in the simulated DM and verify that it joins the original encounter. A hidden monster lookup also keeps its picker private."},
  {id: "local-parity-46", number: 46, area: "Playtest", title: "Refresh expired initiative buttons when clicked", status: "done", view: "chat", check: "Post two status cards, expire one of their effects, then click its button on just one card. Verify that only the clicked card updates and the expired automation does not run.", note: "Current controls are rebuilt for the clicked turn or status card. Historical message text and other cards stay as posted."},
  {id: "local-parity-45", number: 45, area: "Scripts", title: "Open long aliases in Scripts from Playtest", status: "done", view: "chat", check: "Create, show, and serve long aliases in Playtest. Follow each reply link to the exact personal or server alias and verify the original reply text. Short aliases still display inline.", note: "Browser checks opened the two distinct records for identically named personal and server aliases. Reload restored the selected server alias. Long variables still downloaded."},
  {id: "local-parity-44", number: 44, area: "Foundation", title: "Show an amber Avrae startup indicator", status: "done", check: "Reload the workspace and check that Avrae appears amber during startup before the ready indicator takes over.", note: "Browser checks confirmed the indicator was amber during startup and turned green when the engine became ready."},
  {id: "local-parity-43", number: 43, area: "Playtest", title: "Load explicit command images from any host", status: "done", view: "chat", check: "Use !embed and !tembed with an image and thumbnail from different hosts. Try -thumb on an action, spell, check, or save. Check that the browser displays each loadable image.", note: "Browser checks rendered both image fields, including a site-relative thumbnail and an externally hosted HTTPS image."},
  {id: "local-parity-42", number: 42, area: "Playtest", title: "Pause one second between multiline commands", status: "done", view: "chat", check: "Run three !multiline commands and verify there is a one-second pause before the second and third commands run.", note: "Three multiline commands completed in order in about 2.3 seconds in the browser, including the two one-second pauses."},
  {id: "local-effect-history", area: "Parity", title: "Verify how Avrae displays new initiative effects", status: "done", view: "chat", check: "Run !i effect after a turn or status message has appeared. Verify the new effect in the live inspector and compare the earlier transcript with the pinned Avrae behavior.", note: "The pinned callback posts a fresh result and refreshes the pinned initiative summary. The old turn, status, and effect messages stay as sent."},
  {id: "local-parity-41", number: 41, area: "Playtest", title: "Cast spells as an SRD monster", status: "done", view: "chat", check: 'Try !moncast Priest "Cure Wounds" and !moncast Goblin "Cure Wounds" -i. Confirm the stat block rules, no tracked catalog slots, and local target writeback.'},
  {id: "local-scope-review", area: "Parity", title: "Apply the latest command scope", status: "done", check: "Check that local help, spellbook summaries, and initiative effects meet scope. Check that the general rules reference, player token generation, and external tome subscriptions are marked Out of scope."},
  {id: "local-parity-40", number: 40, area: "Playtest", title: "Confirm conflicting snippet names", status: "done", view: "chat", check: "Try !snippet adv -b 2 and !snippet rename sample 1d6. Verify the built-in argument or dice warning, and that declining leaves Scripts unchanged."},
  {id: "local-parity-39", number: 39, area: "Playtest", title: "Set player roles on a dedicated Players page", status: "done", view: "players", check: "Assign Player or Dragonspeaker to a persona per server and verify the choice after reload. Compare server alias, snippet, and variable edits with each role. Ordinary Players can still use and list server scripts and read variables."},
  {id: "local-parity-38", number: 38, area: "Playtest", title: "List and roll SRD monster actions", status: "done", view: "chat", check: "Use !ma list Goblin, then !ma Goblin Scimitar. Check the listed actions, roll, hiding, and DM-only changes to authored targets."},
  {id: "local-parity-37", number: 37, area: "Playtest", title: "Roll checks and saves for SRD monsters", status: "done", view: "chat", check: "Use !mc Goblin Stealth adv and !ms Goblin dex -dc 14. Verify the monster modifiers, hidden-name handling, and no changes to sheets or encounters."},
  {id: "local-parity-36", number: 36, area: "Scenarios", title: "Replay the right effect button when labels repeat", status: "done", view: "scenarios", check: "Record a click when two combatants have an identically named effect button. Replay without relying on live IDs and check the right combatant. A missing live effect stops replay."},
  {id: "local-parity-35", number: 35, area: "Scenarios", title: "Keep scoped character choices local to scenario copies", status: "done", view: "chat", check: "Set channel and server character overrides in a copied scenario. Verify precedence and reset, then check the original channel and a second copy are unchanged."},
  {id: "local-parity-34", number: 34, area: "Characters", title: "Save spell slots and variables changed by aliases", status: "done", view: "chat", check: "Run a personal or server alias that spends normal and pact slots and edits a character variable. Verify the changed pools and variables after reload, without touching other sheets."},
  {id: "local-parity-33", number: 33, area: "Characters", title: "Save health and counter changes from aliases", status: "done", view: "chat", check: "Run a personal or server alias that uses character() to adjust health or an authored counter. Verify Characters after reload; test expressions and copied scenarios do not save those changes."},
  {id: "local-parity-32", number: 32, area: "Characters", title: "Save resource changes from initiative effect buttons", status: "done", view: "chat", check: "Click a granted button that changes the caster or a linked parent or child combatant. Check Characters after reload and ensure scenario copies remain isolated."},
  {id: "local-parity-31", number: 31, area: "Characters", title: "Save health and counters changed by actions", status: "done", view: "chat", check: "Run a local attack or action in Playtest and initiative. Verify successful changes to player health and authored counters, and ensure scenario copies do not edit Characters."},
  {id: "local-parity-30", number: 30, area: "Scripts", title: "Download long snippet and variable output", status: "done", view: "chat", check: "Display a long snippet or variable, download output.txt, and compare it to the original text. Short values still appear inline."},
  {id: "local-parity-29", number: 29, area: "Characters", title: "Choose active characters per server or channel", status: "done", view: "chat", check: "Set !char server and !char channel. Verify channel-first precedence, reload, reset individual scopes, and reset all only for this server."},
  {id: "local-parity-28", number: 28, area: "Characters", title: "Save portrait overrides from Playtest", status: "done", view: "chat", check: "Use !portrait edit with an HTTP or HTTPS image URL and !portrait remove. Reload Characters and verify the override changes without replacing the default."},
  {id: "local-parity-27", number: 27, area: "Characters", title: "Save description overrides from Playtest", status: "done", view: "chat", check: "Use !desc edit and !desc remove. Reload Characters and verify the override field changes, the default description stays intact, and copied scenarios do not change authored sheets."},
  {id: "local-parity-26", number: 26, area: "Characters", title: "View the active character sheet in Playtest", status: "done", view: "chat", check: "Run !sheet, !desc, and !portrait. Verify the active owned character, visible stats and currency, and clear messages for missing descriptions or portraits."},
  {id: "local-parity-25", number: 25, area: "Characters", title: "List and switch owned sheets from Playtest", status: "done", view: "chat", check: "Use !character list and !char <name>. Verify the new active sheet after reload, other personas remain unchanged, and a scenario copy keeps a separate selection."},
  {id: "local-parity-24", number: 24, area: "Playtest", title: "Match mistyped initiative names", status: "done", view: "chat", check: "Enter a mistyped combatant name, choose the intended match when several are offered, and verify only that combatant changes. Exact names and numeric initiative keep their usual behavior."},
  {id: "local-parity-23", number: 23, area: "Scenarios", title: "Stop replay when scripted dice do not match", status: "done", view: "scenarios", check: "Replay with too few, invalid, or unused die faces. Check the error identifies the command, subsequent commands do not run, and blank dice fields still roll normally."},
  {id: "local-parity-22", number: 22, area: "Characters", title: "Save current HP changed via initiative options", status: "done", view: "chat", check: "Use !i opt with -hp for one player or a group and verify current HP in Characters after reload. Verify -max only changes the encounter, and an unauthorized group edit changes no sheets."},
  {id: "local-parity-21", number: 21, area: "Characters", title: "Save player health and counters changed by spells", status: "done", view: "chat", check: "Cast a spell with health or counter effects. Reload Characters and verify the caster and targeted player sheets. NPC and scenario changes must not update authored sheets."},
  {id: "local-parity-20", number: 20, area: "Characters", title: "Save spell slots spent by casting", status: "done", view: "chat", check: "Cast with a normal slot and a pact slot. Reload Characters and verify the correct pools and the correct caster. Check ignored, failed and replay casts do not spend authored slots."},
  {id: "local-parity-19", number: 19, area: "Characters", title: "Save action overrides from Playtest", status: "done", view: "characters", check: "Create or import a character action, verify it after reload, then delete it without removing linked or built-in actions."},
  {id: "local-parity-18", number: 18, area: "Characters", title: "Save spellbook overrides from Playtest", status: "done", view: "characters", check: "Add a spell with casting overrides. Check it after reload, remove it, and confirm linked spells and original sheet spells remain."},
  {id: "local-parity-17", number: 17, area: "Characters", title: "Save character settings from Playtest", status: "done", view: "chat", check: "Edit a setting using text and the character settings menu. Reload Characters and verify the correct sheet and unrelated settings."},
  {id: "local-parity-16", number: 16, area: "Characters", title: "Save character variable changes", status: "done", view: "chat", check: "Set and remove exact cvar names in Playtest, confirm delete-all on a test sheet, then reload Characters and check that other sheets and scenario copies stay separate."},
  {id: "local-parity-15", number: 15, area: "Characters", title: "Save counter edits and renames", status: "done", view: "chat", check: "Rename a spent counter and lower its maximum. After reload, check the new name, clamped current value and unchanged reset mode."},
  {id: "local-parity-14", number: 14, area: "Characters", title: "Save counter creation and deletion", status: "done", view: "chat", check: "Create a counter in Playtest, decline and accept replacing it, then delete it. Reload Characters after each change and confirm unrelated counters remain."},
  {id: "local-parity-09", number: 9, area: "Parity", title: "Apply the simulator’s command scope", status: "done", check: "Compare the tracker and !help. Commands with only excluded differences are Implemented. Each Partial entry identifies an in-scope gap."},
  {id: "local-parity-10", number: 10, area: "Characters", title: "Save initiative health changes to Characters", status: "done", view: "chat", check: "Change a player combatant’s current HP and temporary HP through initiative commands and the inspector, then reload Characters. Check that scenario copies retain their separate resources."},
  {id: "local-parity-11", number: 11, area: "Characters", title: "Save automation resource changes to Characters", status: "active", view: "chat", check: "Spend a spell slot or custom counter, then heal or damage a player combatant through an action, spell, granted effect, or alias. Check the affected sheets after reload, including targets owned by another persona."},
  {id: "local-parity-12", number: 12, area: "Characters", title: "Save character settings, variables, and counter definitions", status: "review", note: "Runtime checks cover settings, cvars, counter creation, edits, spending, reset, and deletion. Verify the exported workspace after reload.", view: "characters", check: "Change character settings and variables in Playtest. Create, edit, spend, reset, and delete a counter. Verify each authored sheet reflects the changes after reload and export."},
  {id: "local-parity-13", number: 13, area: "Characters", title: "Save action and spellbook changes to Characters", status: "review", note: "Worker and character editor checks cover native overrides and linked records. Verify a full browser backup round trip.", view: "characters", check: "Add or remove an action or spell in Playtest, then verify the linked definitions or overrides in Characters after reload. Check spell overrides and removal of overrides separately from sheet spells."},
  {id: "local-parity-08", number: 8, area: "Characters", title: "Save rests and reset-all to the sheet", status: "done", view: "chat", check: "Verify short rest restores pact slots but not normal slots by default. Run long rest and reset-all, then reload Characters and check health, slots, and counters. Verify scenario copies stay separate."},
  {id: "local-parity-07", number: 7, area: "Characters", title: "Save normal and pact slot changes", status: "done", view: "chat", check: "Spend a normal slot with !g ss and nopact, then a pact slot. Check both totals in Characters after reload and verify that other levels are unchanged."},
  {id: "local-parity-06", number: 6, area: "Characters", title: "Save confirmed coin-purse changes", status: "done", view: "chat", check: "With 1 gp and Ask mode enabled, decline !g coins -1sp and confirm the balance stays unchanged. Accept the same spend and check Characters after reload."},
  {id: "local-parity-05", number: 5, area: "Characters", title: "Save authored counter values from Playtest", status: "done", view: "chat", check: "Use an HP-reset counter and a manual value change. Reload Characters and confirm the value persists without changing its definition."},
  {id: "local-parity-04", number: 4, area: "Characters", title: "Persist death saves and HP recovery together", status: "done", view: "chat", check: "At 0 HP, add a success and failure, then check Characters → Resources after reload. Restore positive HP and confirm both counters clear. Scenario copies remain isolated."},
  {id: "local-parity-03", number: 3, area: "Characters", title: "Write Playtest health changes back to the character sheet", status: "done", view: "chat", check: "Run !g hp set 7 and !g thp 4 as a test character. Open Characters and reload: the selected character keeps both values. Scenario copies do not edit that sheet."},
  {id: "local-parity-01", number: 1, area: "Parity", title: "Audit commands against local sources", status: "done", check: "Filter the command inventory by Implemented, Partial, or Out of scope. Check that Partial rows name a local behavior gap."},
  {id: "local-parity-02", number: 2, area: "Playtest", title: "Close mobile panels with a flick", status: "done", view: "chat", check: "Flick either open panel outward with a short fast swipe. Release a slow swipe or reverse direction to check the panel settles correctly."},
];

const touchFollowup = [
  {id: "playtest-touch-01", number: 1, area: "Playtest", title: "Make mobile panels follow the swipe", status: "done", view: "chat", check: "Drag each drawer partway open and closed. Check that it tracks the touch, settles when released, and retains vertical scrolling."},
  {id: "playtest-touch-02", number: 2, area: "Automations", title: "Include proficiency in bundled weapon attacks", status: "done", view: "automations", check: "Check to-hit bonuses for a Dagger and Net with no choice and with the old untrained choice. Check that finesse and versatile options still work.", note: "Updated 37 bundled records. Unmodified installed actions migrate in place."},
  {id: "playtest-touch-03", number: 3, area: "Characters", title: "Create linked automation counters", status: "done", view: "characters", check: "Assign an automation with counter setup from each editor. Check quoted titles and descriptions, default values, and preservation of counters already in use.", note: "Verified Iron Bands of Bilarro in the browser, including its apostrophe and rest reset."},
  {id: "playtest-touch-04", number: 4, area: "Playtest", title: "Render map images without an added link", status: "done", view: "chat", check: "Run !map and verify its map image appears without an extra link beneath it. Links included by the alias still render."},
  {id: "playtest-touch-05", number: 5, area: "Playtest", title: "Zoom and pan full-screen embed images", status: "done", view: "chat", check: "Run !embed with -image and open the picture. Zoom and pan in both directions, close the viewer, then swipe both sidebars open and closed.", note: "Checked mouse and keyboard controls in Chrome. Simulated touch gestures in a 390 px viewport preserved both sidebar states while panning."},
];

const workspaceFollowup = [
  {id: "workspace-01", number: 1, area: "Playtest", title: "Rename servers and channels", status: "done", view: "chat", check: "Rename a server and a channel. Confirm the same initiative, transcript, and saved encounter links remain available."},
  {id: "workspace-02", number: 2, area: "Automations", title: "Keep export on the automation toolbar", status: "done", view: "automations", check: "Check search and library controls at desktop and mobile widths."},
  {id: "workspace-03", number: 3, area: "Automations", title: "Standardize attack list descriptions", status: "done", view: "automations", check: "Check that attack previews use a signed modifier followed by ‘to hit’."},
  {id: "workspace-04", number: 4, area: "Characters", title: "Rename the starter players", status: "done", view: "characters", check: "Open a fresh workspace, then test migration of the prior starter names and a custom name."},
  {id: "workspace-05", number: 5, area: "Parity", title: "Show what each partial command lacks", status: "done", check: "Open Command coverage, filter to Partial, and check the missing behavior shown for every command."},
  {id: "workspace-06", number: 6, area: "Foundation", title: "Show the simulator version in the header", status: "done", check: "Check that the version is visible beside the site title on desktop and mobile."},
  {id: "workspace-07", number: 7, area: "Playtest", title: "Swipe mobile panels in and out", status: "done", view: "chat", check: "Swipe inward from either edge and outward on the open panel. Check that vertical scrolling continues to work."},
  {id: "workspace-08", number: 8, area: "Playtest", title: "Make the mobile encounter inspector visible", status: "done", view: "chat", check: "Tap Show inspector on a phone-width layout and verify that the right panel opens with readable content.", note: "The inspector opened to 288 pixels in the 360-pixel browser viewport."},
  {id: "workspace-09", number: 9, area: "Characters", title: "Give each character one player owner", status: "done", view: "characters", check: "Assign two sheets to one player, switch their active sheet, and verify another player cannot use either sheet without a transfer."},
  {id: "workspace-10", number: 10, area: "Foundation", title: "Start the Avrae engine in the background", status: "done", check: "Open Settings directly in a new tab. Confirm the local engine becomes ready without opening Playtest or sending a message."},
  {id: "workspace-11", number: 11, area: "Foundation", title: "Choose a light or dark theme", status: "done", view: "settings", check: "Confirm Dark is the default. Switch to Light, reload, and verify the workflow editor uses the same theme."},
  {id: "workspace-12", number: 12, area: "Automations", title: "Include compendium actions with no install arguments", status: "done", view: "automations", check: "Search for the ER attack compendium. Check that imported defaults are selectable and that setup and dependencies are shown in Details.", note: "82 actions from 63 archived entries passed Avrae validation. Acid and Bag of Ball Bearings ran from locally assigned records."},
];

const parityFollowup = [
  {id: "parity-01", number: 1, area: "Playtest", title: "Send private initiative lists", status: "done", view: "chat", check: "Run !i list private as encounter DM and as another player. Check that the results reach each player’s local DM.", note: "Browser and native checks confirmed private delivery. Hidden stats remained restricted after reload."},
  {id: "parity-02", number: 2, area: "Playtest", title: "Manage local conversations", status: "done", view: "chat", check: "Clear a transcript without resetting initiative. Confirm channel and server deletion remove their own state while preserving saved scenarios.", note: "Checked transcript clearing, saved replay baselines, failed cleanup recovery, and persisted runtime cleanup for a deleted server."},
  {id: "parity-03", number: 3, area: "Automations", title: "Keep Tome scroll on selection", status: "done", view: "tome", check: "Scroll through the Tome, then select a spell. The list and page stay in place."},
  {id: "parity-04", number: 4, area: "Playtest", title: "Recall the sent command with Ctrl+Z", status: "done", view: "chat", check: "Send a command and press Ctrl+Z in the empty composer. Edit text and verify that Ctrl+Z still undoes the edit."},
  {id: "parity-05", number: 5, area: "Scenarios", title: "Edit one replay step inline", status: "done", view: "scenarios", check: "Click a command, edit it in place, and save. Then open Edit commands to reorder or edit the sequence."},
  {id: "parity-06", number: 6, area: "Automations", title: "Remove zero floors from damage rolls", status: "done", view: "automations", check: "Inspect bundled and migrated damage formulas. Offensive dice rolls omit the zero floor. Healing formulas retain their floor.", note: "Updated 41 bundled damage nodes and preserved the existing healing expressions. Fixed numeric guards still protect attacks whose damage amount is not a dice roll."},
  {id: "parity-07", number: 7, area: "Automations", title: "Use annotated list text and full description nodes", status: "done", view: "automations", check: "Open an annotated list override and compare the same action on two active characters. Open the workflow to see the full rules text.", note: "Bundled actions and spells were updated. Existing edited records keep their authored descriptions. The editor fills missing overrides when saving an action."},
  {id: "parity-08", number: 8, area: "Automations", title: "Show spell automation coverage", status: "done", view: "tome", check: "Check the Implemented, Partial, and Reference tags beside the names in the Tome."},
  {id: "parity-09", number: 9, area: "Automations", title: "Make the workflow root non-selectable", status: "done", view: "automations", check: "The tree’s root label has no inspector. The action and spell metadata remain editable."},
  {id: "parity-10", number: 10, area: "Automations", title: "Normalize each targets to all", status: "done", view: "automations", check: "Import an old Target node with each, including inside a granted action. Edit and export it to confirm all is used."},
  {id: "parity-11", number: 11, area: "Foundation", title: "Close Workspace when clicking outside", status: "done", check: "Open the Workspace menu, then click outside or press Escape."},
  {id: "parity-12", number: 12, area: "Playtest", title: "Offer three distinct density settings", status: "done", view: "settings", check: "Compare control sizes in Compact, Standard, and Comfortable. Reload a workspace created before the rename.", note: "The new Compact is denser. Browsers retain their previous spacing under the new names."},
  {id: "parity-13", number: 13, area: "Characters", title: "Select the player on the character sheet", status: "done", view: "characters", check: "Switch between the two starter players and check the Active badge and Playtest persona."},
  {id: "parity-14", number: 14, area: "Parity", title: "Verify move and skipround against Avrae", status: "done", view: "chat", check: "Compare native turn selection, round advancement, output, and effect timing for the two previously unverified commands.", note: "Both commands passed against the pinned Avrae callbacks in CPython and WebAssembly, including controlled combatant selection, dynamic initiative, and dead-monster removal."},
  {id: "parity-15", number: 15, area: "Playtest", title: "Follow the result of a numbered choice", status: "done", view: "chat", check: "Scroll up, then type a choice number. The finished result appears at the bottom. Settings controls keep their existing view."},
  {id: "parity-16", number: 16, area: "Parity", title: "Close remaining command parity gaps", status: "active", view: "chat", check: "Use Command coverage to see the remaining in-scope behavior for each path.", note: "Open work includes Character write-back, server settings permissions, 2014 homebrew catalog selection, and matching and interaction behavior in Playtest."},
  {id: "parity-17", number: 17, area: "Foundation", title: "Identify the next simulator features", status: "done", check: "Review the proposed priorities in Design decisions."},
];

const catalogFollowup = [
  {id: "catalog-01", number: 1, area: "Automations", title: "Compact catalog columns", status: "done", view: "automations", check: "Check Level, Casting time, and Activation widths with short and long content."},
  {id: "catalog-02", number: 2, area: "Automations", title: "Limit spell descriptions to two lines", status: "done", view: "tome", check: "Check a long spell description in the table and view its full text in Details."},
  {id: "catalog-03", number: 3, area: "Automations", title: "Serve the workflow editor locally", status: "done", view: "automations", check: "Load both workflow editors and confirm the editor and its assets are bundled with the simulator."},
  {id: "catalog-04", number: 4, area: "Automations", title: "Widen editor text areas", status: "done", view: "automations", check: "Check the width of the node inspector and source fields."},
  {id: "catalog-05", number: 5, area: "Automations", title: "Use concise Avrae AnnotatedStrings", status: "done", view: "automations", check: "Check the placeholder example and rendered hit and damage modifiers in the action list."},
  {id: "catalog-06", number: 6, area: "Automations", title: "Keep the automation toolbar on one line", status: "done", view: "automations", check: "Verify that export fits alongside search and record controls."},
  {id: "catalog-07", number: 7, area: "Automations", title: "Add description text nodes to samples", status: "done", view: "tome", check: "Inspect the sample action, spell, and granted action. Run the scenario and verify their descriptions and mechanics."},
  {id: "catalog-08", number: 8, area: "Scenarios", title: "Edit replay commands in place", status: "done", view: "scenarios", check: "Edit a built-in encounter, save it, and confirm the original record ID and updated commands."},
  {id: "catalog-09", number: 9, area: "Playtest", title: "Cycle through command history", status: "done", view: "chat", check: "Send two commands. Press Up repeatedly to recall both, then send again and confirm the first Up recalls the last command."},
  {id: "catalog-10", number: 10, area: "Playtest", title: "Render nested Markdown", status: "done", view: "chat", check: "Check bold text and a value with both strikethrough and bold formatting."},
  {id: "catalog-11", number: 11, area: "Parity", title: "Select ambiguous targets, spells, and items", status: "done", view: "chat", check: "Use a chooser button to finish the original command, then confirm the selected result and cancellation behavior.", note: "Covers combatants, spells, actions, and the eight starter items. The command resumes with its original options and die rolls."},
  {id: "catalog-12", number: 12, area: "Parity", title: "Bundle SRD defaults and Unarmed Strike", status: "done", view: "chat", check: "Look up a local spell, add an SRD monster, and check that every combatant has an Unarmed Strike action.", note: "SRD 5.1 supplies 319 monsters, 319 spells, and 50 action records. Forty spells have built-in automation, including cases requiring manual resolution. Use !monster, !spell, or !i madd to access the catalog."},
  {id: "catalog-13", number: 13, area: "Characters", title: "Support !g status, death saves, and coins", status: "done", view: "chat", check: "Run all three command groups and verify display and resource updates."},
  {id: "catalog-14", number: 14, area: "Scripts", title: "List and create scripts from chat", status: "done", view: "scripts", check: "List and create a personal alias and snippet and their server-scoped counterparts. Verify persistence and visibility."},
  {id: "catalog-15", number: 15, area: "Parity", title: "Support all !i opt flags", status: "done", view: "chat", check: "Check the pinned native options and changes to hidden state, defenses, grouping, name, controller, and initiative."},
];

const previousFollowup = [
  {id: "followup-01", number: 1, area: "Characters", title: "Delete a character", status: "done", view: "characters", check: "Confirm deletion and check that no persona retains the deleted sheet as its active character.", note: "DOM check verified Cancel, roster removal, persona unlinking, and library retention."},
  {id: "followup-02", number: 2, area: "Automations", title: "Apply the Presti's Place editor design", status: "done", view: "automations", check: "Edit an action and a spell using the shared tree and property editor. Compare the layout and controls with Presti's Place.", note: "Both embedded editors loaded in the browser. A spell effect changed from 5 to 6 temporary HP in the selected-step inspector and saved through simulator validation."},
  {id: "followup-03", number: 3, area: "Automations", title: "Show sortable action and spell metadata", status: "done", view: "automations", check: "Sort the tables by name, action or casting type, and rendered List Display Override. Check a record with an override against Avrae's action-list formatter.", note: "The browser displayed sortable columns and native Avrae preview text. The action formatter also covers computed List Display Overrides."},
  {id: "followup-04", number: 4, area: "Playtest", title: "Fix repeated dice rolls", status: "done", view: "chat", check: "Run !rr 3 1d6 and !rrr 3 1d20 12. Verify the rolls, totals, and DC summary.", note: "Pinned adapter checks compared scripted !rr and !rrr totals, advantage, and DC output."},
  {id: "followup-05", number: 5, area: "Parity", title: "Add command-specific help and source coverage", status: "done", view: "chat", check: "Open !help cc and help for a subcommand and an unavailable command. Compare the coverage section with the full pinned registry, including hidden and generated paths.", note: "Pinned adapter checks opened help by alias, subcommand, and unavailable topic. The inventory matched all 272 paths registered by the offline Disnake bot."},
  {id: "followup-06", number: 6, area: "Playtest", title: "Edit !csettings using simulated controls", status: "done", view: "chat", check: "Open the setting chooser, select a value, change a toggle, and confirm !csettings still shows both changes.", note: "Browser checks changed the reroll setting via dropdown and applied the Jade accent in Cosmetic Settings."},
  {id: "followup-07", number: 7, area: "Playtest", title: "Add adjustable Playtest density", status: "done", view: "settings", check: "Switch density in Settings, return to Playtest, and verify the chosen size survives reload.", note: "DOM check selected Comfortable, saved it, and reopened Settings with the same selection."},
  {id: "followup-08", number: 8, area: "Scenarios", title: "Edit saved replay commands", status: "done", view: "scenarios", check: "Edit a saved command, insert another, delete a row, and check the compact list and replay order.", note: "DOM check edited and removed a saved step, added a new command, and verified the saved dice faces and order."},
  {id: "followup-09", number: 9, area: "Foundation", title: "Make the tracker read-only", status: "done", check: "The tracker displays the checked-in statuses and notes. Search, filters, and detail expansion remain available.", note: "Previous browser-local notes and status overrides are ignored here and can remain in existing backups."},
  {id: "followup-10", number: 10, area: "Characters", title: "Add embed accent presets", status: "done", view: "characters", check: "Apply a preset and then a custom RGB color. Confirm the character's embed uses the chosen accent.", note: "DOM check saved both a named preset and an independent custom RGB value."},
  {id: "followup-11", number: 11, area: "Playtest", title: "Put persona and character controls inline", status: "done", view: "chat", check: "Confirm inline labels and separate plus buttons for personas and characters.", note: "Browser checks confirmed inline labels and both plus buttons. The character button opened creation and assigned the resulting sheet to Aster Player."},
  {id: "followup-12", number: 12, area: "Playtest", title: "Rename starter servers", status: "done", view: "chat", check: "The sample servers end in Server in both fresh and existing default workspaces.", note: "Workspace migration renamed original starter records and preserved a custom server name."},
  {id: "followup-13", number: 13, area: "Playtest", title: "Contain long channel names and collapse sidebars", status: "done", view: "chat", check: "Use a long channel name without widening the page. Collapse and reopen each side independently.", note: "A long channel name was ellipsized and both sidebars collapsed and reopened independently."},
  {id: "followup-14", number: 14, area: "Playtest", title: "Use three rectangular panels", status: "done", view: "chat", check: "Confirm square panel corners across navigation, transcript, and inspector.", note: "All three main Playtest panels had square corners in the browser preview."},
  {id: "followup-15", number: 15, area: "Scenarios", title: "Pace scenario replay", status: "done", view: "scenarios", check: "Replay once instantly and once with a delay. Verify replies still appear in their recorded order.", note: "Replay check verified two ordered commands with the configured 250 ms pause."},
  {id: "followup-16", number: 16, area: "Automations", title: "Describe the starter action and spell", status: "done", view: "automations", check: "Open the default action and spell and confirm that each description explains its effects.", note: "Starter descriptions describe damage, healing, and the ward. Workspace migration leaves user-edited descriptions alone."},
  {id: "followup-17", number: 17, area: "Parity", title: "Support !i madd with SRD monsters", status: "done", view: "chat", check: "Add a version-pinned SRD monster catalog. Resolve a name and create a monster combatant with the source statblock and native initiative options.", note: "Native monster addition now uses the bundled SRD 5.1 catalog."},
  {id: "followup-18", number: 18, area: "Playtest", title: "Scroll each Playtest panel independently", status: "done", view: "chat", check: "Fill the channel list, transcript, and inspector and confirm panel-level scrolling while the page remains fixed.", note: "Browser checks confirmed that the Playtest page stayed fixed and each panel had its own scroll container."},
  {id: "followup-19", number: 19, area: "Foundation", title: "Reduce header and control heights", status: "done", view: "chat", check: "Verify the global header and Playtest controls reclaim usable space at normal and compact density.", note: "The desktop header measured under 48 pixels in the browser preview."},
  {id: "followup-20", number: 20, area: "Playtest", title: "Show Avrae's long-rest embed", status: "done", view: "chat", check: "Rest with missing hit points, spells, and resettable counters. Check the normal embed and the abbreviated -h display.", note: "Pinned adapter checks verified the native rest title, HP and slot deltas, reset counters, and the abbreviated -h output."},
];

const tasks = [
  {id: "foundation-runtime", area: "Foundation", title: "Run the upstream engine in a browser", status: "done", view: "chat", check: "The standalone Chromium prototype ran a native attack, cast, turn change, and granted action with zero HTTP requests."},
  {id: "foundation-layout", area: "Foundation", title: "Choose a workspace layout", status: "done", check: "The workbench pairs a chat runner and live inspector with dedicated editing tabs."},
  {id: "foundation-storage", area: "Foundation", title: "Save workspace data locally", status: "review", check: "Reload after editing and confirm the records are still present. Export a backup, then import it into a fresh workspace.", note: "The saved alias and its diagnostic DM survived a browser reload. Full workspace backup restoration remains to be verified."},
  {id: "foundation-host", area: "Foundation", title: "Publish the simulator", status: "done", check: "Open the deployed site. Confirm authoring and chat use local state and make no requests to Avrae services.", note: "The initial preview passed and the private site was deployed."},
  {id: "character-edit", area: "Characters", title: "Create and customize characters", status: "done", view: "characters", check: "Create a character, edit its stats and resources, duplicate it, and restore spent resources.", note: "Passed the character editor DOM smoke test."},
  {id: "character-assign", area: "Characters", title: "Assign actions, spells, and a persona", status: "done", view: "characters", check: "Link an action and spell, select the character in Playtest, then use both by name.", note: "The browser test assigned an imported action and spell to Aster and ran both commands."},
  {id: "character-import", area: "Characters", title: "Import and export character JSON", status: "review", view: "characters", check: "Import a local character record, inspect the mapped fields, and round-trip a fixture through export.", note: "A raw upstream character JSON fixture passed the import test."},
  {id: "character-fields", area: "Characters", title: "Expand character sheet format coverage", status: "planned", view: "characters", check: "Round-trip all supported source-specific metadata and improve editing for fields that currently need JSON."},
  {id: "script-editor", area: "Scripts", title: "Edit aliases, snippets, and gvars", status: "review", view: "scripts", check: "Create and edit each script type, validate an editable gvar UUID, and confirm changes are available to the local runner.", note: "A newly saved alias ran in Playtest and its diagnostic reached the active persona's DM."},
  {id: "script-scope", area: "Scripts", title: "Resolve local scopes and imports", status: "review", view: "scripts", check: "Check user- and server-scoped script behavior, alias argument expansion, and native Draconic using imports."},
  {id: "script-map", area: "Scripts", title: "Bundle and exercise MapLib", status: "done", view: "scripts", check: "Run the packaged map alias against local initiative, then confirm that the resulting OTFBM image renders.", note: "MapLib 8.4.36 includes seven aliases. Check partial marker and effect names, then reload to verify saved scripts."},
  {id: "chat-context", area: "Playtest", title: "Switch servers, channels, and DMs", status: "done", view: "chat", check: "Switch between isolated initiative channels, test server variable scope, and inspect a diagnostic DM.", note: "Browser checks verified separate replay and restore channels, diagnostic DMs, and a !svar key scoped to Campaign Lab."},
  {id: "chat-inspect", area: "Playtest", title: "Inspect and edit combatants during a turn", status: "done", view: "chat", check: "Open the encounter inspector and edit a live combatant.", note: "Changed Sentinel from 17 to 14 HP in the browser inspector."},
  {id: "chat-response", area: "Playtest", title: "Show native replies and interaction state", status: "review", view: "chat", check: "Compare embed data and command order with the native runner. Exercise prompt choices and granted controls where supported."},
  {id: "action-edit", area: "Automations", title: "Edit and share standalone actions", status: "done", view: "automations", check: "Import a standalone action, assign and run it, then reimport identical content and check its assignment.", note: "Browser-tested YAML import and execution for 4 temporary HP. Reimport kept one entry and its character assignment."},
  {id: "spell-edit", area: "Automations", title: "Build the spell tome", status: "done", view: "tome", check: "Import Dashboard spell JSON, assign and cast it, and verify slot consumption and deduplication.", note: "Aster cast the imported Dashboard spell for 5 temporary HP and spent a slot. Reimport kept one entry and its assignment."},
  {id: "automation-graph", area: "Automations", title: "Extend the guided automation editor", status: "planned", view: "automations", check: "Expand form coverage for uncommon nodes and confirm properties are preserved when switching to source view.", note: "The current guided editor covers common effect trees and exposes raw source for other fields."},
  {id: "scenario-save", area: "Scenarios", title: "Save and restore initiative snapshots", status: "done", view: "scenarios", check: "Capture a live encounter and restore its saved state in a new channel.", note: "Browser preview restored a saved checkpoint into a dedicated channel."},
  {id: "scenario-replay", area: "Scenarios", title: "Replay an encounter", status: "done", view: "scenarios", check: "Replay from a known starting point using scripted or recorded dice. Confirm command order and outcome.", note: "The nine-command Mending Spark replay took Sentinel to 9 HP, then healed to 17, spent one slot, and consumed the ward for 3 temporary HP."},
  {id: "parity-spell", area: "Parity", title: "Compare Prayer of Mending with the native runner", status: "done", view: "chat", check: "Compare cast and granted follow-up across WebAssembly and the native runner, including healing, slot use, ward transfer, and ordered replies.", note: "The previously delivered Dashboard fixture matched native CPython and the packaged WebAssembly adapter on embeds, HP, effects, actions, and slots for five heals at level 3 and six at level 4. Overlapping wards that grant the same action name still need numbered selection."},
  {id: "parity-context", area: "Parity", title: "Expand command and integration coverage", status: "planned", view: "chat", check: "Maintain command-level parity fixtures for csettings, servsettings, svars, aliases, DMs, permission cases, and initiative workflows.", note: "Selected settings and commands are available. Full upstream command coverage remains open."},
  {id: "parity-mobile", area: "Parity", title: "Verify long sessions and mobile browsers", status: "planned", check: "Run replay and editing workflows on larger encounters, mobile Chromium, and Safari. Record load and storage behavior."},
];

const designChoices = [
  {
    title: "Chat-only simulator",
    benefit: "Fast to learn and keeps the conversation in view.",
    cost: "Long character sheets and automation trees compete with the transcript. Assignments are hard to compare.",
  },
  {
    title: "Editor-first dashboard",
    benefit: "Spacious editing and a clear view of reference data.",
    cost: "Playtesting becomes a trip out of the editor. Command history and live state are easier to lose.",
  },
  {
    title: "Tabbed workbench",
    benefit: "Dedicated editing space with a Playtest tab that retains chat history, initiative, and a live inspector.",
    cost: "Changing tabs adds a step. Links from records to Playtest and from combatants to character sheets keep that step short.",
    selected: true,
  },
];

function node(tag, className, content) {
  const item = document.createElement(tag);
  if (className) item.className = className;
  if (content !== undefined) item.textContent = content;
  return item;
}

function options(select, choices) {
  for (const [value, label] of choices) {
    const option = node("option", "", label);
    option.value = value;
    select.append(option);
  }
}

function field(label, control) {
  const wrapper = node("label", "form-field tracker-filter");
  wrapper.append(node("span", "", label), control);
  return wrapper;
}

function renderDesign() {
  const section = node("section", "tracker-design");
  section.append(node("h2", "", "Design decisions"));
  const cards = node("div", "tracker-design-grid");
  for (const design of designChoices) {
    const card = node("article", `panel tracker-design-card${design.selected ? " selected" : ""}`);
    if (design.selected) card.append(node("p", "tracker-selected", "Selected"));
    card.append(node("h3", "", design.title), node("p", "", design.benefit), node("p", "muted", design.cost));
    cards.append(card);
  }
  section.append(cards);

  const architecture = node("article", "panel tracker-architecture");
  architecture.append(
    node("h3", "", "How the workbench fits together"),
    node("p", "", "Editors update local workspace records. Playtest passes commands and context to the WebAssembly Avrae worker. The worker returns replies and encounter state for the transcript and inspector. Scenarios retain a starting state and ordered commands for replay."),
    node("p", "muted", "The simulator uses local characters and scripts. Discord, Avrae, and sheet-provider servers are outside the runtime. The browser loads explicit embed images from their source URLs.")
  );
  section.append(architecture);
  const next = node("article", "panel tracker-architecture");
  const milestones = node("ol");
  for (const [title, description] of [
    ["Replay assertions", "Let a scenario assert final HP, slots, effect names, initiative order, or embed text. Show the first failing step with expected and actual values."],
    ["Command-level state changes", "Show which dice, targets, resources, and effects changed for a selected transcript message. Use the same view to compare a replay with its recording."],
    ["Local spell tomes", "Extend personal and server tomes with collection-level editing permissions."],
    ["Permission and interaction playtests", "Compare settings permissions, confirmation, and encounter ownership across two servers and a replay."],
  ]) {
    const item = node("li");
    item.append(node("strong", "", title), node("p", "muted", description));
    milestones.append(item);
  }
  next.append(node("h3", "", "Suggested next milestones"), milestones);
  section.append(next);
  const credits = node("article", "panel tracker-architecture");
  const source = node("a", "", "System Reference Document 5.1");
  source.href = "https://dnd.wizards.com/resources/systems-reference-document";
  const license = node("a", "", "Creative Commons Attribution 4.0 International");
  license.href = "https://creativecommons.org/licenses/by/4.0/legalcode";
  const transcript = node("a", "", "CC SRD 5.1 Markdown transcription");
  transcript.href = "https://github.com/palikhov/cc-srd5-1/tree/8319aa1c032f8f4c38321a6aeff118e90cdc66bd";
  const attribution = node("p", "");
  attribution.append("This work includes material taken from the System Reference Document 5.1 (“SRD 5.1”) by Wizards of the Coast LLC. The SRD 5.1 is licensed under the Creative Commons Attribution 4.0 International License.");
  const derivative = node("p", "muted");
  derivative.append("English text adapted from Garrett Guillotte’s ", transcript, ", also CC BY 4.0. The simulator bundles stat blocks and descriptions in JSON and provides local automation for supported mechanics.");
  const references = node("p", "");
  references.append(source, " · ", license);
  credits.append(node("h3", "", "SRD content credits"), attribution, derivative, references);
  section.append(credits);
  return section;
}

const views = {
  chat: "Playtest", characters: "Characters", scripts: "Scripts", players: "Players",
  automations: "Automations", tome: "Spell Tome", scenarios: "Scenarios", settings: "Settings",
};

function badge(value, labels = statuses) {
  return node("span", `tracker-status status-${value}`, labels.find(([key]) => key === value)?.[1] ?? value);
}

function renderTask(task, app) {
  const item = node("details", "tracker-task");
  const heading = node("summary", "tracker-task-heading");
  const title = task.number ? `${task.number}. ${task.title}` : task.title;
  heading.append(node("span", "tracker-task-title", title), badge(task.status));
  const body = node("div", "tracker-task-body");
  body.append(node("h4", "", "Acceptance check"), node("p", "muted", task.check));
  if (task.note) body.append(node("p", "tracker-task-note", task.note));
  if (views[task.view]) {
    const open = node("button", "button", `Open ${views[task.view]}`);
    open.type = "button";
    open.addEventListener("click", () => app.navigate(task.view));
    const controls = node("div", "tracker-actions");
    controls.append(open);
    body.append(controls);
  }
  item.append(heading, body);
  return item;
}

function renderDelivery(app) {
  const section = node("section", "tracker-work");
  const summary = node("div", "tracker-summary");
  const filterbar = node("div", "toolbar tracker-filters tracker-delivery-filters");
  const search = node("input");
  search.type = "search";
  search.placeholder = "Search tasks";
  const scope = node("select");
  options(scope, [["latest", "Latest requests"], ["project", "Earlier work"], ["all", "All tasks"]]);
  const area = node("select");
  options(area, [["", "All workstreams"], ...Object.keys(workstreams).map(name => [name, name])]);
  const status = node("select");
  options(status, [["", "All statuses"], ...statuses]);
  filterbar.append(field("Search", search), field("Scope", scope), field("Workstream", area), field("Status", status));

  const board = node("div", "tracker-board");
  board.setAttribute("aria-label", "Workstreams");
  const result = node("p", "muted tracker-result");
  result.setAttribute("aria-live", "polite");

  function refresh() {
    const query = search.value.trim().toLowerCase();
    const earlier = [...touchFollowup, ...workspaceFollowup, ...parityFollowup, ...catalogFollowup, ...previousFollowup, ...tasks];
    const scoped = scope.value === "latest" ? followup : scope.value === "project" ? earlier : [...followup, ...earlier];
    const visible = scoped.filter(task =>
      (!area.value || task.area === area.value) &&
      (!status.value || task.status === status.value) &&
      (!query || [task.number, task.title, task.area, task.check, task.note].join(" ").toLowerCase().includes(query))
    );
    const verified = visible.filter(task => task.status === "done").length;
    summary.replaceChildren();
    for (const [number, label] of [[visible.length, "Matching tasks"], [verified, "Verified"], [visible.length - verified, "Open"]]) {
      const card = node("div", "panel tracker-summary-card");
      card.append(node("strong", "", String(number)), node("span", "muted", label));
      summary.append(card);
    }
    board.replaceChildren();
    result.textContent = `${visible.length} ${visible.length === 1 ? "task" : "tasks"} shown`;
    for (const [name, description] of Object.entries(workstreams)) {
      const matches = visible.filter(task => task.area === name);
      if (!matches.length) continue;
      const group = node("section", "panel tracker-workstream");
      const title = node("header", "tracker-group-heading");
      title.append(node("h3", "", name), node("p", "muted", description));
      group.append(title, ...matches.map(task => renderTask(task, app)));
      board.append(group);
    }
    if (!visible.length) board.append(node("p", "panel tracker-no-results", "No tasks match your filters."));
  }
  search.addEventListener("input", refresh);
  for (const filter of [scope, area, status]) filter.addEventListener("change", refresh);
  refresh();

  section.append(node("h2", "", "Delivery checklist"), summary, filterbar, result, board);
  return section;
}

const commandStatuses = [
  ["implemented", "Implemented"],
  ["partial", "Partial"],
  ["missing", "Unavailable"],
  ["out_of_scope", "Out of scope"],
];

const commandKinds = [
  ["prefix", "Text command"],
  ["slash", "Slash command"],
  ["user", "User menu"],
  ["message", "Message menu"],
];

function invocationPrefix(kind) {
  if (kind === "prefix") return "!";
  if (kind === "slash") return "/";
  return "";
}

function commandSource(commit, record) {
  const link = node("a", "tracker-source", "Source");
  link.href = `https://github.com/avrae/avrae/blob/${commit}/${record.source}#L${record.line}`;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.setAttribute("aria-label", `View ${record.path} source`);
  return link;
}

function spellings(record) {
  const group = node("details", "tracker-command-spellings");
  const prefix = invocationPrefix(record.kind);
  const qualified = record.invocations.filter(form => form !== record.path);
  if (!qualified.length && !record.localInvocations?.length) return null;
  group.append(node("summary", "", "Command spellings"));
  const list = node("ul", "tracker-spelling-list");
  const local = new Set(record.localInvocations ?? []);
  for (const form of [record.path, ...qualified]) {
    const line = node("li");
    line.append(node("code", "", prefix + form));
    if (local.has(form)) line.append(node("small", "tracker-local-spelling", "Local"));
    list.append(line);
  }
  group.append(list);
  return group;
}

function commandRow(record, commit) {
  const prefix = invocationPrefix(record.kind);
  const row = node("tr");
  const name = node("th", "tracker-command-name");
  name.scope = "row";
  name.append(node("code", "", prefix + record.path));
  if (record.hidden) name.append(node("small", "muted", "Hidden upstream"));
  const variants = spellings(record);
  if (variants) name.append(variants);
  const mode = node("td", "tracker-command-kind");
  mode.append(node("span", "", commandKinds.find(([value]) => value === record.kind)?.[1] ?? record.kind),
              node("small", "muted", record.area));
  const coverage = node("td", "tracker-command-status");
  coverage.append(badge(record.status, commandStatuses));
  const detail = node("td", "tracker-command-details");
  detail.append(node("p", "", record.note));
  if (record.gaps) {
    const gaps = node("p", "tracker-command-gaps");
    gaps.append(node("strong", "", "Missing in the simulator"), node("span", "", record.gaps));
    detail.append(gaps);
  }
  if (record.summary) detail.append(node("small", "muted", record.summary));
  detail.append(commandSource(commit, record));
  row.append(name, mode, coverage, detail);
  return row;
}

function buildCoverage(section, inventory) {
  const {commands, commit, modules} = inventory;
  const prefixCount = commands.filter(command => command.kind === "prefix").length;
  const slashCount = commands.filter(command => command.kind === "slash").length;
  const otherCount = commands.length - prefixCount - slashCount;
  const counts = Object.fromEntries(commandStatuses.map(([status]) => [status, 0]));
  for (const command of commands) counts[command.status]++;
  const description = node("p", "muted tracker-coverage-summary",
    `${commandStatuses.map(([status, label]) => `${counts[status]} ${label.toLowerCase()}`).join(" · ")}. ` +
    `${prefixCount} text paths, ${slashCount} slash paths, ${otherCount} context-menu paths. ` +
    `Derived from all ${modules.length} startup cogs at Avrae ${commit.slice(0, 8)}, including hidden entries and dynamically registered script-management commands.`);
  const note = node("p", "muted tracker-coverage-note",
    "Coverage uses the 2014 rules. External sheet imports and refreshes, D&D Beyond, Workshop, 5.5e, external bestiaries, Natural Language Training, message deletion, command file uploads, reply references, inline rolling, random character and name generation, and !help DM delivery or -here are out of scope. Characters is the sheet source and Playtest changes to those sheets must save back to Characters. Scripts stores local aliases, snippets, and gvars.");
  const legend = node("p", "muted tracker-coverage-note",
    "Implemented means all in-scope command behavior has a local equivalent. Partial lists the remaining gaps. Unavailable indicates an in-scope command with no local chat route.");

  const search = node("input");
  search.type = "search";
  search.placeholder = "Search command, alias, or missing behavior";
  const status = node("select");
  options(status, [["", "All coverage"], ...commandStatuses]);
  const kind = node("select");
  options(kind, [["", "All command types"], ...commandKinds.filter(([value]) => commands.some(record => record.kind === value))]);
  const area = node("select");
  options(area, [["", "All categories"], ...[...new Set(commands.map(record => record.area))].sort().map(name => [name, name])]);
  const filters = node("div", "toolbar tracker-filters tracker-delivery-filters");
  filters.append(field("Search commands", search), field("Coverage", status), field("Type", kind), field("Category", area));

  const table = node("table", "tracker-coverage-table");
  table.setAttribute("aria-label", "Upstream Avrae command coverage");
  const head = node("thead");
  const headings = node("tr");
  for (const name of ["Command", "Type and category", "Coverage", "Details"]) {
    const heading = node("th", "", name);
    heading.scope = "col";
    headings.append(heading);
  }
  head.append(headings);
  const body = node("tbody");
  table.append(head, body);
  const scroll = node("div", "panel tracker-coverage-scroll");
  scroll.tabIndex = 0;
  scroll.setAttribute("aria-label", "Scrollable command list");
  scroll.append(table);
  const result = node("p", "muted tracker-result");
  result.setAttribute("aria-live", "polite");

  function refresh() {
    const query = search.value.toLowerCase().trim().replace(/^[!/]/, "");
    const filtered = commands.filter(record =>
      (!status.value || record.status === status.value) &&
      (!kind.value || record.kind === kind.value) &&
      (!area.value || record.area === area.value) &&
      (!query || [...record.invocations, record.summary, record.note, record.gaps, record.area].join(" ").toLowerCase().includes(query))
    );
    result.textContent = `${filtered.length} of ${commands.length} paths shown`;
    body.replaceChildren(...filtered.map(record => commandRow(record, commit)));
    if (!filtered.length) {
      const empty = node("td", "tracker-no-results muted", "No commands match your filters.");
      empty.colSpan = headings.children.length;
      const row = node("tr");
      row.append(empty);
      body.append(row);
    }
    scroll.scrollTop = 0;
  }

  search.addEventListener("input", refresh);
  for (const filter of [status, kind, area]) filter.addEventListener("change", refresh);
  section.append(description, note, legend, filters, result, scroll);
  refresh();
}

async function renderCoverage(section) {
  const status = node("p", "muted", "Loading command inventory…");
  section.append(node("h2", "", "Avrae command coverage"), status);
  try {
    const response = await fetch(new URL("../fixtures/command-coverage.json", import.meta.url));
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const inventory = await response.json();
    if (!Array.isArray(inventory.commands) || !Array.isArray(inventory.modules)) throw new Error("Invalid inventory");
    status.remove();
    buildCoverage(section, inventory);
  } catch {
    status.textContent = "The command inventory could not load. Reload the tracker to try again.";
  }
}

export function renderTracker(root, app) {
  const page = node("div", "tracker");
  const intro = node("header", "section-heading tracker-intro");
  intro.append(
    node("h1", "", "Project tracker"),
    node("p", "muted", "See verified changes, open work, and coverage against the pinned Avrae source.")
  );

  const subnav = node("div", "toolbar tracker-subnav");
  subnav.setAttribute("aria-label", "Tracker sections");
  const sections = [
    ["delivery", "Delivery checklist", () => renderDelivery(app)],
    ["coverage", "Command coverage", () => {
      const section = node("section", "tracker-work");
      renderCoverage(section);
      return section;
    }],
    ["design", "Design decisions", renderDesign],
  ];
  const content = node("div", "tracker-content");
  const rendered = new Map();
  const buttons = new Map();

  function show(key) {
    const entry = sections.find(([section]) => section === key) ?? sections[0];
    if (!rendered.has(entry[0])) rendered.set(entry[0], entry[2]());
    content.replaceChildren(rendered.get(entry[0]));
    for (const [id, button] of buttons) {
      button.classList.toggle("primary", id === entry[0]);
      button.setAttribute("aria-pressed", String(id === entry[0]));
    }
  }

  for (const [key, label] of sections) {
    const button = node("button", "button", label);
    button.type = "button";
    button.addEventListener("click", () => show(key));
    buttons.set(key, button);
    subnav.append(button);
  }
  page.append(intro, subnav, content);
  root.replaceChildren(page);
  show();
}
