import {showcaseRoom, showcaseServerId} from "./showcase-rooms.js";
import {initialWorkspace, normalizeWorkspace, storage, upgradeAutomationNodes, upgradeLegacyGvars, WorkspaceConflict} from "./store.js";
import {installAttackCompendium, installSRD} from "./srd-catalog.js";
import {bindToast} from "./toast.js";

const outlet = document.querySelector("#view");
const status = document.querySelector("#runtime-status");
const notices = document.querySelector("#notices");
const routes = {
  chat: () => import("./chat.js").then(module => module.renderChat),
  players: () => import("./players.js").then(module => module.renderPlayers),
  characters: () => import("./characters.js").then(module => module.renderCharacters),
  scripts: () => import("./scripts.js").then(module => module.renderScripts),
  automations: () => import("./automations.js").then(module => module.renderAutomations),
  tome: () => import("./automations.js").then(module => module.renderTome),
  scenarios: () => import("./scenarios.js").then(module => module.renderScenarios),
  tracker: () => import("./tracker.js").then(module => module.renderTracker),
  settings: () => import("./preferences.js").then(module => module.renderPreferences),
};

function notice(message, tone) {
  const row = document.createElement("div");
  row.className = "notice";
  if (tone) row.dataset.tone = tone;
  row.textContent = String(message);
  notices.append(row);
  bindToast(row);
}

function applyTheme(theme) {
  const light = theme === "light";
  document.documentElement.dataset.theme = light ? "light" : "dark";
  document.querySelector('meta[name="theme-color"]').content = light ? "#f8f7fc" : "#151824";
}

export function downloadJSON(value, name) {
  downloadBackup(JSON.stringify(value, null, 2), name);
}

function downloadBackup(contents, name) {
  const href = URL.createObjectURL(new Blob([contents], {type: "application/json"}));
  const link = Object.assign(document.createElement("a"), {download: name, href});
  link.click();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}

function restoreDialog() {
  const dialog = document.createElement("dialog");
  dialog.innerHTML = '<form method="dialog"><h2>Restore workspace backup?</h2><p class="muted">This replaces the current browser workspace, including encounter and chat history.</p><div class="toolbar"><button value="cancel" autofocus>Cancel</button><button class="primary" value="restore">Restore backup</button></div></form>';
  document.body.append(dialog);
  return new Promise(resolve => {
    dialog.addEventListener("close", () => {
      resolve(dialog.returnValue === "restore");
      dialog.remove();
    }, {once: true});
    dialog.showModal();
  });
}

let disk, state, recovery;
try {
  disk = await storage();
  const stored = await disk.read();
  try {
    state = stored === undefined ? initialWorkspace()
      : normalizeWorkspace(typeof stored === "string" ? JSON.parse(stored) : stored);
  } catch (error) {
    recovery = {error, stored};
  }
} catch (error) {
  recovery = {error};
}
// Keep the warning and recovery actions available, even if a later toast replaces a save error.
function saveFailure(error, fallback) {
  if (!(error instanceof WorkspaceConflict)) {
    notice(fallback + error.message, "error");
    return;
  }
  if (document.querySelector("#workspace-conflict")) return;
  const row = document.createElement("div");
  row.id = "workspace-conflict";
  row.className = "notice";
  row.dataset.tone = "error";
  row.setAttribute("role", "alert");
  row.innerHTML = '<p>Another tab saved a newer workspace. Changes in this tab are not being saved.</p><div class="toolbar"><button>Download this tab’s data</button><button class="primary">Reload latest</button></div>';
  const [download, reload] = row.querySelectorAll("button");
  download.onclick = () => exportButton.click();
  reload.onclick = () => location.reload();
  notices.append(row);
}

