import {simulate} from "./preview.js";

const examples = {
    fire: {type: "damage", damage: "4 [fire]"},
    dice: {type: "damage", damage: "1d6+2 [cold]"},
    attack: {
        type: "attack", attackBonus: "5",
        hit: [{type: "damage", damage: "1d8+3 [slashing]"}],
        miss: [{type: "text", text: "The attack misses."}],
    },
    ward: {type: "temphp", amount: "3"},
};

const byId = id => document.getElementById(id);
const nodes = byId("nodes");
const hp = byId("hp");
const example = byId("example");
const modes = document.querySelectorAll("[data-view]");
let last;
let revision = 0;
let ready = false;

function updateLines() {
    byId("numbers").textContent = nodes.value.split("\n").map((_, i) => i + 1).join("\n");
    byId("numbers").scrollTop = nodes.scrollTop;
}

function loadExample() {
    const effect = examples[example.value];
    nodes.value = JSON.stringify([{type: "target", target: "each", effects: [effect]}], null, 2);
    nodes.scrollTop = nodes.scrollLeft = 0;
    updateLines();
}

function status(text, state) {
    byId("status").textContent = text;
    byId("status").dataset.state = state;
}

function message(text, error = false) {
    byId("result").hidden = true;
    byId("message").hidden = false;
    byId("message").classList.toggle("error", error);
    byId("message").textContent = text;
}

// Render user-provided content as text. The JSON views retain the original markup.
function renderEmbed(embed) {
    const card = byId("embed");
    card.replaceChildren();
    function append(tag, text) {
        if (!text) return;
        const element = document.createElement(tag);
        element.textContent = text.replace(/\*\*([^*]+)\*\*/g, "$1").replace(/`([^`]+)`/g, "$1");
        card.append(element);
    }
    append("h3", embed.title);
    append("p", embed.description);
    for (const field of embed.fields ?? []) {
        append("h4", field.name);
        append("p", field.value);
    }
    append("small", embed.footer?.text);
}

function showView(view) {
    for (const button of modes) button.setAttribute("aria-pressed", button.dataset.view === view);
    byId("embed").hidden = view !== "embed";
    byId("json").hidden = view === "embed";
    if (view === "embed") renderEmbed(last.embed);
    else byId("json").textContent = JSON.stringify(view === "all" ? last : last.result, null, 2);
}

function showResult(start) {
    byId("message").hidden = true;
    byId("result").hidden = false;
    byId("before").textContent = start;
    byId("after").textContent = last.hp;
    const diff = last.hp - start;
    byId("delta").textContent = diff ? (diff > 0 ? "+" : "−") + Math.abs(diff) + " HP" : "No HP change";
    byId("delta").classList.toggle("loss", diff < 0);
    byId("remaining").style.width = (start > 0 ? 100 * last.hp / start : 0) + "%";
    showView(document.querySelector('[aria-pressed="true"]').dataset.view);
}

async function run(event) {
    event?.preventDefault();
    if (byId("run").disabled) return;
    const requested = revision;
    byId("run").disabled = true;
    byId("feedback").textContent = "";
    try {
        const data = JSON.parse(nodes.value);
        const array = data?.automation ?? data?.data?.automation ?? data;
        const start = hp.valueAsNumber;
        if (ready) status("Running", "loading");
        message(ready ? "Running automation…" : "Loading Avrae in your browser…");
        const result = await simulate(array, start);
        ready = true;
        status("Ready", "ready");
        if (requested !== revision) return;
        last = result;
        showResult(start);
    } catch (error) {
        status("Check preview", "error");
        if (requested !== revision) return;
        const detail = error.message.trim().split("\n").at(-1);
        message(error instanceof SyntaxError ? "Invalid JSON. " + detail : detail, true);
    } finally {
        byId("run").disabled = false;
    }
}

function edited() {
    revision++;
    byId("feedback").textContent = "Input changed";
    if (byId("result").hidden) message("Press Run to preview your changes.");
}

for (const button of modes) button.onclick = () => showView(button.dataset.view);
nodes.onscroll = () => { byId("numbers").scrollTop = nodes.scrollTop; };
nodes.oninput = () => { example.value = "custom"; updateLines(); edited(); };
hp.oninput = edited;
example.onchange = () => { loadExample(); edited(); };
byId("input").onsubmit = run;
loadExample();
run();
