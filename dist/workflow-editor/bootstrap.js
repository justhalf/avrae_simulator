import "./js-yaml.min.js";
import "./automation-core.js";
import "./automation-source.js";
import "./automation-list-description.js";
import "./automation-yaml-editor.js";
import {mountPresti} from "./automation-ui.js";

if (new URLSearchParams(location.search).get("theme") === "light") {
    document.documentElement.dataset.theme = "light";
}

window.simulatorWorkflowReady = (async () => {
    const response = await fetch(new URL("./automation-spells.json", import.meta.url));
    if (!response.ok) throw new Error("Could not open the workflow spell index.");
    const spells = document.createElement("script");
    spells.type = "application/json";
    spells.id = "automation-spell-data";
    spells.textContent = JSON.stringify(await response.json());
    document.head.append(spells);
    await import("./automation-workspace.js");
    // Keep the loaded modules and spell index, but give each record a fresh
    // panel, input state and undo history. Never detach the parent iframe.
    const surface = document.getElementById("presti-surface");
    const template = surface.querySelector("[data-automation-editor]");
    let session;
    return options => {
        session?.abort();
        session = new AbortController();
        surface.replaceChildren(template.cloneNode(true));
        mountPresti({...options, signal: session.signal});
    };
})();