let pendingWrite = Promise.resolve();
let enginePromise;
let routeRevision = 0;
const app = {
  state,
  params: {},
  view: "",
  id: () => crypto.randomUUID(),
  notify: notice,
  applyTheme,
  downloadJSON,
  refreshScripts() {
    if (this.view === "scripts") outlet.firstElementChild?.dispatchEvent(new Event("scripts-changed"));
  },
  save() {
    const staged = structuredClone(this.state);
    pendingWrite = pendingWrite.catch(() => {}).then(() => disk.write(staged));
    pendingWrite.catch(error => saveFailure(error, "Local save failed. "));
    return pendingWrite;
  },
  async getEngine() {
    if (!enginePromise) {
      status.parentElement.dataset.engineState = "starting";
      status.textContent = "Starting Avrae…";
      enginePromise = import("../engine/client.js")
        .then(module => module.createEngine({runtime: state.avraeRuntime}))
        .then(engine => {
          status.parentElement.dataset.engineState = "ready";
          status.textContent = "Local engine ready";
          return engine;
        }).catch(error => {
          status.parentElement.dataset.engineState = "unavailable";
          status.textContent = "Engine unavailable";
          enginePromise = undefined;
          throw error;
        });
    }
    return enginePromise;
  },
  async purgePlaytest(scope) {
    const engine = await this.getEngine();
    const {runtime} = await engine.purgePlaytest(scope);
    this.state.avraeRuntime = runtime;
  },
  href(view, params = {}) {
    const script = view === "scripts" && typeof params.scriptId === "string" && params.scriptId;
    return script ? `#scripts?${new URLSearchParams({script})}` : `#${view}`;
  },
  syncShowcaseRoute(room) {
    if (!room && !location.hash.startsWith("#chat?showcase=")) return;
    const href = room ? "#chat?showcase=" + room.name : "#chat";
    if (location.hash !== href) history.replaceState(null, "", href);
  },
  navigate(view, params = {}) {
    if (!Object.hasOwn(routes, view)) view = "chat";
    const href = this.href(view, params);
    if (location.hash !== href) history.pushState(null, "", href);
    return render(view, params);
  },
};

async function render(view, params = {}) {
  if (recovery) return;
  if (!Object.hasOwn(routes, view)) view = "chat";
  const revision = ++routeRevision;
  app.params = params;
  app.view = view;
  outlet.dataset.view = view;
  document.body.dataset.workbenchView = view;
  for (const tab of document.querySelectorAll(".app-header [data-view]")) {
    if (tab.dataset.view === view) tab.setAttribute("aria-current", "page");
    else tab.removeAttribute("aria-current");
  }
  const section = document.createElement("div");
  section.className = "view-content";
  try {
    const viewRender = await routes[view]();
    if (revision !== routeRevision) return;
    outlet.replaceChildren(section);
    await viewRender(section, app);
  } catch (error) {
    if (revision !== routeRevision) return;
    const message = document.createElement("p");
    message.className = "empty";
    message.textContent = `This view could not open. ${error.message}`;
    outlet.replaceChildren(message);
    console.error(error);
  }
}

function readRoute() {
  const [view, query] = location.hash.slice(1).split("?", 2);
  if (view === "chat" && query) {
    const name = new URLSearchParams(query).get("showcase");
    const room = name && showcaseRoom("showcase-" + name);
    if (room) return ["chat", {serverId: showcaseServerId, channelId: room.id}];
  }
  const params = view === "scripts" && query ? {scriptId: new URLSearchParams(query).get("script")} : {};
  return [Object.hasOwn(routes, view) ? view : "chat", params];
}
window.addEventListener("popstate", () => render(...readRoute()));
document.querySelector(".skip").addEventListener("click", event => {
  event.preventDefault();
  outlet.focus();
});
for (const link of document.querySelectorAll(".app-header [data-view], .brand")) {
  link.addEventListener("click", event => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    app.navigate(link.dataset.view || "chat");
  });
}

