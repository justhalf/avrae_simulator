export function canUseCharacter(character, userId) {
  return Boolean(character && userId && (character.ownerId == null || character.ownerId === userId));
}

export function activeCharacter(workspace, userId) {
  const user = workspace.users.find(item => item.id === userId);
  return workspace.characters.find(character =>
    character.id === user?.characterId && character.ownerId === userId);
}

export function selectableCharacters(workspace, userId) {
  return workspace.characters.filter(character => canUseCharacter(character, userId));
}

export function setCharacterOwner(workspace, characterId, userId) {
  const character = workspace.characters.find(item => item.id === characterId);
  if (!character) throw new Error("The character is no longer in this workspace.");
  if (userId != null && !workspace.users.some(user => user.id === userId)) {
    throw new Error("That player is no longer in this workspace.");
  }
  character.ownerId = userId ?? null;
  normalizeCharacterOwnership(workspace);
  return character;
}

export function activateCharacter(workspace, userId, characterId) {
  const user = workspace.users.find(item => item.id === userId);
  if (!user) throw new Error("Choose a player first.");
  if (characterId == null || characterId === "") {
    user.characterId = null;
    return null;
  }
  const character = workspace.characters.find(item => item.id === characterId);
  if (!character) throw new Error("The character is no longer in this workspace.");
  if (!canUseCharacter(character, userId)) {
    const owner = workspace.users.find(item => item.id === character.ownerId);
    throw new Error(`${character.name} is owned by ${owner?.name ?? "another player"}.`);
  }
  setCharacterOwner(workspace, characterId, userId);
  user.characterId = character.id;
  return character;
}

export function copyRosterCharacter(workspace, {id, sourceId, senderId, recipientId}) {
  if (typeof id !== "string" || !id || senderId === recipientId ||
      !workspace.users.some(user => user.id === recipientId) ||
      workspace.characters.some(sheet => sheet.id === id)) return null;
  const matches = workspace.characters.filter(sheet => sheet.id === sourceId);
  if (matches.length !== 1 || matches[0].ownerId !== senderId) return null;
  const copy = {...structuredClone(matches[0]), id, ownerId: recipientId};
  workspace.characters.push(copy);
  return copy;
}

export function removeRosterCharacter(workspace, characterId) {
  const index = workspace.characters.findIndex(character => character.id === characterId);
  if (index < 0 || workspace.characters.findLastIndex(character => character.id === characterId) !== index) return false;
  workspace.characters.splice(index, 1);
  normalizeCharacterOwnership(workspace);
  return true;
}

export function normalizeCharacterOwnership(workspace) {
  const usersById = new Map(workspace.users.map(user => [user.id, user]));
  const charactersById = new Map(workspace.characters.map(character => [character.id, character]));
  const legacyClaims = new Map();
  for (const user of workspace.users) {
    if (!charactersById.has(user.characterId)) continue;
    const saved = legacyClaims.get(user.characterId);
    if (saved === undefined || user.id < saved) legacyClaims.set(user.characterId, user.id);
  }
  let changed = false;
  for (const character of workspace.characters) {
    const priorOwner = character.ownerId;
    const owner = usersById.has(priorOwner) ? priorOwner
      : !Object.hasOwn(character, "ownerId") ? legacyClaims.get(character.id) ?? null : null;
    if (priorOwner !== owner) {
      character.ownerId = owner;
      changed = true;
    }
  }
  const servers = new Set(workspace.servers?.map(server => server.id));
  const channels = new Map(workspace.channels?.filter(channel => !channel.characterScope)
    .map(channel => [channel.id, channel.serverId]));
  for (const user of workspace.users) {
    const owns = id => charactersById.get(id)?.ownerId === user.id;
    if (user.characterId != null && !owns(user.characterId)) {
      user.characterId = null;
      changed = true;
    }
    if (!user.scopedCharacters) continue;
    const scoped = Object.create(null);
    for (const [serverId, server] of Object.entries(user.scopedCharacters)) {
      if (!servers.has(serverId)) continue;
      const characterId = owns(server?.characterId) ? server.characterId : null;
      const bound = Object.entries(server?.channels ?? {}).filter(([id, sheet]) =>
        channels.get(id) === serverId && owns(sheet));
      if (characterId || bound.length) scoped[serverId] = {characterId, channels: Object.fromEntries(bound)};
    }
    if (JSON.stringify(scoped) !== JSON.stringify(user.scopedCharacters)) changed = true;
    user.scopedCharacters = scoped;
  }
  return changed;
}

export function characterBindings(workspace, userId, serverId, channelId) {
  const user = workspace.users.find(item => item.id === userId);
  const owned = id => workspace.characters.some(sheet => sheet.id === id && sheet.ownerId === userId) ? id : null;
  return {
    global: owned(user?.characterId),
    server: serverId ? owned(user?.scopedCharacters?.[serverId]?.characterId) : null,
    channel: serverId && channelId ? owned(user?.scopedCharacters?.[serverId]?.channels?.[channelId]) : null,
  };
}

export function updateCharacterBinding(workspace, userId, serverId, channelId, {scope, characterId}) {
  const user = workspace.users.find(item => item.id === userId);
  const channel = workspace.channels.find(item => item.id === channelId && item.serverId === serverId);
  if (!user || !workspace.servers.some(item => item.id === serverId)
      || !channel || channel.characterScope
      || !["resetall", "server", "channel"].includes(scope)) return false;
  if (characterId !== null && (!workspace.characters.some(sheet => sheet.id === characterId && sheet.ownerId === userId)
      || scope === "resetall")) return false;

  // Keep all of a server's bindings together so resetall cannot touch another server.
  const scoped = user.scopedCharacters ??= Object.create(null);
  if (scope === "resetall") {
    delete scoped[serverId];
    return true;
  }
  const server = scoped[serverId] ??= {characterId: null, channels: Object.create(null)};
  if (scope === "server") server.characterId = characterId;
  else if (characterId === null) delete server.channels[channelId];
  else server.channels[channelId] = characterId;
  return true;
}

export function scenarioCharacterBindings(workspace, userId, session, fallback = activeCharacter(workspace, userId)?.id) {
  const owned = id => workspace.characters.some(sheet => sheet.id === id && sheet.ownerId === userId) ? id : null;
  const global = session?.activeCharacters && Object.hasOwn(session.activeCharacters, userId)
    ? session.activeCharacters[userId] : fallback;
  const local = session?.scopedCharacters?.[userId];
  return {global: owned(global), server: owned(local?.server), channel: owned(local?.channel)};
}

export function updateScenarioCharacterBinding(workspace, userId, session, {scope, characterId}) {
  if (!workspace.users.some(item => item.id === userId)
      || !["resetall", "server", "channel"].includes(scope)
      || (characterId !== null && (scope === "resetall" ||
          !workspace.characters.some(item => item.id === characterId && item.ownerId === userId)))) return false;
  const all = session.scopedCharacters ??= Object.create(null);
  if (scope === "resetall") delete all[userId];
  else (all[userId] ??= {server: null, channel: null})[scope] = characterId;
  return true;
}
