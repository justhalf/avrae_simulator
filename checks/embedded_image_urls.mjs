import assert from "node:assert/strict";
import {embedCard, embedImageURL, otfbmURL, externalHttpURL, richText} from "../dist/js/chat.js";

const base = "https://simulator.example.test/playtest/";
for (const [value, expected] of [
    ["https://images.example.test/image.png", "https://images.example.test/image.png"],
    ["http://assets.example.test:8090/image.gif", "http://assets.example.test:8090/image.gif"],
    ["https://[2001:db8::1]:8443/image.webp", "https://[2001:db8::1]:8443/image.webp"],
    ["./map.png", "https://simulator.example.test/playtest/map.png"],
    ["//images.example.test/image.jpg", "https://images.example.test/image.jpg"],
    ["data:image/png;base64,iVBORw0KGgo=", "data:image/png;base64,iVBORw0KGgo="],
    ["blob:https://simulator.example.test/bundle", "blob:https://simulator.example.test/bundle"],
    ["javascript:alert(1)", null],
    ["data:text/html,<body>", null],
    ["file:///tmp/image.png", null],
    ["https://user:password@images.example.test/image.png", null],
    ["", null],
]) {
    assert.equal(embedImageURL(value, base), expected, value);
}
assert.equal(otfbmURL("http://otfbm.io/map"), "https://otfbm.io/map");
assert.equal(otfbmURL("https://otfbm.io.example.test/map"), null);
assert.equal(externalHttpURL("http://portraits.example.test/character.jpeg"), true);

class Element extends EventTarget {
    children = [];
    style = {};
    classList = {toggle() {}};
    clientWidth = 400;
    clientHeight = 300;
    offsetWidth = 400;
    offsetHeight = 240;
    constructor(tag) {
        super();
        this.tag = tag;
    }
    get childNodes() { return this.children; }
    get naturalWidth() { return this.tag === "img" && !this.hidden ? 400 : 0; }
    setAttribute(name, value) { this[name] = value; }
    append(...children) {
        for (const child of children) if (child instanceof Element) child.parent = this;
        this.children.push(...children);
    }
    prepend(...children) {
        this.children.unshift(...children);
    }
    replaceChildren(...children) {
        this.textContent = "";
        this.children = [];
        this.append(...children);
        this.dispatchEvent(new Event("replace"));
    }
    getBoundingClientRect() { return {left: 0, top: 0, width: this.clientWidth, height: this.clientHeight}; }
    setPointerCapture() {}
    showModal() { this.open = true; }
    close() {
        this.open = false;
        this.dispatchEvent(new Event("close"));
    }
    remove() { this.parent.children = this.parent.children.filter(child => child !== this); }
}

function descendants(parent, tag) {
    return parent.children.flatMap(child => child instanceof Element
        ? [...(child.tag === tag ? [child] : []), ...descendants(child, tag)] : []);
}

function visibleText(node) {
    if (typeof node === "string") return node;
    return (node.textContent ?? "") + node.children.map(visibleText).join("");
}

