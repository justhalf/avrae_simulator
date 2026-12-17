// Bind clicks to the card-producing step, not to a different card with the same label.
const menuPattern = /^(?:cs|ss):[a-z0-9-]{1,64}$/i;

export function settingsMenuKey(id) {
  const key = typeof id === "string" && id.split(":").slice(0, 2).join(":");
  return menuPattern.test(key) ? key : null;
}

export function validSettingsMenus(value) {
  return Array.isArray(value) && value.length <= 30
    && value.every(key => typeof key === "string" && menuPattern.test(key))
    && new Set(value).size === value.length;
}

export function openedSettingsMenus(reply) {
  const keys = [];
  for (const message of reply?.messages ?? []) {
    if (!message.messageId || message.replaceMessageId) continue;
    const key = (message.components ?? []).map(control => settingsMenuKey(control.id))
      .find(candidate => candidate?.split(":")[1] === message.messageId);
    if (key && !keys.includes(key)) keys.push(key);
  }
  return keys;
}

export function replaySettingsMenus(steps) {
  const planned = new Set(steps.flatMap(step => step.settingsMenus ?? []));
  const bindings = new Map();
  return {
    add(step, reply) {
      const saved = step.settingsMenus;
      if (!saved?.length) return;
      const fresh = openedSettingsMenus(reply);
      if (saved.length !== fresh.length || saved.some((key, index) => key.slice(0, 3) !== fresh[index].slice(0, 3))) return;
      saved.forEach((key, index) => bindings.set(key, bindings.has(key) ? null : fresh[index]));
    },
    resolve(components, source, requireOrigin = false) {
      const key = settingsMenuKey(source);
      if (!key) return null;
      const bound = bindings.get(key);
      const tail = source.slice(key.length);
      if (requireOrigin || planned.has(key)) return bound ? components.find(item => item.id === bound + tail) ?? null : null;
      // Legacy recordings can only be safely resolved when the ID or suffix is unique.
      const exact = components.find(item => item.id === source);
      if (exact) return exact;
      const candidates = components.filter(item => {
        const other = settingsMenuKey(item.id);
        return other && other.slice(0, 3) === key.slice(0, 3) && item.id.slice(other.length) === tail;
      });
      return candidates.length === 1 ? candidates[0] : null;
    },
  };
}
