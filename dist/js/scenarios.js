import {replaySettingsMenus, settingsMenuKey, validSettingsMenus} from "./scenario-settings-controls.js";
import {resolveEffectControl, validEffectControl} from "./scenario-effect-controls.js";
import {chatContext, ensureChat} from "./chat.js";
import {activeCharacter, scenarioCharacterBindings} from "./character-ownership.js";

const commandLimit = 16384;
const replayDelays = [[0, "Instant"], [250, "250 ms"], [750, "750 ms"], [1500, "1.5 seconds"], [2500, "2.5 seconds"]];

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function button(text, action, className) {
  const node = element("button", text, className);
  node.type = "button";
  node.onclick = action;
  return node;
}

function slug(text) {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 45) || "scenario";
}

function captureLabel(record) {
  if (record.builtIn) return "Built-in";
  if (record.createdAt) return new Intl.DateTimeFormat(undefined, {dateStyle: "medium"}).format(new Date(record.createdAt));
  return "Imported";
}

function validCommand(step) {
  return step && typeof step.text === "string" && step.text.trim().length > 0 && Array.from(step.text).length <= commandLimit
    && (step.componentId == null || typeof step.componentId === "string")
    && (step.settingsMenus === undefined || validSettingsMenus(step.settingsMenus))
    && (step.settingsMenuSource === undefined || step.settingsMenuSource === true && settingsMenuKey(step.componentId))
    && (step.privateChoice === undefined || step.privateChoice === true && step.componentId?.startsWith("choose:"))
    && (step.effectControl === undefined || step.componentId?.startsWith("ie:") && validEffectControl(step.effectControl))
    && (step.currentDice === undefined || step.currentDice === true)
    && (step.faces == null || Array.isArray(step.faces) && step.faces.every(face => Number.isSafeInteger(face) && face >= 0))
    && (step.values == null || Array.isArray(step.values) && step.values.every(value => typeof value === "string"));
}

function readFaces(value) {
  const text = value.trim();
  if (!text) return undefined;
  if (text === "[]") return [];
  const items = text.split(/(?:\s*,\s*|\s+)/);
  if (items.some(item => !/^\d+$/.test(item) || !Number.isSafeInteger(Number(item)))) {
    throw new Error("Enter dice faces as whole numbers, such as 16, 4.");
  }
  return items.map(Number);
}

function replayComponents(session) {
  const fromCombat = (session.state?.combatants ?? []).flatMap(combatant => combatant.components ?? []);
  const fromMessages = (session.events ?? []).flatMap(event => event.components ?? [])
    .flatMap(component => component.components ?? [component]);
  const components = new Map();
  for (const component of [...fromMessages, ...fromCombat]) {
    const id = component.id ?? component.custom_id;
    if (id) components.set(id, {...component, id});
  }
  return [...components.values()].filter(component => !component.disabled);
}

function replayControl(session, command, settingsMenus) {
  if (command.componentId.startsWith("ie:")) return resolveEffectControl(session.state, command);
  const components = replayComponents(session);
  if (settingsMenuKey(command.componentId)) return settingsMenus.resolve(components, command.componentId, command.settingsMenuSource);
  const exact = components.find(item => item.id === command.componentId);
  if (exact) return exact;
  if (command.componentId.startsWith("choose:")) {
    return components.findLast(item => item.id.startsWith("choose:") && item.label === command.text) ?? null;
  }
  const matches = components.filter(item => item.label === command.text);
  return matches.length === 1 ? matches[0] : null;
}

function replayPrivateChoice(chat, origin, command) {
  if (!command.componentId?.startsWith("choose:")) return null;
  const dm = chat.session(`dm:${origin.userId}`);
  const card = dm.events.findLast(event => event.selectionOrigin?.channelId === origin.channelId
    && event.selectionOrigin?.serverId === origin.serverId && event.components?.length);
  if (!card) return null;
  const matches = card.components.filter(control => control.id?.startsWith("choose:") && !control.disabled
    && control.label === command.text);
  return matches.length === 1 ? {card, control: matches[0]} : null;
}

