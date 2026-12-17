// Reserve identities, never display names or flags from imported workspaces.
export const showcaseServerId = "builtin-display-showcase";
export const showcaseRooms = [
    ["start-here", "Display Showcase"],
    ["messages", "Commands, rolls and replies"],
    ["formatting", "Markdown, emoji and mentions"],
    ["embeds", "Fields, accents, icons and footers"],
    ["images-and-maps", "Thumbnails, full screen and zoom"],
    ["code-blocks", "Plain text and highlighted examples"],
    ["syntax-lab", "Try code in any bundled language"],
    ["controls", "Buttons, menus, inputs and colors"],
    ["files-and-dms", "Attachments, aliases and alerts"],
    ["initiative", "Turns, effects and the inspector"],
    ["layout-tests", "Wrapping, spacing and fallbacks"],
].map(([name, summary]) => ({name, summary, id: "showcase-" + name, serverId: showcaseServerId}));

export function showcaseRoom(channelId) {
    return showcaseRooms.find(room => room.id === channelId);
}

export function protectedRoom(kind, id) {
    return kind === "server" ? id === showcaseServerId : kind === "channel" && Boolean(showcaseRoom(id));
}

export function installShowcase(workspace) {
    const ordinary = workspace.servers.filter(row => row.id !== showcaseServerId);
    const names = new Set(ordinary.map(row => String(row.name).toLocaleLowerCase()));
    const title = "Display Showcase";
    let name = title;
    for (let n = 1; names.has(name.toLocaleLowerCase()); n++) {
        name = title + (n === 1 ? " (built-in)" : " (built-in " + n + ")");
    }
    workspace.servers = [...ordinary, {id: showcaseServerId, name}];
    const others = workspace.channels.filter(row => !showcaseRoom(row.id));
    const rooms = showcaseRooms.map(({id, name, serverId}) => ({id, name, serverId}));
    // The server picker uses its first channel. Keep extra channels and replay copies below the guide.
    workspace.channels = [...others.filter(row => row.serverId !== showcaseServerId), ...rooms,
        ...others.filter(row => row.serverId === showcaseServerId)];
    return workspace;
}
