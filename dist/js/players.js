import {externalHttpURL} from "./image-url.js";
import {playerRole, playerRoleOptions, setPlayerRole} from "./player-roles.js";

function make(tag, text, className) {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function option(value, caption) {
  return Object.assign(make("option", caption), {value});
}

export function renderPlayers(root, app) {
  const {servers, users, selection} = app.state;
  const heading = make("header", null, "section-heading");
  const title = make("div");
  title.append(make("h1", "Players"),
    make("p", "Edit player avatars and set each player’s role per simulated server. These settings belong to players, not characters.", "muted"));
  heading.append(title);
  if (!users.length) {
    root.replaceChildren(heading, make("p", "Create a player in Playtest to edit their profile.", "empty"));
    return;
  }

  const profiles = make("section", null, "panel panel-content");
  profiles.append(make("h2", "Avatars"), make("p", "Optional image URLs used by !avatar. Leave blank for the default avatar.", "muted"));
  const profileRows = make("div", null, "player-role-list");
  for (const user of users) {
    const form = make("form", null, "form-stack");
    const label = make("label", null, "form-field");
    const input = make("input");
    input.type = "url";
    input.setAttribute("aria-label", `Avatar URL for ${user.name}`);
    input.value = user.avatarUrl ?? "";
    const save = make("button", "Save avatar", "button");
    save.type = "submit";
    save.setAttribute("aria-label", `Save avatar for ${user.name}`);
    label.append(make("span", user.name), input);
    form.append(label, save);
    form.onsubmit = async event => {
      event.preventDefault();
      const value = input.value.trim();
      if (value && (!/^https?:\/\//i.test(value) || !externalHttpURL(value) || new URL(value).port === "0")) {
        app.notify("Enter an HTTP or HTTPS image URL without credentials or spaces.", "error");
        return;
      }
      const before = user.avatarUrl;
      if (value) user.avatarUrl = value;
      else delete user.avatarUrl;
      save.disabled = input.disabled = true;
      try {
        await app.save();
        app.notify(value ? `${user.name}’s avatar saved.` : `${user.name} now uses the default avatar.`);
      } catch {
        if (before === undefined) delete user.avatarUrl;
        else user.avatarUrl = before;
      } finally {
        save.disabled = input.disabled = false;
      }
    };
    profileRows.append(form);
  }
  profiles.append(profileRows);
  if (!servers.length) {
    root.replaceChildren(heading, make("p", "Create a server in Playtest to assign roles.", "empty"), profiles);
    return;
  }

  const panel = make("section", null, "panel panel-content");
  const serverField = make("label", null, "form-field");
  const serverSelect = make("select");
  serverSelect.append(...servers.map(server => option(server.id, server.name)));
  serverSelect.value = servers.find(server => server.id === selection.serverId)?.id ?? servers[0].id;
  serverField.append(make("span", "Simulated server"), serverSelect);
  const rows = make("div", null, "player-role-list");
  const info = make("p", "Players can use and read server scripts and variables. Dragonspeakers can also edit them and manage active server tomes and server settings from Playtest. These roles do not change access to this Site or the workspace editors.", "muted");

  function renderRoles() {
    const serverId = serverSelect.value;
    rows.replaceChildren(...users.map(user => {
      const label = make("label", null, "form-field player-role");
      const select = make("select");
      select.setAttribute("aria-label", `Role for ${user.name}`);
      select.append(...playerRoleOptions.map(([key, name]) => option(key, name)));
      select.value = playerRole(user, serverId);
      select.onchange = async () => {
        const next = select.value;
        const previous = playerRole(user, serverId);
        if (!setPlayerRole(user, serverId, next, servers)) return;
        select.disabled = true;
        try {
          await app.save();
          app.notify(`Saved ${user.name} as ${playerRoleOptions.find(([key]) => key === next)[1]}.`);
        } catch {
          setPlayerRole(user, serverId, previous, servers);
          select.value = previous;
        } finally {
          select.disabled = false;
        }
      };
      label.append(make("span", user.name), select);
      return label;
    }));
  }
  serverSelect.onchange = renderRoles;
  renderRoles();
  panel.append(serverField, info, rows);
  root.replaceChildren(heading, panel, profiles);
}
