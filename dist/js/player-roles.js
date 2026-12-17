export const playerRoleOptions = [["player", "Player"], ["dragonspeaker", "Dragonspeaker"]];

export function normalizePlayerRoles(assignments, servers) {
  const validServers = new Set(servers.map(server => server.id));
  if (!assignments || typeof assignments !== "object" || Array.isArray(assignments)) return {};
  return Object.fromEntries(Object.entries(assignments)
    .filter(([serverId, role]) => validServers.has(serverId) && role === "dragonspeaker"));
}

export function playerRole(user, serverId) {
  const roles = user.serverRoles ?? {};
  return serverId && Object.hasOwn(roles, serverId) && roles[serverId] === "dragonspeaker"
    ? "dragonspeaker" : "player";
}

export function setPlayerRole(user, serverId, role, servers) {
  if (!servers.some(server => server.id === serverId) || !playerRoleOptions.some(([key]) => key === role)) return false;
  const desired = {...user.serverRoles, [serverId]: role};
  user.serverRoles = normalizePlayerRoles(desired, servers);
  return true;
}
