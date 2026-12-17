const densityOptions = [
    ["compact", "Compact", "The tightest spacing for long transcripts and crowded encounters."],
    ["standard", "Standard", "The default message and control spacing."],
    ["comfortable", "Comfortable", "More room around messages and controls."],
];

const themeOptions = [["dark", "Dark"], ["light", "Light"]];

function make(tag, text, className) {
    const element = document.createElement(tag);
    if (text) element.textContent = text;
    if (className) element.className = className;
    return element;
}

function preferenceGroup(app, {title, key, name, fallback, options, apply, message}) {
    const preferences = app.state.preferences;
    const panel = make("fieldset", null, "panel preference-panel");
    panel.append(make("legend", title));
    const group = make("div", null, "preference-options");
    for (const [value, caption, description] of options) {
        const label = make("label", null, "preference-option");
        const input = document.createElement("input");
        input.type = "radio";
        input.name = name;
        input.value = value;
        input.checked = value === (preferences[key] ?? fallback);
        const detail = make("span", null, "preference-copy");
        detail.append(make("strong", caption));
        if (description) detail.append(make("span", description, "muted"));
        label.append(input, detail);
        input.addEventListener("change", async () => {
            if (!input.checked) return;
            preferences[key] = value;
            apply?.(value);
            try {
                await app.save();
                app.notify(message);
            } catch {
                // Workspace save reports storage errors.
            }
        });
        group.append(label);
    }
    panel.append(group);
    return panel;
}

export function renderPreferences(root, app) {
    app.state.preferences ??= {};
    const heading = make("header", null, "section-heading");
    const identity = make("div");
    identity.append(make("h1", "Settings"), make("p", "Adjust the workspace display in this browser.", "muted"));
    heading.append(identity);
    const theme = preferenceGroup(app, {title: "Color theme", key: "theme", name: "color-theme", fallback: "dark",
        options: themeOptions, apply: app.applyTheme, message: "Color theme updated."});
    const density = preferenceGroup(app, {title: "Playtest density", key: "playtestDensity", name: "playtest-density",
        fallback: "standard", options: densityOptions, message: "Playtest display updated."});
    const test = make("button", "Open Playtest", "button primary");
    test.type = "button";
    test.onclick = () => app.navigate("chat");
    const actions = make("div", null, "toolbar");
    actions.append(test);
    root.replaceChildren(heading, theme, density, actions);
}
