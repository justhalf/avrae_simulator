const version = "8.4.36";

function newer(candidate, installed) {
  return candidate.localeCompare(installed, "en", {numeric: true}) > 0;
}

function key(script) {
  return script.kind === "gvar" ? String(script.address).trim().toLowerCase() :
    `${script.kind}:${String(script.name).trim().toLowerCase()}`;
}

async function unchanged(local, item) {
  if (!local.builtIn || local.modified || local.name !== item.name || local.scope !== item.scope ||
      local.ownerId || local.serverId || key(local) !== key(item) || !local.sourceSHA256) return false;
  // Chat commands can change code without setting the Scripts editor's modified flag.
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(local.code));
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("") === local.sourceSHA256;
}

export async function installMapLib(workspace) {
  // Older backups may only record that the pack was installed.
  const saved = workspace.installedPacks.maplib;
  const installed = saved === true ? "0" : saved;
  if (installed && !newer(version, installed)) return false;
  const response = await fetch(new URL(`../fixtures/map-pack.json?v=${version}`, import.meta.url));
  if (!response.ok) throw new Error("Cannot open map-pack.json.");
  const pack = await response.json();
  if (pack.version !== version || !Array.isArray(pack.scripts) || !pack.scripts.length ||
      !pack.scripts.every(item => item.builtIn && item.id === "maplib-builtin-" + item.name &&
        typeof item.code === "string" && item.sourceSHA256)) throw new Error("Invalid MapLib bundle.");

  const scripts = [...workspace.scripts];
  const existing = new Set(scripts.map(key));
  for (const item of pack.scripts) {
    const index = scripts.findIndex(script => script.id === item.id);
    if (index >= 0) {
      const local = scripts[index];
      if (await unchanged(local, item)) {
        scripts[index] = {...local, code: item.code, collection: item.collection, sourceSHA256: item.sourceSHA256};
      }
      continue;
    }
    // On upgrades, add only new entries. A missing older script may have been deleted.
    if (installed && !(item.introducedIn && newer(item.introducedIn, installed))) continue;
    if (existing.has(key(item))) continue;
    scripts.push(item);
    existing.add(key(item));
  }
  workspace.scripts = scripts;
  workspace.installedPacks.maplib = version;
  return true;
}