// A recorded channel override can conceal both a server and a global sheet.
// Seed each persona once so a replayed !char unset reveals the original fallback.
export function seedReplayBindings(state, session, commands) {
  const seen = new Set();
  for (const {context} of commands) {
    const id = context?.userId;
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const saved = context.characterBindings;
    if (!saved || (saved.channel ?? saved.server ?? saved.global) !== context.characterId) continue;
    const owned = value => state.characters.some(sheet => sheet.id === value && sheet.ownerId === id) ? value : null;
    if (context.characterId && !owned(context.characterId)) continue;
    (session.activeCharacters ??= Object.create(null))[id] = owned(saved.global);
    (session.scopedCharacters ??= Object.create(null))[id] = {server: owned(saved.server), channel: owned(saved.channel)};
  }
}

export function renderScenarios(root, app) {
  const chat = ensureChat(app);
  const state = app.state;
  const params = app.params ?? {};
  let selected = params.recordId || state.scenarios[0]?.id;
  let busy = false;
  let closeInline;

  function replayPlayer(step) {
    return state.users.find(user => user.id === step.context?.userId)
      ?? state.users.find(user => user.id === state.selection.userId) ?? state.users[0];
  }

  function replayCharacter(step, index, player) {
    const character = state.characters.find(item => item.id === step.context?.characterId);
    if (!character) return activeCharacter(state, player.id)?.id;
    if (character.ownerId !== player.id) {
      throw new Error(`Command ${index + 1}. Assign ${character.name} to ${player.name}, or choose a different character for this step.`);
    }
    return character.id;
  }

  function draw() {
    closeInline?.(false);
    const title = element("div", undefined, "section-heading scenario-heading");
    const heading = element("div");
    heading.append(element("h1", "Scenarios"), element("p", "Capture an encounter or replay its commands in a fresh channel.", "muted"));
    const tools = element("div", undefined, "toolbar");
    const choice = element("input");
    choice.type = "file";
    choice.accept = "application/json,.json";
    choice.hidden = true;
    choice.onchange = () => {
      if (choice.files[0]) importScenario(choice.files[0]);
      choice.value = "";
    };
    tools.append(button("Import JSON", () => choice.click()), button("Capture encounter", openCapture, "primary"), choice);
    title.append(heading, tools);

    const layout = element("div", undefined, "scenario-layout");
    const list = element("aside", undefined, "panel scenario-list");
    list.append(element("h2", "Encounter library"));
    if (!state.scenarios.length) list.append(element("p", "No scenarios saved.", "empty"));
    for (const record of state.scenarios) {
      const row = button(record.name, () => {
        selected = record.id;
        draw();
      }, "scenario-row");
      row.setAttribute("aria-pressed", String(selected === record.id));
      row.append(element("small", `${captureLabel(record)} · ${record.commands?.length ?? 0} commands`, "muted"));
      list.append(row);
    }
    const detail = element("section", undefined, "panel scenario-detail");
    const record = state.scenarios.find(item => item.id === selected);
    if (!record) detail.append(element("p", "Select an encounter.", "empty"));
    else {
      const top = element("header");
      const name = element("div");
      name.append(element("span", captureLabel(record), "eyebrow"), element("h2", record.name));
      if (record.description) name.append(element("p", record.description, "muted"));
      const actions = element("div", undefined, "toolbar");
      if (record.commands?.length) {
        const delay = choiceInput(replayDelays);
        const preferred = state.preferences?.scenarioReplayDelayMs;
        delay.value = String(replayDelays.some(([value]) => value === preferred) ? preferred : 0);
        delay.onchange = () => {
          (state.preferences ??= {}).scenarioReplayDelayMs = Number(delay.value);
          app.save();
        };
        const timing = field("Replay delay", delay);
        timing.classList.add("scenario-delay");
        actions.append(timing, button("Replay commands", () => openReplay(record, true, Number(delay.value)), "primary"));
      }
      if (record.snapshot) actions.append(button("Load saved state", () => openReplay(record, false)));
      actions.append(button("Edit commands", () => openCommandEditor(record)));
      actions.append(button("Export JSON", () => app.downloadJSON({kind: "avrae-scenario", version: 1, scenario: record}, `${slug(record.name)}.json`)));
      if (!record.builtIn) actions.append(button("Delete", () => remove(record), "danger"));
      top.append(name, actions);
      detail.append(top);
      if (record.snapshot) detail.append(element("p", "The checkpoint preserves combatants, turn order, effects, and local encounter metadata.", "scenario-note"));
      if (record.commands?.length) {
        const note = record.start
          ? "Replay starts from the recorded checkpoint. Recorded die faces are reused."
          : "Replay starts in an empty channel. Recorded die faces are reused when available.";
        const startsWithoutCombat = record.start?.combat === null;
        const startNote = startsWithoutCombat ?
          "Replay starts with an empty encounter. Recorded die faces are reused when available." : note;
        const catalogNote = record.start?.tomeState ? " The copy restores personal and server tome selections." : "";
        const settingsNote = record.start?.serverSettings ? " Saved server settings apply only to the replay copy." : "";
        detail.append(element("p", startNote + catalogNote + settingsNote + " If the dice do not match, replay stops at that command.", "scenario-note"));
        const steps = element("ol", undefined, "scenario-steps");
        for (const [index, step] of record.commands.entries()) {
          const li = element("li");
          const row = button(undefined, () => openInlineEditor(record, index, li, row), "scenario-step");
          row.setAttribute("aria-expanded", "false");
          row.title = `Edit command ${index + 1}`;
          showStep(row, step);
          li.append(row);
          steps.append(li);
        }
        detail.append(steps);
      }
    }
    layout.append(list, detail);
    root.replaceChildren(title, layout);
    root.querySelectorAll("button:not(.scenario-row), select").forEach(control => { control.disabled = busy; });
  }

  function showStep(row, step) {
    const speaker = state.users.find(user => user.id === step.context?.userId)?.name ?? "Current persona";
    const description = element("code", step.text);
    if (step.componentId && step.values?.length) description.append(element("span", ` · ${step.values.join(", ")}`));
    row.replaceChildren(element("span", speaker, "muted scenario-step-speaker"), description);
    if (step.faces?.length) row.append(element("small", `Dice ${step.faces.join(", ")}`, "muted"));
  }

  function draftStep(step) {
    return {command: structuredClone(step), facesText: Array.isArray(step.faces) ? step.faces.join(", ") || "[]" : ""};
  }

  function stepFields(item, index) {
    const {command} = item;
    const entry = element("textarea");
    entry.value = command.text;
    entry.rows = 1;
    entry.maxLength = commandLimit * 2; // A Unicode code point may use two UTF-16 code units.
    entry.required = !command.componentId;
    entry.readOnly = Boolean(command.componentId);
    entry.oninput = () => { command.text = entry.value; };
    const line = field(command.componentId ? `Interaction ${index + 1}` : `Command ${index + 1}`, entry);
    const extras = element("div", undefined, "scenario-editor-fields");
    const persona = choiceInput([["", "Current persona"], ...state.users.map(user => [user.id, user.name])], command.context?.userId);
    const sheet = element("select");
    function updateSheets() {
      const player = replayPlayer(command);
      const owned = state.characters.filter(character => character.ownerId === player?.id);
      const options = choiceInput([["", "Persona’s active character"], ...owned.map(character => [character.id, character.name])], command.context?.characterId);
      const selected = options.value;
      sheet.replaceChildren(...options.childNodes);
      sheet.value = selected;
    }
    updateSheets();
    persona.onchange = () => {
      (command.context ??= {}).userId = persona.value || undefined;
      const selectedCharacter = state.characters.find(character => character.id === command.context.characterId);
      if (selectedCharacter?.ownerId !== replayPlayer(command)?.id) delete command.context.characterId;
      updateSheets();
    };
    sheet.onchange = () => { (command.context ??= {}).characterId = sheet.value || undefined; };
    const dice = element("input");
    dice.placeholder = "Roll normally";
    dice.value = item.facesText;
    dice.oninput = () => { item.facesText = dice.value; };
    extras.append(field("Persona", persona), field("Character", sheet), field("Dice faces", dice));
    return {line, extras, entry, persona};
  }

  function readStep({command, facesText}, index) {
    let faces;
    try { faces = readFaces(facesText); }
    catch (error) { throw new Error(`Command ${index + 1}. ${error.message}`); }
    const entry = {...command, text: command.text.trim(), faces};
    if (Array.isArray(faces) && JSON.stringify(faces) !== JSON.stringify(command.faces)) entry.currentDice = true;
    else if (faces === undefined) delete entry.currentDice;
    if (Array.from(entry.text).length > commandLimit) throw new Error(`Command ${index + 1} exceeds 16,384 characters.`);
    if (!validCommand(entry)) throw new Error(`Enter a command on row ${index + 1}.`);
    const player = replayPlayer(entry);
    if (player) replayCharacter(entry, index, player);
    return entry;
  }

  function openInlineEditor(record, index, container, trigger) {
    if (busy) return;
    const alreadyOpen = trigger.getAttribute("aria-expanded") === "true";
    closeInline?.(false);
    if (alreadyOpen) return;
    const item = draftStep(record.commands[index]);
    const {line, extras, entry, persona} = stepFields(item, index);
    const form = element("form", undefined, "scenario-inline-editor");
    form.setAttribute("aria-label", `Edit command ${index + 1}`);
    const error = element("p", undefined, "scenario-edit-error");
    error.setAttribute("role", "alert");
    error.hidden = true;
    const actions = element("div", undefined, "toolbar");
    const save = element("button", "Save command", "primary");
    const cancel = button("Cancel", () => closeInline(true));
    actions.append(cancel, save);
    form.append(line, extras, error, actions);
    trigger.setAttribute("aria-expanded", "true");
    container.append(form);
    closeInline = (restoreFocus = true) => {
      trigger.setAttribute("aria-expanded", "false");
      form.remove();
      closeInline = undefined;
      if (restoreFocus) trigger.focus({preventScroll: true});
    };
    const close = closeInline;
    form.addEventListener("keydown", event => {
      if (event.key === "Escape" && !save.disabled) {
        event.preventDefault();
        close();
      }
    });
    form.onsubmit = async event => {
      event.preventDefault();
      error.hidden = true;
      save.disabled = cancel.disabled = true;
      const previous = record.commands[index];
      try {
        const step = readStep(item, index);
        record.commands[index] = step;
        await app.save();
        showStep(trigger, step);
        if (closeInline === close) close();
        app.notify("Command saved.");
      } catch (reason) {
        record.commands[index] = previous;
        error.textContent = reason.message;
        error.hidden = false;
      } finally {
        save.disabled = cancel.disabled = false;
      }
    };
    (entry.readOnly ? persona : entry).focus({preventScroll: true});
  }

  function openCommandEditor(record) {
    if (busy) return;
    closeInline?.(false);
    const draft = (record.commands ?? []).map(draftStep);
    const dialog = element("dialog", undefined, "scenario-command-editor");
    const title = element("h2", "Edit saved commands");
    title.id = "scenario-command-title";
    dialog.setAttribute("aria-labelledby", title.id);
    const form = element("form", undefined, "scenario-form");
    const list = element("ol", undefined, "scenario-editor-rows");
    const add = button("Add command", () => {
      draft.push({command: {text: ""}, facesText: ""});
      renderRows();
      list.lastElementChild.querySelector("textarea").focus();
    });
    const error = element("p", undefined, "scenario-edit-error");
    error.setAttribute("role", "alert");
    error.hidden = true;
    const save = element("button", "Save commands", "primary");
    const actions = element("div", undefined, "toolbar scenario-editor-actions");
    actions.append(add, button("Cancel", () => dialog.close()), save);

    function renderRows() {
      list.replaceChildren();
      if (!draft.length) {
        list.append(element("li", "No commands saved.", "muted scenario-editor-empty"));
        return;
      }
      for (const [index, item] of draft.entries()) {
        const {command} = item;
        const row = element("li", undefined, "scenario-editor-row");
        const {line, extras} = stepFields(item, index);
        const controls = element("div", undefined, "scenario-editor-controls");
        const move = (direction, text) => {
          const control = button(text, () => {
            const destination = index + direction;
            [draft[index], draft[destination]] = [draft[destination], draft[index]];
            renderRows();
            list.children[destination].querySelector("textarea").focus();
          });
          control.disabled = index + direction < 0 || index + direction >= draft.length;
          control.setAttribute("aria-label", `${text} (command ${index + 1})`);
          return control;
        };
        const removeStep = button("Remove", () => {
          draft.splice(index, 1);
          renderRows();
          (list.children[Math.min(index, draft.length - 1)]?.querySelector("textarea") ?? add).focus();
        }, "danger");
        removeStep.setAttribute("aria-label", `Remove command ${index + 1}`);
        if (command.componentId) controls.append(button("Replace with command", () => {
          delete command.componentId;
          delete command.privateChoice;
          delete command.effectControl;
          delete command.settingsMenus;
          delete command.settingsMenuSource;
          delete command.values;
          delete command.currentDice;
          command.text = "";
          item.facesText = "";
          renderRows();
          list.children[index].querySelector("textarea").focus();
        }));
        controls.append(move(-1, "Move up"), move(1, "Move down"), removeStep);
        row.append(line, extras, controls);
        list.append(row);
      }
    }

    form.append(title);
    form.append(list, error, actions);
    dialog.append(form);
    root.append(dialog);
    dialog.addEventListener("close", () => dialog.remove(), {once: true});
    form.onsubmit = async event => {
      event.preventDefault();
      error.hidden = true;
      save.disabled = true;
      const previous = state.scenarios;
      try {
        const commands = draft.map(readStep);
        if (!commands.length && !record.snapshot) throw new Error("Keep a command to replay or capture an encounter checkpoint.");
        const edited = {...record, commands};
        state.scenarios = previous.map(item => item.id === record.id ? edited : item);
        await app.save();
        selected = edited.id;
        dialog.close();
        draw();
        app.notify("Commands saved.");
      } catch (reason) {
        state.scenarios = previous;
        error.textContent = reason.message;
        error.hidden = false;
      } finally {
        save.disabled = false;
      }
    };
    renderRows();
    dialog.showModal();
  }

  async function importScenario(file) {
    try {
      const payload = JSON.parse(await file.text());
      const record = payload.scenario;
      if (payload.kind !== "avrae-scenario" || payload.version !== 1 || typeof record?.name !== "string"
        || !record.name.trim() || !Array.isArray(record.commands) || !record.commands.every(validCommand)
        || !(record.snapshot || record.commands.length) || record.snapshot && typeof record.snapshot !== "object"
        || record.start && typeof record.start !== "object") {
        throw new Error("Choose a scenario JSON exported from the workbench.");
      }
      const imported = {...record, id: app.id(), builtIn: false};
      state.scenarios.push(imported);
      selected = imported.id;
      await app.save();
      draw();
      app.notify("Scenario imported.");
    } catch (error) {
      app.notify(error.message, "error");
    }
  }

  function openCapture() {
    if (busy) return;
    const sourceChannels = state.channels.filter(channel => state.servers.some(server => server.id === channel.serverId));
    if (!sourceChannels.length) return app.notify("Create a server channel first.", "error");
    const dialog = element("dialog");
    const form = element("form", undefined, "scenario-form");
    form.append(element("h2", "Capture encounter"));
    const source = element("select");
    for (const channel of sourceChannels) {
      const server = state.servers.find(item => item.id === channel.serverId);
      const option = element("option", `${server.name} / #${channel.name}`);
      option.value = channel.id;
      source.append(option);
    }
    source.value = [params.channelId, state.selection.channelId].find(id => sourceChannels.some(channel => channel.id === id)) ?? sourceChannels[0].id;
    const input = element("input");
    input.required = true;
    input.maxLength = 80;
    input.placeholder = "Encounter name";
    const description = element("textarea");
    description.rows = 2;
    description.maxLength = 600;
    const include = element("input");
    include.type = "checkbox";
    include.checked = true;
    const includeRow = element("label", undefined, "scenario-check");
    includeRow.append(include, element("span", "Keep commands for replay"));
    const submit = element("button", "Save scenario", "primary");
    const actions = element("div", undefined, "toolbar");
    actions.append(button("Cancel", () => dialog.close()), submit);
    form.append(field("Name", input), field("Channel", source), field("Description", description), includeRow, actions);
    dialog.append(form);
    root.append(dialog);
    dialog.addEventListener("close", () => dialog.remove(), {once: true});
    form.onsubmit = async event => {
      event.preventDefault();
      const name = input.value.trim();
      if (!name) return;
      submit.disabled = true;
      try {
        const channel = sourceChannels.find(item => item.id === source.value);
        const context = chatContext(app, {...state.selection, serverId: channel.serverId, channelId: channel.id});
        const result = await chat.snapshot(context);
        const commands = include.checked ? chat.recording(channel.id).filter(validCommand) : [];
        if (!result.state?.active && !result.state?.combatants?.length && !commands.length) {
          throw new Error("Start initiative or run a command in that channel before capturing it.");
        }
        const scenario = {id: app.id(), name, description: description.value.trim(), createdAt: new Date().toISOString(),
          serverId: channel.serverId, snapshot: result.state?.active || result.state?.combatants?.length ? result.snapshot : null,
          start: chat.session(channel.id).replayStart ?? null, commands: structuredClone(commands)};
        state.scenarios.unshift(scenario);
        selected = scenario.id;
        await app.save();
        dialog.close();
        draw();
        app.notify("Scenario saved.");
      } catch (error) {
        app.notify(error.message, "error");
      } finally {
        submit.disabled = false;
      }
    };
    dialog.showModal();
    input.focus();
  }

  async function openReplay(record, replay, delayMs = 0) {
    if (busy) return;
    if (app.scenarioReplayChannelId) return app.notify("Wait for the scenario replay to finish.");
    if (!state.servers.length || !state.users.length) return app.notify("Create a server and persona first.", "error");
    const actors = replay ? record.commands.map(replayPlayer) : [];
    if (replay) {
      try {
        record.commands.forEach((command, index) => replayCharacter(command, index, actors[index]));
      } catch (error) {
        return app.notify(error.message, "error");
      }
    }
    busy = true;
    draw();
    const server = state.servers.find(item => item.id === record.serverId)
      ?? state.servers.find(item => item.id === state.selection.serverId) ?? state.servers[0];
    const traceName = slug(record.name);
    const occupied = new Set(state.channels.filter(item => item.serverId === server.id).map(item => item.name));
    let channelName = `${traceName}-${replay ? "replay" : "load"}`;
    for (let index = 2; occupied.has(channelName); index++) channelName = `${traceName}-${replay ? "replay" : "load"}-${index}`;
    const channel = {id: app.id(), name: channelName, serverId: server.id};
    channel.characterScope = channel.id;
    state.channels.push(channel);
    if (replay) seedReplayBindings(state, chat.session(channel.id), record.commands);
    const user = state.users.find(item => item.id === state.selection.userId) ?? state.users[0];
    chat.select({serverId: server.id, channelId: channel.id, userId: user.id});
    const context = chat.context();
    if (replay) app.scenarioReplayChannelId = channel.id;
    try {
      const start = replay ? record.start : record.snapshot;
      if (start) await chat.restore(start, {context, clearEvents: true});
      await app.save();
      await app.navigate("chat");
      if (replay) {
        const settingsMenus = replaySettingsMenus(record.commands);
        for (const [index, command] of record.commands.entries()) {
          if (index && delayMs) await new Promise(resolve => setTimeout(resolve, delayMs));
          const actor = actors[index];
          const fallback = replayCharacter(command, index, actor);
          const characterBindings = scenarioCharacterBindings(state, actor.id, chat.session(channel.id), fallback);
          const activeSheet = command.context?.characterId ? fallback
            : characterBindings.channel ?? characterBindings.server ?? characterBindings.global;
          const options = {
            context: {...context, userId: actor.id, userName: actor.name, characterId: activeSheet, characterBindings},
            faces: command.faces, currentDice: command.currentDice,
            replay: true,
          };
          let result;
          if (command.componentId?.startsWith("tc:")) {
            throw new Error(`Replay stopped at command ${index + 1}: character copy invitations require a live channel. Edit the saved commands to replay without that invitation.`);
          }
          if (command.componentId) {
            const control = command.privateChoice ? null : replayControl(chat.session(channel.id), command, settingsMenus);
            const pick = control ? null : replayPrivateChoice(chat, options.context, command);
            if (!control && !pick) throw new Error(`Replay stopped at command ${index + 1}: could not uniquely find the “${command.text}” control.`);
            const where = pick ? {
              context: {...options.context, serverId: null, channelId: `dm:${actor.id}`, channelName: "Avrae"},
              selectionCard: pick.card.id, selectionReplayOrigin: options.context,
            } : {};
            result = await chat.interact(control?.id ?? pick.control.id, {...options, ...where, text: command.text, values: command.values});
          } else {
            result = await chat.send(command.text, options);
          }
          if (result?.replayStop) {
            throw new Error(`Replay stopped at command ${index + 1}: ${result.replayStop} Edit the saved commands before retrying.`);
          }
          if (result?.diceMismatch) {
            throw new Error(`Replay stopped at command ${index + 1}: ${result.diceMismatch}`);
          }
          settingsMenus.add(command, result);
          if (!result || record.builtIn && result.ok === false) throw new Error(`Replay stopped at ${command.text}. Check the transcript.`);
        }
      }
      app.notify(replay ? "Replay completed." : "Encounter restored.");
    } catch (error) {
      app.notify(`Encounter could not finish. ${error.message}`, "error");
    } finally {
      if (app.scenarioReplayChannelId === channel.id) delete app.scenarioReplayChannelId;
      busy = false;
      if (root.isConnected) draw();
    }
  }

  async function remove(record) {
    if (!window.confirm(`Delete the saved scenario “${record.name}”?`)) return;
    state.scenarios = state.scenarios.filter(item => item.id !== record.id);
    selected = state.scenarios[0]?.id;
    await app.save();
    draw();
  }

  draw();
  if (params.action === "save") openCapture();
}

function field(name, input) {
  const label = element("label", undefined, "form-field");
  label.append(element("span", name), input);
  return label;
}

function choiceInput(entries, value) {
  const input = element("select");
  for (const [id, name] of entries) {
    const option = element("option", name);
    option.value = String(id);
    input.append(option);
  }
  if (value && !entries.some(([id]) => id === value)) {
    const option = element("option", "Unavailable in this workspace");
    option.value = value;
    input.append(option);
  }
  if (value != null) input.value = String(value);
  return input;
}