const menu = document.querySelector(".workspace-menu");
document.addEventListener("click", event => {
  if (menu.open && !menu.contains(event.target)) menu.open = false;
});
document.addEventListener("focusin", event => {
  if (menu.open && !menu.contains(event.target)) menu.open = false;
});
document.addEventListener("keydown", event => {
  if (menu.open && event.key === "Escape") {
    menu.open = false;
    menu.querySelector("summary").focus();
  }
});
const exportButton = document.querySelector("#export-workspace");
exportButton.onclick = () => {
  if (recovery) {
    const {stored} = recovery;
    downloadBackup(typeof stored === "string" ? stored : JSON.stringify(stored, null, 2), "avrae-recovery.json");
  } else downloadJSON(state, "avrae-simulator-workspace.json");
  menu.open = false;
};
const backup = document.querySelector("#workspace-file");
document.querySelector("#import-workspace").onclick = () => backup.click();
backup.onchange = async () => {
  const file = backup.files[0];
  backup.value = "";
  if (!file) return;
  try {
    const workspace = normalizeWorkspace(JSON.parse(await file.text()));
    if (!await restoreDialog()) return;
    upgradeLegacyGvars(workspace);
    await pendingWrite.catch(() => {});
    if (!disk) throw new Error("Reopen your workspace before restoring a backup.");
    await disk.write(workspace);
    location.reload();
  } catch (error) {
    saveFailure(error, "Backup was not restored. ");
  } finally {
    menu.open = false;
  }
};

async function installBundledScripts() {
  if (state.installedPacks.maplib) return;
  try {
    const response = await fetch(new URL("../fixtures/map-pack.json", import.meta.url));
    if (!response.ok) return;
    const pack = await response.json();
    if (!Array.isArray(pack.scripts)) return;
    const owner = state.users[0]?.id;
    const ident = script => script.kind === "gvar" ? String(script.address).toLowerCase() : `${script.kind}:${String(script.name).toLowerCase()}`;
    const existing = new Set(state.scripts.map(ident));
    for (const item of pack.scripts) {
      if (!existing.has(ident(item))) {
        state.scripts.push({...item, id: item.id || app.id(),
          ownerId: item.builtIn ? item.ownerId : item.ownerId ?? (item.scope === "user" ? owner : undefined)});
        existing.add(ident(item));
      }
    }
    state.installedPacks.maplib = pack.version || true;
    await app.save();
    app.refreshScripts();
  } catch (error) {
    console.info("Bundled map scripts were not installed.", error.message);
  }
}

if (recovery) {
  // Keep navigation and background installers away from an unreadable workspace.
  document.querySelector(".app-header").hidden = true;
  outlet.innerHTML = `<section class="form-stack" role="alert">
    <h1>Couldn’t open your workspace</h1><p></p>
    <p>Your saved data is unchanged. Retry opening it or restore a backup.</p>
    <div class="toolbar"><button class="primary">Retry</button></div></section>`;
  outlet.querySelector("p").textContent = recovery.error.message;
  outlet.querySelector("button").onclick = () => location.reload();
  exportButton.hidden = recovery.stored === undefined;
  exportButton.textContent = "Download saved data";
  outlet.querySelector(".toolbar").append(exportButton, document.querySelector("#import-workspace"), backup);
} else {
  const upgradedGvars = upgradeLegacyGvars(state);
  applyTheme(state.preferences.theme);
  app.getEngine().catch(error => console.info("Local engine warmup failed.", error.message));
  let catalogInstalled = false;
  try {
    catalogInstalled = await installSRD(state);
  } catch (error) {
    notice(`Bundled SRD catalog could not load. ${error.message}`, "error");
  }
  try {
    catalogInstalled = await installAttackCompendium(state) || catalogInstalled;
  } catch (error) {
    notice(`Bundled attack compendium could not load. ${error.message}`, "error");
  }
  const upgradedNodes = state.installedPacks.srd51Catalog === 3 && upgradeAutomationNodes(state);
  if (catalogInstalled || upgradedNodes || upgradedGvars) await app.save().catch(() => {});
  render(...readRoute());
  installBundledScripts();
}
