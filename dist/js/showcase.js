// Feed the usual message renderer. Samples never enter sessions, replays or the worker.
const compass = {url: "./showcase/compass.svg", width: 240, height: 240};
const bridge = {url: "./showcase/lantern-bridge.svg", width: 960, height: 600};
const mapURL = "https://otfbm.io/8x5/C3Mb-Aster/D3My-Sentinel/F3Mr-Warden/?a=2";
const bot = (content, extra = {}) => ({type: "reply", speaker: "Avrae", content, ...extra});
const command = (text, speaker = "Mark") => ({type: "command", speaker, text});
const live = (label, serverCommand, style = 2) => ({label, serverCommand, id: "run-" + label, style});
const field = (name, value, inline = false) => ({name, value, inline});
const fence = (tag, text) => "```" + tag + "\n" + text + "\n```";
const gold = 0xe7af55, teal = 0x49b9ac, blue = 0x629ff2;

export const codeSamples = {
    swift: 'struct Lantern {\n    let charges: Int\n    var lit: Bool { charges > 0 }\n}\nlet beacon = Lantern(charges: 3)',
    python: 'def damage(roll, bonus=3):\n    # Add the ranger’s bonus once.\n    return roll + bonus\n\nprint(f"Fire damage: {damage(6)}")',
    markdown: '# Lantern Bridge\n\n- **Aster** holds the west bank.\n- *Sentinel* has `3` HP left.\n-# :fire: stays literal here.',
    json: '{\n  "name": "Aster",\n  "hp": 24,\n  "active": true,\n  "effects": ["Light", "Ward"]\n}',
    yaml: 'name: Ember Strike\n_v: 2\nautomation:\n  - type: target\n    target: all\n    effects:\n      - type: damage\n        damage: 1d6 [fire]',
    drac2: 'active = character()\nreturn f"{active.name} has {active.hp} HP."',
    diff: '- Sentinel    16 / 26 HP\n+ Sentinel    19 / 26 HP',
    elixir: 'defmodule Scout do\n  def ready?(hp), do: hp > 0\nend',
    javascript: 'const hp = [24, 19, 0]\nconst standing = hp.filter(value => value > 0)',
    xml: '<token name="Warden" cell="F3">Guard</token>',
};

const controls = [
    {components: [
        {id: "scout", label: "Scout", style: 1}, {id: "hold", label: "Hold", style: 2},
        {id: "cross", label: "Cross", style: 3}, {id: "retreat", label: "Retreat", style: 4},
        {id: "closed", label: "Locked", disabled: true},
    ]},
    {type: 3, custom_id: "route", placeholder: "Choose a route", options: [
        {label: "Lantern Bridge", value: "Bridge", description: "Cross the river on foot"},
        {label: "North ford", value: "Ford", description: "Wade across at low tide"},
        {label: "South ferry", value: "Ferry", description: "Wait for the boat"},
    ]},
    {type: "select", id: "pace", label: "Travel pace", options: ["Slow", "Normal", "Fast"].map(label =>
        ({label, value: label, default: label === "Normal"}))},
    {type: "select", id: "party", label: "Party members", min_values: 0, max_values: 3,
        options: ["Aster", "Sentinel", "Warden"].map((name, i) => ({label: name, value: name, default: !i}))},
    {type: "text", id: "name", label: "Set title", fieldLabel: "Card title", value: "Bridge watch"},
    {type: "color", id: "color", label: "Accent", value: "#58bd9c"},
];

export function controlPreview() {
    const values = {name: "Bridge watch", order: "Stand by", route: "Undecided", pace: "Normal", party: "Aster", color: "#58bd9c"};
    return (component, label, selection) => {
        if (component) {
            if (selection) values[component.id] = selection.join(", ") || "None";
            else values.order = label;
        }
        return {
            title: values.name, color: parseInt(values.color.slice(1), 16),
            fields: [field("Order", values.order, true), field("Route", values.route, true), field("Pace", values.pace, true), field("Party", values.party, true)],
            footer: values.color.toUpperCase(),
        };
    };
}