globalThis.document = {baseURI: base, createElement: tag => new Element(tag), body: new Element("body")};
const sizeCallbacks = new WeakMap();
globalThis.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(element) { sizeCallbacks.set(this.target = element, this.callback); }
    disconnect() { sizeCallbacks.delete(this.target); }
};
try {
    const reply = new Element("div");
    richText(reply, "**:white_check_mark:** :x: :game_die: :fire::fire: :+1: :-1: :unknown: \\:x: " +
        "<:x:123> <a:heart:456> `:x:` ```txt\n:white_check_mark:\n``` https://otfbm.io/:x:");
    assert.equal(visibleText(reply), "✅ ❌ 🎲 🔥🔥 👍 👎 :unknown: :x: " +
        "<:x:123> <a:heart:456> :x: :white_check_mark: https://otfbm.io/:x:");
    assert.equal(visibleText(descendants(reply, "strong")[0]), "✅");
    assert.equal(descendants(reply, "a")[0].href, "https://otfbm.io/:x:");
    const linked = new Element("div");
    richText(linked, "[Roll :game_die:](https://otfbm.io/:heart:):x:");
    assert.equal(visibleText(linked), "Roll 🎲❌");
    assert.equal(descendants(linked, "a")[0].href, "https://otfbm.io/:heart:");

    const result = embedCard({
        author: {name: "Aster :bulb:"}, title: "Save :white_check_mark:", description: "Roll :game_die:",
        fields: [{name: "Miss :x:", value: ":heart:"}], footer: {text: ":warning:"},
        thumbnail: {url: "https://token.otfbm.io/meta/hero"},
    });
    assert.equal(visibleText(result), "Aster 💡Save ✅Roll 🎲Miss ❌❤️⚠️");
    const [main, footer] = result.children;
    const [thumbnail, content] = main.children;
    assert.equal(main.className, "sim-embed-main");
    assert.equal(thumbnail.className, "sim-embed-thumbnail");
    assert.equal(descendants(thumbnail, "img")[0].src, "https://token.otfbm.io/meta/hero");
    assert.equal(descendants(content, "h3").length, 1);
    assert.equal(descendants(content, "dl").length, 1);
    assert.equal(footer.className, "sim-embed-detail");

    const lines = "Round 1\r\n:white_check_mark: Ready\r\n\r\n  :x: Waiting";
    for (const value of [lines, {text: lines, icon_url: "./favicon.png"}]) {
        const card = embedCard({author: {name: "Aster"}, footer: value});
        const detail = card.children.at(-1);
        assert.equal(detail.className, "sim-embed-detail");
        assert.equal(visibleText(detail), "Round 1\n✅ Ready\n\n  ❌ Waiting");
        assert.equal(descendants(detail, "img").length, value.icon_url ? 1 : 0);
    }

    const lists = embedCard({
        title: "1. Supplies",
        description: "Before\r\n- **Rope** :white_check_mark:\r\n  1. Uncoil\r\n  2. Tie\r\n* Torch\r\n  Keep dry\r\nAfter",
        fields: [
            {name: "- Choices", value: "11. First\n12. Second\n   + `- :x:`", inline: true},
            {name: "Results", value: "-   *Weal,* for good results\n- :x: Woe\n1. Next\n1. Last"},
        ],
    });
    const [bullets, options, results] = descendants(lists, "ul");
    assert.deepEqual(bullets.children.map(visibleText), ["Rope ✅UncoilTie", "Torch\nKeep dry"]);
    assert.equal(visibleText(descendants(bullets, "strong")[0]), "Rope");
    assert.deepEqual(bullets.parent.children, ["Before", bullets, "After"]);
    const [instructions, choices, next] = descendants(lists, "ol");
    assert.equal(instructions.parent, bullets.children[0]);
    assert.equal(choices.start, 11);
    assert.equal(options.parent, choices.children[1]);
    assert.equal(visibleText(descendants(options, "code")[0]), "- :x:");
    assert.equal(visibleText(descendants(results, "em")[0]), "Weal,");
    assert.equal(results.parent, next.parent);
    assert.equal(next.children.length, 2);
    assert.equal(descendants(lists, "li").length, 11);
    assert.equal(visibleText(descendants(lists, "h3")[0]), "1. Supplies");
    assert.equal(visibleText(descendants(lists, "dt")[0]), "- Choices");

    const plain = embedCard({description: "-1 damage\n-title Text\n1.5 feet\n*emphasis*\n\\- literal\n\\* literal\n1\\. literal\n" +
        "```txt\n- :x:\n1. Sample\n```\n`* Code`\n- **Done**"});
    assert.equal(descendants(plain, "li").length, 1);
    assert.equal(visibleText(descendants(plain, "pre")[0]), "- :x:\n1. Sample");
    assert.ok(visibleText(plain).startsWith("-1 damage\n-title Text\n1.5 feet\nemphasis\n- literal\n* literal\n1. literal"));
    assert.equal(visibleText(descendants(plain, "li")[0]), "Done");

    const replyList = new Element("div");
    richText(replyList, "3) *Unfinished\n4) Second item\n  - See [map](https://otfbm.io/map)", {lists: true});
    assert.equal(descendants(replyList, "ol")[0].start, 3);
    assert.equal(visibleText(descendants(replyList, "li")[0]), "*Unfinished");
    assert.equal(descendants(replyList, "a")[0].href, "https://otfbm.io/map");

    const subtextCard = embedCard({
        description: "Description.\n\n-# Negative heading\n\nMore content.",
        footer: "A footer here. Description.",
    });
    const [note] = descendants(subtextCard, "span");
    assert.equal(note.className, "sim-subtext");
    assert.equal(visibleText(note), "Negative heading");
    assert.equal(visibleText(note.parent), "Description.\n\nNegative heading\n\nMore content.");
    assert.equal(visibleText(subtextCard.children.at(-1)), "A footer here. Description.");

    const notes = embedCard({
        title: "-# Literal title", footer: "-# Literal footer",
        fields: [{name: "-# Literal name", value: "-# **Hint** :sparkles:\r\n-# Next\r\nNormal"}],
    });
    assert.deepEqual(descendants(notes, "span").map(visibleText), ["Hint ✨", "Next"]);
    assert.equal(visibleText(descendants(notes, "strong")[0]), "Hint");
    assert.equal(visibleText(descendants(notes, "dd")[0]), "Hint ✨\nNext\nNormal");

    const subtextReply = new Element("div");
    richText(subtextReply, "- First\n-# `Note`\n1. Second\n-#No space\nIn -# prose\n\\-# Escaped\n" +
        "  -# Indented\n`-# Inline`\n```txt\n-# Fenced\n```-# Same line\n-# Last", {lists: true});
    assert.deepEqual(descendants(subtextReply, "span").map(visibleText), ["Note", "Last"]);
    assert.deepEqual(descendants(subtextReply, "li").map(visibleText), ["First", "Second"]);
    assert.deepEqual(descendants(subtextReply, "code").map(visibleText), ["Note", "-# Inline"]);
    assert.equal(visibleText(descendants(subtextReply, "pre")[0]), "-# Fenced");
    assert.ok(visibleText(subtextReply).includes("-#No space\nIn -# prose\n-# Escaped\n  -# Indented"));

    const samples = [
        ["Swift", "let damage = 14 // HP", "keyword"],
        ["python", "def attack():\n    return ':x:'", "string"],
        ["markdown", "# Healing\n\n**Help** <img src=x>", "section"],
        ["json", '{"hp": 14, "ok": true}', "literal"],
        ["yaml", "damage:\n  amount: 14", "attr"],
        ["md", "**Bold**", "strong"],
        ["yml", "hp: 14", "number"],
        ["py", "return 14", "keyword"],
        ["drac2", "return 14", "keyword"],
        ["c#", "int hp = 14;", "number"],
        ["elixir", "def hello(name), do: name", "keyword"],
    ];
    const fence = ([label, code]) => "```" + label + "\r\n" + code + "\r\n```";
    const snippet = embedCard({description: samples.slice(0, 3).map(fence).join("\n"),
        fields: [{name: "Details", value: samples.slice(3).map(fence).join("\n")}]});
    const blocks = descendants(snippet, "pre");
    const originals = samples.map(([, code]) => code);
    assert.deepEqual(blocks.map(visibleText), originals);
    const plainCodes = new Element("div");
    richText(plainCodes, ["", "txt", "unknown-lang"].map(tag => fence([tag, "**:x:**"])).join("\n") + " `inline`");
    await Promise.all(blocks.map(block => new Promise(resolve => block.addEventListener("replace", resolve, {once: true}))));
    assert.deepEqual(blocks.map(visibleText), originals);
    blocks.forEach((block, index) => {
        const [tag, , scope] = samples[index];
        assert.ok(descendants(block, "span").some(span => span.className === "hljs-" + scope), tag);
    });
    assert.equal(descendants(snippet, "img").length, 0);
    assert.deepEqual(descendants(plainCodes, "pre").map(visibleText), ["**:x:**", "**:x:**", "**:x:**"]);
    assert.equal(descendants(plainCodes, "span").length, 0);
    assert.equal(visibleText(descendants(plainCodes, "code")[0]), "inline");
    const {syntax, extraTags} = await import("../dist/vendor/syntax.js");
    assert.equal(syntax.listLanguages().length, 192);
    for (const tag of extraTags) assert.ok(syntax.registered(tag), tag);

    const source = "https://media.wizards.com/2023/downloads/dnd/SRD_CC_v5.1.pdf#page=61";
    const [sourceLink] = descendants(embedCard({title: "Acolyte :scroll:", url: source}), "a");
    assert.equal(sourceLink?.href, source);
    assert.equal(sourceLink?.textContent, "Acolyte 📜");
    assert.equal(sourceLink?.target, "_blank");
    assert.equal(sourceLink?.rel, "noreferrer noopener");
    for (const url of ["javascript:alert(1)", "data:text/html,hello", "/relative", "https://user:pass@example.test/"]) {
        const card = embedCard({title: "Plain title", url});
        assert.equal(descendants(card, "a").length, 0);
        assert.equal(descendants(card, "h3").length, 1);
    }

    const native = embedCard({
        title: "Native reply",
        image: {url: "https://portraits.example.test/character.jpeg"},
        thumbnail: {proxy_url: "https://cdn.example.test/thumbnail.png"},
        author: {name: "Avrae", icon_url: "https://images.example.test/author.webp"},
        footer: {text: "Source", proxy_icon_url: "https://cdn.example.test/source.svg"},
    });
    const images = descendants(native, "img");
    const [sidePicture, fullPicture] = descendants(native, "figure");
    assert.equal(sidePicture.parent, native.children[0]);
    assert.equal(fullPicture.parent, native);
    assert.deepEqual(images.map(image => image.src), [
        "https://cdn.example.test/thumbnail.png",
        "https://images.example.test/author.webp",
        "https://portraits.example.test/character.jpeg",
        "https://cdn.example.test/source.svg",
    ]);
    assert.equal(images[1].alt, "");
    assert.equal(images[3].alt, "");
    assert.ok(images.every(image => image.referrerPolicy === "no-referrer"));

    document.body.append(native);
    const [trigger] = descendants(native, "button");
    assert.equal(trigger["aria-haspopup"], "dialog");
    assert.deepEqual(descendants(trigger, "img"), [images[2]]);
    trigger.dispatchEvent(new Event("click"));
    const viewer = document.body.children[1];
    assert.equal(viewer.tag, "dialog");
    assert.ok(viewer.open);
    const [expanded] = descendants(viewer, "img");
    assert.equal(expanded.src, images[2].src);
    assert.equal(expanded.referrerPolicy, "no-referrer");
    assert.equal(expanded.style.transform, "translate(0px, 0px) scale(1)");

    const viewport = expanded.parent;
    function pointer(type, id, x) {
        viewport.dispatchEvent(Object.assign(new Event(type), {pointerId: id, button: 0, clientX: x, clientY: 150}));
    }
    pointer("pointerdown", 1, 150);
    pointer("pointerdown", 2, 250);
    pointer("pointermove", 2, 350);
    assert.equal(expanded.style.transform, "translate(50px, 0px) scale(2)");
    pointer("pointerup", 2, 350);
    pointer("pointermove", 1, 30);
    assert.equal(expanded.style.transform, "translate(-70px, 0px) scale(2)");
    pointer("pointermove", 1, 320);
    pointer("pointercancel", 1, 320);
    pointer("pointermove", 1, 120);
    assert.equal(expanded.style.transform, "translate(200px, 0px) scale(2)");

    const [, fit, , close] = descendants(viewer, "button");
    fit.dispatchEvent(new Event("click"));
    assert.equal(expanded.style.transform, "translate(0px, 0px) scale(1)");
    close.dispatchEvent(new Event("click"));
    assert.deepEqual(document.body.children, [native]);

    images[2].dispatchEvent(new Event("error"));
    assert.equal(images[2].hidden, true);
    assert.equal(trigger.hidden, true);
    assert.equal(descendants(native, "p")[0].textContent, "Image preview unavailable.");

    const preview = embedCard({thumbnail: {url: "http://otfbm.io/map"}});
    assert.equal(descendants(preview, "figure")[0].className, "sim-embed-thumbnail");
    assert.equal(descendants(preview, "img")[0].src, "https://otfbm.io/map");
    const map = embedCard({image: {url: "http://otfbm.io/map"}});
    assert.equal(descendants(map, "img")[0].src, "https://otfbm.io/map");
    assert.equal(descendants(map, "figure")[0].className, "sim-map-image");

    // Simulate the header arriving while the image is still downloading.
    let adjustments = 0;
    const url = "https://images.example.test/slow.png";
    const slow = embedCard({image: {url}, thumbnail: {url: "./tall.png", width: 240, height: 720}},
        () => adjustments++);
    const [tall, wide] = descendants(slow, "img");
    assert.deepEqual([tall.width, tall.height], [240, 720]);
    assert.equal(wide.loading, "lazy");
    assert.equal(wide.width, undefined);
    wide.isConnected = tall.isConnected = true;
    wide.complete = false;
    Object.defineProperty(wide, "naturalWidth", {value: 900});
    wide.naturalHeight = 450;
    sizeCallbacks.get(wide)();
    assert.deepEqual([wide.width, wide.height, wide.style.aspectRatio], [900, 450, "900 / 450"]);
    assert.equal(sizeCallbacks.has(wide), false);
    assert.equal(adjustments, 1);
    wide.complete = true;
    wide.dispatchEvent(new Event("load"));
    assert.equal(adjustments, 1, "No second layout adjustment when loading finishes");

    // The same URL can be a thumbnail in another card. Reuse the intrinsic size.
    const [cached] = descendants(embedCard({thumbnail: url}), "img");
    assert.deepEqual([cached.width, cached.height], [900, 450]);
    cached.dispatchEvent(new Event("error"));
    assert.equal(cached.hidden, true);
    assert.equal(sizeCallbacks.has(cached), false);
    assert.equal(descendants(embedCard({image: url}), "img")[0].width, undefined);

    // Late dimensions replace stale hints, even without a resize notification.
    tall.naturalHeight = 600;
    tall.dispatchEvent(new Event("load"));
    assert.deepEqual([tall.width, tall.height], [400, 600]);
    assert.equal(sizeCallbacks.has(tall), false);
    const [invalid] = descendants(embedCard({image: {url: "./bad.png", width: 100, height: -5}}), "img");
    assert.equal(invalid.width, undefined);
    invalid.isConnected = false;
    sizeCallbacks.get(invalid)();
    assert.equal(sizeCallbacks.has(invalid), false);

    const oldToken = embedCard({localTokenBorder: "plain", image: {url: images[2].src}});
    assert.equal(descendants(oldToken, "img")[0].src, images[2].src);
    assert.equal(descendants(oldToken, "button")[0]["aria-haspopup"], "dialog");

    const blockedProtocol = embedCard({image: {url: "javascript:alert(1)"}});
    assert.deepEqual(descendants(blockedProtocol, "img"), []);
} finally {
    delete globalThis.document;
    delete globalThis.ResizeObserver;
}

console.log("Code highlighting, Markdown lists and subtext, emoji, early image sizing, thumbnails, viewer controls and maps passed.");