export function showcaseEvents(room, ctx, scripts) {
    const samples = {
        "start-here": () => [
            bot("", {embed: {
                title: "Display Showcase", thumbnail: compass, color: gold,
                description: "Pick a channel to try the examples. This server and its built-in channels are permanent.\n\nSend your own commands below. **Clear** removes your test messages and keeps the examples.",
                footer: "Use Settings to compare both themes and all three display densities.",
            }}),
        ],
        messages: () => [
            command("!r 2d20kh1+5 [Perception]"),
            bot("Mark :game_die: **Result**: 2d20kh1 (~~7~~, **20**) + 5 [Perception]\n**Total**: 25"),
            command('!multiline !echo **Watch change** :hourglass:\n!echo The north bank is clear.', "Alicia"),
            bot("Alicia: **Watch change** :hourglass:"),
            bot("Alicia: The north bank is clear."),
            {type: "interaction", speaker: "Alicia", text: "1. Lantern Bridge"},
            bot("**Alicia** chose *Lantern Bridge*.\n-# The party reaches the west bank."),
            bot("**Try a live command**\nRoll with advantage, insert a scene break or open command help.", {
                components: [live("Roll with advantage", "r 2d20kh1+5 [Perception]", 1), live("Scene break", "br"), live("Roll help", "help roll")],
            }),
        ],
        formatting: () => [
            bot("**Emphasis**\n*Italics* and _italics_ · **bold** · __underline__ · ~~strikethrough~~\n***Bold italics*** · __**underlined bold**__ · ~~*expired*~~\nInline `1d20+5` and ``use `-t` here`` preserve punctuation.\n-# Smaller text can include **bold**, `code` and :sparkles:."),
            bot("**Watch orders**\n- Check the **west bank**.\n  1. Light the lantern.\n  2. Signal the guard.\n     + One flash for *safe*.\n     + Two for *danger*.\n* Secure the line.\n  Tie it to the post.\n+ Wait for the signal.\n\n11) Send Aster across.\n12) Follow with Sentinel.\n-# Ordered lists can start above one."),
            bot("**Mentions and links**\nUser <@1001> · nickname <@!1002> · role <@&123>\n[**Open the map**](" + mapURL + ") or use the bare link https://otfbm.io/8x5\nOther hosts appear as text in replies, e.g. https://avrae.io and [Avrae](https://avrae.io)."),
            bot("**Emoji shortcuts**\n`:game_die:` :game_die:   `:white_check_mark:` :white_check_mark:   `:x:` :x:   `:+1:` :+1:\n:crossed_swords: :shield: :bow_and_arrow: :fire: :snowflake: :zap: :heart: :broken_heart: :dragon: :gem: :coin: :scroll: :hourglass: :lock: :key:\n-# Literal examples follow.\n\\:fire:   :unlisted:   <:fire:123>   <a:heart:456>   `:shield:`"),
            bot("**Escaped characters**\n\\*\\*plain stars\\*\\*   \\_plain underscores\\_   \\~\\~visible\\~\\~   \\[marker\\]   \\`tick\\`\n\\- no bullet\n1\\. no numbering\n\\-# no subtext\nAster_scans_horizon"),
        ],
        embeds: () => [
            bot("**One card with mixed fields**", {embed: {
                author: {name: "Aster · West watch", icon_url: "./favicon.png"}, color: gold,
                title: "Lantern Bridge :sparkles:", thumbnail: compass,
                description: "A brass compass points **northeast**. A sentry blocks the crossing.\n-# Round 2 · Evening watch",
                fields: [field(":heart: Hit points", "19 / 24", true), field(":shield: Armor class", "`14`", true),
                    field("Actions", "- **Signal** the patrol.\n- **Hide** under the arch.\n-# Choose one before the next turn."),
                    field("Supplies", "1. Rope\n2. Flint", true), field("Light", ":fire: :fire: :black_circle:", true)],
                footer: {text: "Watch log · 2 of 3\n:green_circle: Lantern lit\n\nNext watch at midnight", icon_url: compass.url},
            }}),
            bot("**Two cards in one reply**", {embeds: [
                {title: "Acolyte :scroll:", url: "https://media.wizards.com/2023/downloads/dnd/SRD_CC_v5.1.pdf#page=61",
                    colour: blue, description: "The title opens the SRD in a new tab.", footer: "Linked title · Blue accent"},
                {title: "*Return* to the bridge", color: teal, description: "The sentry nods. **You may pass.**", footer: "Formatted title · Teal accent"},
            ]}),
            bot("**Try the embed commands**", {components: [
                live("Run !embed", 'embed -title "Lantern Bridge" -color e7af55 -thumb ./showcase/compass.svg -f "Bearing|Northeast|inline" -f "Pace|Slow|inline" -footer "West watch"'),
                live("Run !tembed", 'tembed -title "Bridge toll" -desc "{{3*2}} silver pieces" -color 49b9ac -footer "Two travelers"'),
            ]}),
        ],
        "images-and-maps": () => [
            bot("**Thumbnail and full-size image**\nOpen the map. Pinch or scroll to zoom, drag to pan, then choose **Fit**.", {embed: {
                color: teal, title: "Lantern Bridge", thumbnail: compass, image: bridge,
                description: "**A** Aster at C3 · **S** Sentinel at D3\n**W** Warden at F3",
                footer: {text: "8 × 5 squares · 5 feet per square", icon_url: "./favicon.png"},
            }}),
            bot("**Thumbnail only**", {embed: {title: "Scout’s compass", thumbnail: {proxy_url: compass.url},
                description: "The thumbnail stays beside the text. Only the large image opens in the viewer."}}),
            bot("**Image only**", {embed: {image: {url: compass.url}}}),
            bot("**External map**\n[Open the OTFBM map](" + mapURL + "). Its preview needs a connection to otfbm.io.", {
                embed: {image: {url: mapURL}, footer: "The illustrated map above is bundled with the simulator."},
                components: [live("Run image command", "embed -image ./showcase/lantern-bridge.svg -thumb ./showcase/compass.svg")],
            }),
        ],
        "code-blocks": () => [
            bot("**Inline and plain text**\n`!r 1d20+5` · `:game_die:` · `**literal**`\n" +
                fence("", "    Aster   24 / 24\n    Warden  18 / 18\n\n-# This line stays plain.") +
                "\n**Unknown language**\n" + fence("unknown-lang", "**Unformatted** :fire: <tag>")),
            bot("**Swift**\n" + fence("swift", codeSamples.swift) + "\n**Python**\n" + fence("python", codeSamples.python)),
            bot("", {embed: {title: "Code in an embed", color: blue, description: "**Markdown**\n" + fence("markdown", codeSamples.markdown),
                fields: [field("JSON", fence("json", codeSamples.json)), field("YAML", fence("yaml", codeSamples.yaml))],
                footer: "Use the language tag after the opening backticks."}}),
            bot("**Draconic** · `drac2` and `draconic` use Python colors.\n" + fence("drac2", codeSamples.drac2) +
                "\n**Diff**\n" + fence("diff", codeSamples.diff) + "\n**Elixir**\n" + fence("elixir", codeSamples.elixir), {
                components: [live("Run a Python echo", "echo " + fence("python", codeSamples.python))],
            }),
        ],
        "syntax-lab": () => [
            bot("**Syntax lab**\nChoose a language and paste code to preview its colors. Your code stays in this view and never runs."),
        ],
        controls: () => [
            bot("**Edit the sample card**\nTry a button, choose a route, then change the party, title or accent. These controls reset when you leave the channel.",
                {editableCard: true, components: controls}),
            bot("**Live controls**\nOpen this server’s settings or pick a spell from a list of matches. Use Cancel to dismiss the prompt.", {
                components: [live("Show server settings", "servsettings"), live("Choose a spell", "spell ray")],
            }),
        ],
        "files-and-dms": () => {
            const alias = scripts.find(s => s.id === "maplib-builtin-map" && s.kind === "alias") ??
                scripts.find(s => s.kind === "alias");
            return [
                bot("**Text attachment**\nDownload the watch roster as plain text.", {
                    textAttachment: {text: "Lantern Bridge\n\nAster      C3    Scout\nSentinel   D3    Guard\nWarden     F3    Sentry\n"},
                }),
                bot("**Saved alias**\n" + (alias ? "Open `" + alias.name + "` in the Scripts editor." : "There is no saved alias in this workspace."),
                    {textAttachment: {scriptId: alias?.id ?? "showcase-missing"}}),
                bot("**Scenario alias**\nExpand the source from a replay copy.", {
                    textAttachment: {scenarioAlias: '!alias watch embed -title "West watch" -desc "The lantern is lit."'},
                }),
                bot("**Missing alias**\nThis example points to a removed script.", {textAttachment: {scriptId: "showcase-removed-example"}}),
                {type: "reply", speaker: "Simulator", error: true, content: "Example error · The selected combatant could not be found."},
                {type: "notice", content: "Example notice · Open your current player’s Avrae DM.", userId: ctx.userId},
                {type: "notice", content: "Example notice · The watch has ended."},
                bot("**Try a private choice**\nAsk Avrae for a dragon. Open the DM to page through the choices, select one or cancel.", {
                    components: [live("Choose a dragon in DM", "monster -h dragon")],
                }),
            ];
        },
        initiative: () => [
            command("!i list"),
            bot(fence("md", "Lantern Bridge: 18 (round 1)\n============================\n# 18: Scout <12/12 HP> (AC 14, Ward [until start of next turn])\n  10: Warden <Healthy>")),
            bot("**Try a live encounter**\nStart a fight in this channel with two NPCs, a temporary effect and a private opponent. Open the inspector and expand a combatant to see its stats, effects and native JSON.\n-# Use `!i end` to end the encounter. Clear only removes messages.", {
                components: [live("Start two-NPC encounter", "multiline\n!i begin -name \"Lantern Bridge\"\n!i add 0 Scout -p 18 -hp 12 -ac 14\n!i add 0 Warden -p 10 -hp 18 -ac 16 -h\n!i effect Scout Ward -dur 2\n!i next", 1),
                    live("List turns", "i list"), live("Send list to DM", "i list private"), live("Next turn", "i next")],
            }),
        ],
        "layout-tests": () => [
            bot("**Long lines and mixed scripts**\nCheck both themes and all three densities in Settings. On a phone, compare the field order with a wide screen."),
            command('!embed -title "The last lantern" -desc "Keep the light steady while the party crosses the northern arch." -color 000000'),
            bot("", {embeds: [
                {color: 0, title: "A very long encounter title that wraps across the bridge and down to the far end of the river",
                    author: {name: "Aster · 巡逻队 · Rombongan malam · Équipe de nuit", proxy_icon_url: "./favicon.png"},
                    thumbnail: compass, description: "Compare this body text with the smaller footer.\n\n-# The blank line above should stay visible.",
                    fields: [field("Unbroken identifier", "lantern_bridge_west_watch_" + "f3a06d2c".repeat(9), true),
                        field("Counter", ":green_circle: :green_circle: :black_circle:", true),
                        field("Long code line", fence("text", "TOKEN_" + "0123456789".repeat(10)))],
                    footer: {text: "First line\n\n  Indented line · :white_check_mark:\nThis final line should wrap inside the card at every density, even with a narrow window.", proxy_icon_url: compass.url}},
                {description: "Default accent · No title, fields or footer."},
            ]}),
            bot("**Intentional image failure**\nThe image and thumbnail should show fallback text. Broken icons disappear.", {
                embed: {title: "Unavailable artwork", thumbnail: "data:image/png,invalid", image: "data:image/png,invalid",
                    author: {name: "West watch", icon_url: "data:image/png,invalid"},
                    footer: {text: "The footer stays readable.", icon_url: "data:image/png,invalid"}},
            }),
        ],
    };
    return samples[room.name]().map((event, index) => ({
        ...event, id: room.id + "-" + index, at: new Date(2024, 0, 1, 19, 30 + index).getTime(),
    }));
}
