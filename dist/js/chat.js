import {openedSettingsMenus, settingsMenuKey} from "./scenario-settings-controls.js";
import {externalHttpURL} from "./image-url.js";
import {displayEmoji, emojiNames} from "./emoji.js";
import {protectedRoom, showcaseRoom, showcaseRooms} from "./showcase-rooms.js";
import {codeSamples, controlPreview, showcaseEvents} from "./showcase.js";
export {externalHttpURL} from "./image-url.js";
import {normalizePlayerRoles} from "./player-roles.js";
import {describeEffectControl} from "./scenario-effect-controls.js";
import {accentSwatches} from "./colors.js";
import {activateCharacter, characterBindings, copyRosterCharacter, normalizeCharacterOwnership, removeRosterCharacter, scenarioCharacterBindings,
    selectableCharacters, updateCharacterBinding, updateScenarioCharacterBinding} from "./character-ownership.js";

const dmId = userId => `dm:${userId}`;
const clock = new Intl.DateTimeFormat(undefined, {hour: "numeric", minute: "2-digit"});

function el(tag, css = "", text) {
    const element = document.createElement(tag);
    if (css) element.className = css;
    if (text !== undefined && text !== null) element.textContent = text;
    return element;
}

function action(text, run, css = "") {
    const button = el("button", `button ${css}`.trim(), text);
    button.type = "button";
    button.addEventListener("click", run);
    return button;
}

function heading(label, control, css = "") {
    const group = el("div", `sim-heading ${css}`.trim());
    group.append(el("h2", "", label));
    if (control) group.append(control);
    return group;
}

function field(caption, control) {
    const label = el("label", "form-field");
    label.append(el("span", "", caption), control);
    return label;
}

export function sidebarSwipe(dx, dy, drawer, minimum = 52) {
    if (Math.abs(dx) < minimum || Math.abs(dx) < Math.abs(dy) * 1.5) return null;
    if (drawer) {
        const closing = drawer === "nav" ? dx < 0 : dx > 0;
        return closing ? {name: drawer, visible: false} : null;
    }
    return {name: dx > 0 ? "nav" : "inspector", visible: true};
}

const drawerVelocityWindow = 90;

function closingThrow(samples, x, time, direction) {
    const positions = [...samples, {x, time}];
    const from = Math.max(0, positions.findLastIndex((point, index) => index > 0
        && (point.x - positions[index - 1].x) * direction < -2));
    let enoughMomentum = false;
    let movingAtRelease = false;
    for (const sample of samples.slice(from)) {
        const elapsed = time - sample.time;
        if (elapsed < 12 || elapsed > drawerVelocityWindow) continue;
        const distance = (x - sample.x) * direction;
        const speed = distance / elapsed;
        enoughMomentum ||= distance >= 22 && speed >= .48;
        movingAtRelease ||= elapsed <= 48 && distance >= 13 && speed >= .38;
    }
    return enoughMomentum && movingAtRelease;
}

function optionList(list, current, placeholder = "") {
    const select = el("select", "sim-select");
    if (placeholder) select.append(new Option(placeholder, ""));
    for (const entry of list) select.append(new Option(entry.name, entry.id));
    if (current != null) select.value = current;
    return select;
}

function isOtfbmHost(name) {
    return name === "otfbm.io" || name.endsWith(".otfbm.io");
}

export function otfbmURL(value) {
    if (typeof value !== "string") return null;
    try {
        const url = new URL(value);
        if (!["http:", "https:"].includes(url.protocol) || !isOtfbmHost(url.hostname)
            || url.username || url.password || url.port) return null;
        url.protocol = "https:";
        return url.href;
    } catch {
        return null;
    }
}

export function embedImageURL(value, base = globalThis.document?.baseURI) {
    if (typeof value !== "string" || !value.trim()) return null;
    try {
        const url = new URL(value, base);
        if (url.username || url.password) return null;
        if (url.protocol === "data:") return /^data:image\//i.test(url.href) ? url.href : null;
        if (["https:", "http:", "blob:"].includes(url.protocol)) return url.href;
    } catch {
        return null;
    }
    return null;
}

function externalLink(url, text) {
    const link = el("a", "sim-external-link", text);
    link.href = url;
    link.target = "_blank";
    link.rel = "noreferrer noopener";
    return link;
}

function inlineText(parent, value, links = true) {
    const tokens = /(?<escaped>\\[\\`*_~\[\]])|(?<ticks>`+)(?<code>[^\n]+?)\k<ticks>(?!`)|\[(?<linkText>[^\]\n]+)\]\((?<link>https?:\/\/[^)\n]+)\)|(?<url>https?:\/\/[^\s<>]+)|(?<mention><@[!&]?\d+>)|(?<marks>\*+|_+|~+)/g;
    const frames = [{node: parent}];
    const top = () => frames.at(-1);
    const isWord = character => /[\p{L}\p{N}]/u.test(character || "");

    function marks(text, index) {
        const marker = text[0];
        const before = value[index - 1];
        const after = value[index + text.length];
        const inWord = marker === "_" && isWord(before) && isWord(after);
        const canClose = before && !/\s/.test(before) && !inWord;
        const canOpen = after && !/\s/.test(after) && !inWord;
        let count = text.length;
        while (canClose && top().marker === marker && top().count <= count) {
            const frame = frames.pop();
            top().node.append(frame.node);
            count -= frame.count;
        }
        while (canOpen && count && frames.length < 25 && (marker !== "~" || count >= 2)) {
            const width = count >= 2 ? 2 : 1;
            const tag = width === 1 ? "em" : {"*": "strong", "_": "u", "~": "s"}[marker];
            frames.push({node: el(tag), marker, count: width});
            count -= width;
        }
        if (count) top().node.append(marker.repeat(count));
    }

    let offset = 0;
    for (let match; (match = tokens.exec(value));) {
        top().node.append(value.slice(offset, match.index));
        const matchToken = match.groups;
        offset = tokens.lastIndex;
        if (matchToken.marks) {
            marks(matchToken.marks, match.index);
        } else if (matchToken.escaped) {
            top().node.append(matchToken.escaped.slice(1));
        } else if (matchToken.ticks) {
            top().node.append(el("code", "", matchToken.code));
        } else if (matchToken.mention) {
            top().node.append(el("span", "sim-local-mention", "Local user"));
        } else if (matchToken.link) {
            const href = links && otfbmURL(matchToken.link);
            const label = href ? externalLink(href, "") : top().node;
            inlineText(label, matchToken.linkText, false);
            if (href) top().node.append(label);
        } else if (matchToken.url) {
            let url = matchToken.url;
            const suffix = /([*_~])\1*$/.exec(url);
            const frame = top();
            if (suffix && suffix[1] === frame.marker && suffix[0].length >= frame.count) {
                url = url.slice(0, suffix.index);
                offset = tokens.lastIndex = match.index + url.length;
            }
            const href = links && otfbmURL(url);
            top().node.append(href ? externalLink(href, url) : url);
        }
    }
    top().node.append(value.slice(offset));
    while (frames.length > 1) {
        const frame = frames.pop();
        top().node.append(frame.marker.repeat(frame.count), ...frame.node.childNodes);
    }
}

// Keep ordinary lines together so inline styling can still span line breaks.
// A list is a block, so its boundary already supplies the separating newline.
function listText(parent, text, atLineStart) {
    const stack = [];
    const prose = [];
    function flush() {
        if (prose.length) inlineText(parent, prose.join("\n"));
        prose.length = 0;
    }
    for (const [index, line] of text.split("\n").entries()) {
        const startsLine = atLineStart || index > 0;
        const subtext = startsLine && /^-#[ \t]+(\S.*)$/.exec(line);
        if (subtext) {
            stack.length = 0;
            // Unlike a list, this inline span needs the original newlines on both sides.
            if (prose.length) prose.push("");
            flush();
            const note = el("span", "sim-subtext");
            inlineText(note, subtext[1]);
            parent.append(note);
            prose.push("");
            continue;
        }
        const match = startsLine && /^([ \t]*)(?:[-+*]|(\d{1,9})[.)])[ \t]+(\S.*)$/.exec(line);
        if (!match) {
            const literal = line.replace(/^([ \t]*(?:\d{1,9})?)\\(-#|[-+.)])(?=[ \t])/, "$1$2");
            const indent = line.length - line.trimStart().length;
            while (stack.length && indent <= stack.at(-1).indent) stack.pop();
            if (stack.length && line.trim()) {
                inlineText(stack.at(-1).item, "\n" + literal.trimStart());
            } else {
                stack.length = 0;
                prose.push(literal);
            }
            continue;
        }
        flush();
        const [, spaces, number, body] = match;
        const indent = spaces.length;
        const tag = number === undefined ? "ul" : "ol";
        while (stack.length && stack.at(-1).indent > indent) stack.pop();
        if (stack.at(-1)?.indent === indent && stack.at(-1).tag !== tag) stack.pop();
        if (stack.at(-1)?.indent !== indent) {
            const list = el(tag);
            if (tag === "ol") list.start = Number(number);
            (stack.at(-1)?.item ?? parent).append(list);
            stack.push({indent, tag, list});
        }
        const level = stack.at(-1);
        level.item = el("li");
        level.list.append(level.item);
        inlineText(level.item, body);
    }
    flush();
}

let extraGrammars;

// Build only text and span nodes. Code can contain arbitrary HTML or Discord markup.
function syntaxNode(token) {
    if (token.type === "text") return token.value;
    const span = el("span", token.properties.className.join(" "));
    span.append(...token.children.map(syntaxNode));
    return span;
}

function loadExtraGrammars(syntax) {
    extraGrammars ??= import("../vendor/syntax-extra.js").then(module => syntax.register(module.default));
    return extraGrammars;
}

async function highlightBlock(block, language, code) {
    const {syntax, extraTags} = await import("../vendor/syntax.js");
    if (["python3", "drac2", "draconic"].includes(language)) language = "python";
    if (!syntax.registered(language) && extraTags.has(language)) {
        await loadExtraGrammars(syntax);
    }
    if (!syntax.registered(language)) return;
    const tokens = syntax.highlight(language, code).children;
    block.replaceChildren(...tokens.map(syntaxNode));
}

function codeBlock(code, language) {
    const block = el("pre", "sim-code-block", code);
    if (code && language && !["text", "txt", "plaintext"].includes(language)) {
        // The original, copyable text stays in place while loading or if highlighting fails.
        highlightBlock(block, language, code).catch(error => console.warn("Syntax highlighting unavailable", error));
    }
    return block;
}

export function richText(parent, source, {lists = false} = {}) {
    const text = displayEmoji(source).replace(/\r\n?/g, "\n");
    let offset = 0;
    function render(end) {
        const chunk = text.slice(offset, end);
        if (lists) listText(parent, chunk, offset === 0);
        else inlineText(parent, chunk);
    }
    for (const match of text.matchAll(/```([\s\S]*?)```/g)) {
        render(match.index);
        const header = /^(?:[ \t]*([\w+-]+(?:\.[\w+-]+)?|[cf]#))?[ \t]*\n/i.exec(match[1]);
        const code = match[1].slice(header?.[0].length ?? 0).replace(/\n$/, "");
        parent.append(codeBlock(code, header?.[1]?.toLowerCase()));
        offset = match.index + match[0].length;
    }
    render(text.length);
}

function appendRich(parent, tag, css, text, options) {
    if (text == null || text === "") return;
    const child = el(tag, css);
    richText(child, text, options);
    parent.append(child);
}

function embedMediaURL(image) {
    return embedImageURL(image?.url ?? image) ?? embedImageURL(image?.proxy_url);
}

function embedPicture(url, alt) {
    const picture = el("img");
    picture.alt = alt;
    picture.loading = "lazy";
    picture.referrerPolicy = "no-referrer";
    picture.src = otfbmURL(url) ?? url;
    return picture;
}

function openImageViewer(source, trigger) {
    const dialog = el("dialog", "sim-image-viewer");
    dialog.setAttribute("aria-label", "Image viewer");
    const viewport = el("div", "sim-image-viewport");
    const picture = embedPicture(source.src, source.alt);
    picture.loading = "eager";
    picture.draggable = false;
    const maxZoom = 8;
    const pointers = new Map();
    let zoom = 1;
    let x = 0;
    let y = 0;

    const toolbar = el("div", "sim-image-toolbar");
    const zoomOut = action("−", () => setView(zoom / 1.5));
    zoomOut.setAttribute("aria-label", "Zoom out");
    const fit = action("Fit", () => setView(1));
    fit.setAttribute("aria-label", "Fit image to screen");
    const zoomIn = action("+", () => setView(zoom * 1.5));
    zoomIn.setAttribute("aria-label", "Zoom in");
    const close = action("Close", () => dialog.close(), "sim-image-close");
    close.autofocus = true;
    toolbar.append(zoomOut, fit, zoomIn, close);
    viewport.append(picture);
    dialog.append(toolbar, viewport);

    const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
    const center = {x: 0, y: 0};

    function setView(scale = zoom, from = center, to = from) {
        const next = clamp(scale, 1, maxZoom);
        const factor = next / zoom;
        const limitX = Math.max(0, (picture.offsetWidth * next - viewport.clientWidth) / 2);
        const limitY = Math.max(0, (picture.offsetHeight * next - viewport.clientHeight) / 2);
        x = clamp(to.x - (from.x - x) * factor, -limitX, limitX);
        y = clamp(to.y - (from.y - y) * factor, -limitY, limitY);
        zoom = next;
        picture.style.transform = `translate(${x}px, ${y}px) scale(${zoom})`;
        viewport.classList.toggle("sim-image-can-pan", limitX > 0 || limitY > 0);
        zoomOut.disabled = fit.disabled = !picture.naturalWidth || zoom <= 1;
        zoomIn.disabled = !picture.naturalWidth || zoom >= maxZoom;
    }

    function point(event) {
        const {left, top, width, height} = viewport.getBoundingClientRect();
        return {x: event.clientX - left - width / 2, y: event.clientY - top - height / 2};
    }

    function gesture() {
        const [first, second] = pointers.values();
        if (!second) return {...first, span: 1};
        return {
            x: (first.x + second.x) / 2,
            y: (first.y + second.y) / 2,
            span: Math.max(1, Math.hypot(first.x - second.x, first.y - second.y)),
        };
    }

    viewport.addEventListener("pointerdown", event => {
        if (event.button !== 0 || !picture.naturalWidth || pointers.size === 2) return;
        viewport.setPointerCapture(event.pointerId);
        pointers.set(event.pointerId, point(event));
    });
    viewport.addEventListener("pointermove", event => {
        if (!pointers.has(event.pointerId)) return;
        const before = gesture();
        pointers.set(event.pointerId, point(event));
        const after = gesture();
        setView(zoom * after.span / before.span, before, after);
    });
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
        viewport.addEventListener(type, event => pointers.delete(event.pointerId));
    }
    viewport.addEventListener("wheel", event => {
        event.preventDefault();
        if (!picture.naturalWidth) return;
        const unit = [1, 16, viewport.clientHeight][event.deltaMode] ?? 1;
        setView(zoom * Math.exp(-event.deltaY * unit / 500), point(event));
    }, {passive: false});
    const panKeys = new Map([
        ["ArrowLeft", {x: 48, y: 0}], ["ArrowRight", {x: -48, y: 0}],
        ["ArrowUp", {x: 0, y: 48}], ["ArrowDown", {x: 0, y: -48}],
    ]);
    dialog.addEventListener("keydown", event => {
        const pan = panKeys.get(event.key);
        if (!pan || zoom === 1) return;
        event.preventDefault();
        setView(zoom, center, pan);
    });
    picture.addEventListener("load", () => setView(), {once: true});
    picture.addEventListener("error", () => {
        picture.hidden = true;
        viewport.append(el("p", "muted", "Image preview unavailable."));
        setView(1);
    }, {once: true});

    const resize = new ResizeObserver(() => setView());
    dialog.addEventListener("close", () => {
        resize.disconnect();
        dialog.remove();
        if (trigger.isConnected) trigger.focus({preventScroll: true});
    }, {once: true});
    // Keep the modal outside the Playtest workspace that listens for drawer swipes.
    document.body.append(dialog);
    dialog.showModal();
    setView();
    resize.observe(viewport);
}

// Keep intrinsic dimensions, never the pixels fitted to a particular chat width.
// The cache is local to the tab and skips large inline data URLs.
const mediaSizes = new Map();

function reserveMediaSpace(picture, media, onResize) {
    const key = picture.src;
    let size;
    function reserve(width, height) {
        if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0) return false;
        if (size?.width !== width || size?.height !== height) {
            size = {width, height};
            picture.width = width;
            picture.height = height;
            picture.style.aspectRatio = `${width} / ${height}`;
            picture.style.maxWidth = `min(100%, calc(var(--sim-media-limit) * ${width / height}))`;
            if (picture.isConnected) onResize?.(picture);
        }
        return true;
    }

    // The browser can expose the intrinsic size when just the image header has
    // arrived. Watch its own lazy request, including images from other origins.
    function measure() {
        if (!reserve(picture.naturalWidth, picture.naturalHeight)) return false;
        if (key.length <= 8192) {
            mediaSizes.delete(key);
            mediaSizes.set(key, size);
            if (mediaSizes.size > 256) mediaSizes.delete(mediaSizes.keys().next().value);
        }
        return true;
    }
    let observer;
    if (!measure()) {
        const cached = mediaSizes.get(key);
        if (!reserve(media?.width, media?.height) && cached) reserve(cached.width, cached.height);
        observer = new ResizeObserver(() => {
            if (!picture.isConnected || measure()) observer.disconnect();
        });
        observer.observe(picture);
    }
    picture.classList.toggle("sim-media-pending", !picture.complete);
    picture.addEventListener("load", () => {
        observer?.disconnect();
        measure();
        picture.classList.toggle("sim-media-pending", false);
    }, {once: true});
    picture.addEventListener("error", () => {
        observer?.disconnect();
        mediaSizes.delete(key);
    }, {once: true});
}

function embedMedia(parent, media, alt, thumbnail, onResize) {
    const url = embedMediaURL(media);
    if (!url) return;
    const map = otfbmURL(url);
    const plate = el("figure", thumbnail ? "sim-embed-thumbnail" : map ? "sim-map-image" : "sim-embed-image");
    const picture = embedPicture(url, alt || (thumbnail ? "Embed thumbnail" : map ? "OTFBM map" : "Embed image"));
    reserveMediaSpace(picture, media, onResize);
    let trigger;
    if (!thumbnail) {
        trigger = action("", () => openImageViewer(picture, trigger), "sim-image-trigger");
        trigger.setAttribute("aria-label", `View ${picture.alt} full screen`);
        trigger.setAttribute("aria-haspopup", "dialog");
        trigger.title = "View full screen";
        picture.draggable = false;
        trigger.append(picture);
    }
    picture.addEventListener("error", () => {
        picture.hidden = true;
        if (trigger) trigger.hidden = true;
        plate.prepend(el("p", "muted", map ? "Map preview unavailable." : "Image preview unavailable."));
        if (picture.isConnected) onResize?.(picture);
    }, {once: true});
    plate.append(trigger ?? picture);
    parent.append(plate);
}

function embedDetail(parent, text, icon) {
    const url = embedMediaURL(icon);
    if (!text && !url) return;
    const detail = el("div", "sim-embed-detail");
    if (url) {
        const picture = embedPicture(url, "");
        picture.className = "sim-embed-icon";
        picture.addEventListener("error", () => picture.remove(), {once: true});
        detail.append(picture);
    }
    appendRich(detail, "div", "", text);
    parent.append(detail);
}

export function embedCard(embed, onResize) {
    const card = el("section", "sim-embed");
    const color = embed.color ?? embed.colour;
    if (Number.isInteger(color) && color >= 0 && color <= 0xffffff) {
        card.style.borderInlineStartColor = `#${color.toString(16).padStart(6, "0")}`;
    }
    const title = displayEmoji(embed.title || embed.author?.name);
    const main = el("div", "sim-embed-main");
    const content = el("div", "sim-embed-content");
    embedMedia(main, embed.thumbnail, title, true, onResize);
    embedDetail(content, embed.author?.name, {url: embed.author?.icon_url, proxy_url: embed.author?.proxy_icon_url});
    if (embed.title && externalHttpURL(embed.url)) {
        const heading = el("h3");
        heading.append(externalLink(embed.url, title));
        content.append(heading);
    } else {
        appendRich(content, "h3", "", embed.title);
    }
    appendRich(content, "div", "sim-rich", embed.description, {lists: true});
    const fields = Array.isArray(embed.fields) ? embed.fields : [];
    if (fields.length) {
        const list = el("dl", "sim-embed-fields");
        for (const entry of fields) {
            const pair = el("div", entry.inline ? "" : "sim-embed-wide");
            appendRich(pair, "dt", "", entry.name ?? entry.title);
            appendRich(pair, "dd", "sim-rich", entry.value ?? entry.body, {lists: true});
            list.append(pair);
        }
        content.append(list);
    }
    main.append(content);
    card.append(main);
    embedMedia(card, embed.image, title, false, onResize);
    embedDetail(card, embed.footer?.text ?? (typeof embed.footer === "string" ? embed.footer : ""),
        {url: embed.footer?.icon_url, proxy_url: embed.footer?.proxy_icon_url});
    return card;
}

function normalizeMessage(message) {
    if (typeof message === "string") return {content: message};
    return {...message, content: message.content ?? message.text};
}

function attachedText(event) {
    const text = event.textAttachment?.text;
    return typeof text === "string" && text.length <= 512 * 1024 ? text : null;
}

export function legacyAliasLinkId(event, command, scripts) {
    const source = attachedText(event);
    const context = command?.context;
    if (!source || command?.type !== "command" || !context?.userId || typeof command.text !== "string") return null;
    const prefix = /^(\S*?)alias /.exec(source)?.[1];
    const original = command.text.trim();
    if (!prefix || !original.startsWith(prefix)) return null;
    const match = /^(alias|servalias|serveralias)\s+(?:"([^"]+)"|'([^']+)'|(\S+))(?:\s+([\s\S]*))?$/i
        .exec(original.slice(prefix.length));
    if (!match) return null;
    const [, operation, doubleQuoted, singleQuoted, unquoted, tail] = match;
    const isPersonalCommand = operation.toLowerCase() === "alias";
    let name = (doubleQuoted ?? singleQuoted ?? unquoted).toLowerCase();
    const serving = isPersonalCommand && name === "serve";
    if (serving) {
        if (!tail) return null;
        name = tail.replace(/^(["'])(.*)\1$/, "$2").toLowerCase();
    }
    const candidates = scripts.filter(script => {
        if (script.kind !== "alias" || typeof script.name !== "string" || script.name.toLowerCase() !== name) return false;
        if (script.scope === "server") {
            return Boolean(context.serverId) && (!isPersonalCommand || !tail || serving)
                && (script.serverId === context.serverId || (!tail && !script.serverId));
        }
        return isPersonalCommand && !serving
            && (script.ownerId === context.userId || (!tail && !script.ownerId));
    });
    if (candidates.length !== 1) return null;
    const [alias] = candidates;
    if (tail && !serving && tail !== alias.code) return null;
    return source === `${prefix}alias ${alias.name} ${alias.code}` ? alias.id : null;
}

function downloadCommandOutput(text) {
    const url = URL.createObjectURL(new Blob([text], {type: "text/plain;charset=utf-8"}));
    const link = el("a");
    link.href = url;
    link.download = "output.txt";
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function eventMessage(event) {
    if (event.type === "command" || event.type === "interaction") return event.text;
    const download = attachedText(event);
    return [event.content, download === null ? null : "output.txt\n" + download, ...(event.embeds ?? (event.embed ? [event.embed] : [])).map(embed => {
        return [embed.title, embed.description, ...(embed.fields ?? []).map(entry => `${entry.name}\n${entry.value}`),
            embed.footer?.text].filter(Boolean).join("\n");
    })].filter(Boolean).join("\n");
}

function componentsFor(event) {
    if (!Array.isArray(event.components)) return [];
    return event.components.flatMap(component => component.components ?? [component])
        .map(component => ({...component, id: component.id ?? component.custom_id,
            label: component.label ?? component.placeholder, text: component.text ?? component.command}))
        .filter(component => component.id || component.text);
}

export function refreshClickedEffectCard(events, eventId, clickedId, refresh) {
    if (eventId == null || !refresh || !clickedId?.startsWith("ie:")) return -1;
    const index = events.findIndex(event => event.id === eventId && event.type === "reply");
    if (index === -1) return -1;
    const event = events[index];
    const existing = componentsFor(event);
    if (!existing.some(component => component.id === clickedId)) return -1;
    let remove;
    if (refresh.mode === "replace" && Array.isArray(refresh.components) || refresh.mode === "all") {
        remove = id => id?.startsWith("ie:");
    } else if (refresh.mode === "actor") {
        remove = id => id?.startsWith(`ie:${refresh.actorId}:`);
    } else if (refresh.mode === "button" && refresh.componentId === clickedId) {
        remove = id => id === clickedId;
    } else return -1;
    const filter = components => components.flatMap(component => {
        if (!Array.isArray(component.components)) {
            return remove(component.id ?? component.custom_id) ? [] : [component];
        }
        const rest = filter(component.components);
        return rest.length ? [{...component, components: rest}] : [];
    });
    event.components = filter(event.components);
    if (refresh.mode === "replace") event.components.push(...refresh.components);
    return index;
}

function bindCommandHistory(input, commands) {
    let history;
    let lastSent;
    function replace(value, start, end = start, direction = "none") {
        input.value = value;
        input.setSelectionRange(start, end, direction);
    }
    input.addEventListener("input", () => { lastSent = undefined; });
    input.addEventListener("keydown", event => {
        if (event.isComposing || event.altKey || event.shiftKey || input.readOnly) return;
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z" && !input.value && lastSent) {
            event.preventDefault();
            replace(lastSent, lastSent.length);
            lastSent = undefined;
            return;
        }
        const older = event.key === "ArrowUp";
        if ((!older && event.key !== "ArrowDown") || (!older && !history) || event.ctrlKey || event.metaKey) return;
        const {value, selectionStart: start, selectionEnd: end, selectionDirection: direction} = input;
        const atRecall = history && history.recalled === value && start === history.caret;
        if (start !== end || (!atRecall && (older ? value.slice(0, start) : value.slice(end)).includes("\n"))) return;
        const entries = history?.entries ?? commands();
        if (!entries.length) return;
        event.preventDefault();
        lastSent = undefined;
        history ??= {entries, index: entries.length, draft: {value, start, end, direction}};
        history.index = Math.max(0, history.index + (older ? -1 : 1));
        if (history.index === entries.length) {
            const draft = history.draft;
            replace(draft.value, draft.start, draft.end, draft.direction);
            history = undefined;
            return;
        }
        history.recalled = entries[history.index];
        history.caret = history.recalled.length;
        replace(history.recalled, history.caret);
    });
    return sent => { history = undefined; lastSent = sent; };
}

function roomLabels(ctx) {
    return ctx.serverId
        ? [ctx.channelId ? `# ${ctx.channelName}` : "No channel selected", ctx.serverName]
        : ["Avrae DM", `Direct message · ${ctx.userName}`];
}

export function localCommandPrefix(state, {serverId, channelId}) {
    if (!serverId) return "!";
    const channel = state.channels.find(row => row.id === channelId && row.serverId === serverId);
    const runtime = state.avraeRuntime;
    const settings = channel?.characterScope
        ? runtime?.scenarioServerSettings?.[JSON.stringify([channel.characterScope, serverId])]
        : runtime?.serverSettings?.[serverId];
    const value = settings?.command_prefix;
    return typeof value === "string" && [...value].length <= 16 && /^[^\s\p{C}\p{Z}`]+$/u.test(value) ? value : "!";
}

export function prefillLocalCommand(state, ctx, canonical) {
    return canonical?.startsWith("!") ? localCommandPrefix(state, ctx) + canonical.slice(1) : canonical;
}

export function applyCounterDefinitions(sheet, definitions) {
    const native = !Array.isArray(sheet.counters) && Boolean(sheet.native);
    const rows = native ? (sheet.native.consumables ??= []) : (sheet.counters ??= []);
    const key = name => String(name ?? "").trim().toLowerCase();
    for (const delta of definitions) {
        if (!delta || typeof delta.name !== "string" || !key(delta.name)) continue;
        const approved = Array.isArray(delta.overwriteNames) ? delta.overwriteNames : null;
        const names = approved && new Set(approved);
        const matches = rows.flatMap((row, i) => (names ? names.has(row.name) : key(row.name) === key(delta.name))
            ? [i] : []);
        if (approved) {
            // Python identified the normalized conflicts. Verify the exact saved names
            // before replacing them, including repeated names and Unicode case folds.
            const actual = matches.map(i => rows[i].name).sort();
            if (actual.length !== approved.length || [...approved].sort().some((name, i) => name !== actual[i])) continue;
        } else if (matches.length > 1) continue;

        const next = native ? delta.native : delta.profile;
        if (next !== null && (!next || typeof next.name !== "string" || !key(next.name)
            || !Number.isSafeInteger(next.value)
            || rows.some((row, i) => !matches.includes(i) && key(row.name) === key(next.name)))) continue;

        const index = matches[0] ?? rows.length;
        const replacement = delta.preserveMetadata && matches.length === 1 ? {...rows[index], ...next} : next;
        for (const match of matches.reverse()) rows.splice(match, 1);
        if (next !== null) rows.splice(index, 0, replacement);
    }
}

export function chatContext(app, selection = app.state.selection) {
    const {servers, channels, users} = app.state;
    const user = users.find(entry => entry.id === selection.userId) ?? users[0];
    const server = servers.find(entry => entry.id === selection.serverId);
    const channel = channels.find(entry => entry.id === selection.channelId && entry.serverId === server?.id)
        ?? channels.find(entry => entry.serverId === server?.id);
    const serverId = server?.id ?? null;
    const bindings = channel?.characterScope
        ? scenarioCharacterBindings(app.state, user?.id, app.state.sessions?.[channel.id])
        : characterBindings(app.state, user?.id, serverId, channel?.id);
    const selectedId = bindings.channel ?? bindings.server ?? bindings.global;
    return {
        serverId,
        channelId: serverId ? channel?.id ?? "" : dmId(user?.id ?? ""),
        userId: user?.id ?? "",
        characterId: selectedId,
        characterBindings: bindings,
        userName: user?.name ?? "Local user",
        serverName: server?.name ?? null,
        channelName: serverId ? channel?.name ?? null : "Avrae",
    };
}

export function ensureChat(app) {
    if (app.chat) return app.chat;
    const loaded = new Set();
    const emptySession = {events: []};
    let host;
    let refs = {};
    let busy = false;
    let currentCombatantId;
    let appliedParams;
    let cancelDrawerDrag;
    const smallScreen = globalThis.matchMedia?.("(max-width: 840px)");
    const touchPrimary = globalThis.matchMedia?.("(pointer: coarse)");
    const mobileComposer = () => smallScreen?.matches || touchPrimary?.matches;

    function syncComposerKeys() {
        const mobile = mobileComposer();
        refs.input?.setAttribute("enterkeyhint", mobile ? "enter" : "send");
        refs.input?.setAttribute("aria-keyshortcuts", "ArrowUp ArrowDown Control+Z Meta+Z" +
            (mobile ? "" : " Enter Shift+Enter"));
    }

    touchPrimary?.addEventListener("change", syncComposerKeys);
    smallScreen?.addEventListener("change", () => {
        syncComposerKeys();
        cancelDrawerDrag?.();
        if (host?.isConnected) syncPanels();
    });

    function panelStates() {
        const preferences = app.state.preferences ??= {};
        const panels = preferences.playtestPanels ??= {};
        const size = smallScreen?.matches ? "narrow" : "wide";
        return panels[size] ??= {nav: size === "wide", inspector: size === "wide"};
    }

    function syncPanels() {
        const panels = panelStates();
        if (smallScreen?.matches && refs.header.offsetHeight) {
            refs.root.style.setProperty("--sim-drawer-top", `${refs.header.offsetHeight}px`);
        }
        for (const name of ["nav", "inspector"]) {
            refs.root.classList.toggle(`sim-${name}-closed`, !panels[name]);
            refs[name].inert = !panels[name];
            const toggle = refs.toggles[name];
            toggle.setAttribute("aria-expanded", String(panels[name]));
            const panelName = name === "nav" ? "channels" : "inspector";
            const label = `${panels[name] ? "Hide" : "Show"} ${panelName}`;
            toggle.setAttribute("aria-label", label);
            toggle.title = label;
        }
    }

    function setPanel(name, visible) {
        const panels = panelStates();
        panels[name] = visible;
        if (smallScreen?.matches && visible) {
            panels[name === "nav" ? "inspector" : "nav"] = false;
        }
        syncPanels();
        app.save();
    }

    function bindMobileDrawers(root) {
        const openDrawer = () => {
            const panels = panelStates();
            return panels.nav ? "nav" : panels.inspector ? "inspector" : null;
        };
        const slop = 9;
        let gesture;
        let ignoreClickUntil = 0;

        function clearGesture() {
            if (!gesture) return;
            const {id} = gesture;
            gesture = undefined;
            delete root.dataset.drawerDrag;
            root.style.removeProperty("--sim-drag-x");
            if (root.hasPointerCapture?.(id)) root.releasePointerCapture(id);
        }

        function track(x) {
            const {drag, x: startX} = gesture;
            const moved = Math.max(0, Math.min(drag.travel, (x - startX) * drag.direction));
            const offset = drag.direction * (drag.visible ? moved - drag.travel : moved);
            root.style.setProperty("--sim-drag-x", `${offset}px`);
            return moved;
        }

        function fastClose(swipe, moved, event) {
            return !swipe.visible && moved >= 24 && closingThrow(gesture.motion, event.clientX,
                event.timeStamp, swipe.name === "nav" ? -1 : 1);
        }

        root.addEventListener("pointerdown", event => {
            ignoreClickUntil = 0;
            if (!smallScreen?.matches || event.pointerType !== "touch") return;
            clearGesture();
            if (!event.isPrimary || event.target.closest("input, textarea, select, [contenteditable], pre")) return;
            const drawer = openDrawer();
            gesture = {id: event.pointerId, x: event.clientX, y: event.clientY,
                time: event.timeStamp, drawer, motion: drawer ? [{x: event.clientX, time: event.timeStamp}] : null};
        });
        root.addEventListener("pointermove", event => {
            if (!gesture || gesture.id !== event.pointerId) return;
            if (!smallScreen?.matches || gesture.drawer !== openDrawer()) {
                clearGesture();
                return;
            }
            if (gesture.motion) {
                const motion = gesture.motion;
                while (motion.length && event.timeStamp - motion[0].time > drawerVelocityWindow) motion.shift();
                motion.push({x: event.clientX, time: event.timeStamp});
            }
            if (!gesture.drag) {
                const dx = event.clientX - gesture.x;
                const dy = event.clientY - gesture.y;
                if (Math.abs(dy) >= slop && Math.abs(dx) < Math.abs(dy) * 1.5) {
                    clearGesture();
                    return;
                }
                const swipe = sidebarSwipe(dx, dy, gesture.drawer, slop);
                if (!swipe) return;
                const travel = refs[swipe.name].offsetWidth * 1.02;
                if (!travel) return;
                const opensToward = swipe.name === "nav" ? 1 : -1;
                gesture.drag = {...swipe, travel, direction: swipe.visible ? opensToward : -opensToward};
                root.dataset.drawerDrag = swipe.name;
                root.setPointerCapture?.(event.pointerId);
            }
            track(event.clientX);
        });
        root.addEventListener("pointercancel", event => {
            if (gesture?.id === event.pointerId) clearGesture();
        });
        root.addEventListener("lostpointercapture", event => {
            if (event.target === root && gesture?.id === event.pointerId) clearGesture();
        });
        root.addEventListener("pointerup", event => {
            if (!gesture || gesture.id !== event.pointerId) return;
            const {x, y, time, drawer, drag} = gesture;
            if (!smallScreen?.matches || drawer !== openDrawer()) {
                clearGesture();
                return;
            }
            let swipe;
            if (drag) {
                const moved = track(event.clientX);
                if (moved >= Math.min(82, drag.travel * .30) || fastClose(drag, moved, event)) swipe = drag;
            } else if (event.timeStamp - time <= 650) {
                const dx = event.clientX - x;
                const pending = sidebarSwipe(dx, event.clientY - y, drawer, slop);
                if (pending && (Math.abs(dx) >= 52 || fastClose(pending, Math.abs(dx), event))) swipe = pending;
            }
            if (drag || swipe) ignoreClickUntil = event.timeStamp + 350;
            if (swipe) {
                setPanel(swipe.name, swipe.visible);
            }
            clearGesture();
        });
        root.addEventListener("click", event => {
            if (event.detail && event.timeStamp < ignoreClickUntil) {
                event.preventDefault();
                event.stopPropagation();
            }
        }, true);
        root.addEventListener("keydown", event => {
            if (!smallScreen?.matches || event.key !== "Escape") return;
            if (gesture?.drag) {
                event.preventDefault();
                clearGesture();
                return;
            }
            const drawer = openDrawer();
            if (!drawer) return;
            event.preventDefault();
            setPanel(drawer, false);
            refs.toggles[drawer].focus({preventScroll: true});
        });
        return clearGesture;
    }

    function context() {
        return chatContext(app);
    }

    function session(channelId = context().channelId) {
        if (!channelId) return emptySession;
        return app.state.sessions[channelId] ??= {events: []};
    }

    function request(ctx) {
        const {automations, channels, characters, scripts, servers, spells, spellTomeDetails, users} = app.state;
        return {context: ctx, workspace: {automations, channels, characters, scripts, servers, spells, spellTomeDetails, users}};
    }

    function activeInView() {
        return host?.isConnected && refs.channelId === context().channelId;
    }

    function setBusy(value) {
        busy = value;
        if (!activeInView()) return;
        refs.send.disabled = value || !refs.channelId;
        refs.clear.disabled = value || !session().events.length;
        refs.input.readOnly = value;
        refs.input.placeholder = value ? "Avrae is processing…" : "Enter an Avrae command";
        refs.root.setAttribute("aria-busy", String(value));
        for (const control of refs.stream.querySelectorAll("[data-avrae-component]")) {
            control.disabled = value || control.dataset.disabled === "true";
        }
    }

    function record(channelId, event) {
        session(channelId).events.push({id: app.id(), at: Date.now(), ...event});
    }

    function publishMessages(reply, ctx, viewer = ctx) {
        const copied = app.state.channels.find(row => row.id === ctx.channelId && row.serverId === ctx.serverId)?.characterScope;
        const change = reply?.activeCharacterChange;
        if (change?.userId === ctx.userId && app.state.characters.some(sheet =>
            sheet.id === change.characterId && sheet.ownerId === ctx.userId)) {
            if (copied) {
                (session(ctx.channelId).activeCharacters ??= {})[ctx.userId] = change.characterId;
            } else {
                activateCharacter(app.state, ctx.userId, change.characterId);
            }
        }
        for (const binding of reply?.scopedCharacterChanges ?? []) {
            if (copied) {
                updateScenarioCharacterBinding(app.state, ctx.userId, session(ctx.channelId), binding);
            } else {
                updateCharacterBinding(app.state, ctx.userId, ctx.serverId, ctx.channelId, binding);
            }
        }
        const created = [];
        for (const copy of copied ? [] : reply?.characterCopies ?? []) {
            if (copy.recipientId !== ctx.userId) continue;
            const record = copyRosterCharacter(app.state, copy);
            if (record) created.push(record);
        }
        const removed = new Set();
        for (const deletion of copied ? [] : reply?.characterDeletes ?? []) {
            const owned = deletion.ownerId === ctx.userId && app.state.characters.some(sheet =>
                sheet.id === deletion.id && sheet.ownerId === deletion.ownerId && sheet.name === deletion.name);
            if (owned && removeRosterCharacter(app.state, deletion.id)) removed.add(deletion.id);
        }
        if ((created.length || removed.size || change || reply?.scopedCharacterChanges?.length) && refs.channelId === ctx.channelId) {
            const now = context();
            const picker = host?.querySelector('select[aria-label="Active character"]');
            if (picker && now.userId === ctx.userId) {
                if (removed.size) for (const option of [...picker.options]) if (removed.has(option.value)) option.remove();
                for (const sheet of created) picker.append(new Option(sheet.name, sheet.id));
                picker.value = now.characterId ?? "";
            }
        }
        // Explicit sheet updates only. Combat and scenario snapshots remain runtime state.
        for (const update of copied ? [] : reply?.characterHealthUpdates ?? []) {
            // Authorized encounter actions may update a different player's sheet.
            // Only the worker's validated encounter owner can authorize that destination.
            const owner = typeof update.encounterOwnerId === "string" ? update.encounterOwnerId : ctx.userId;
            const sheet = app.state.characters.find(item => item.id === update.id && item.ownerId === owner);
            if (!sheet) continue;
            if (owner === ctx.userId) {
                const desc = update.descriptionOverride;
                const image = update.portraitOverride;
                const changes = {};
                if (desc === null || typeof desc === "string") changes.desc = desc;
                if (image === null || externalHttpURL(image)) changes.image = image;
                if (Object.keys(changes).length) {
                    const native = sheet.native ??= {};
                    native.overrides = {...native.overrides, ...changes};
                }
            }
            for (const key of ["hp", "tempHp"]) {
                if (Number.isSafeInteger(update[key]) && update[key] >= 0) sheet[key] = update[key];
            }
            // Apply ordered, targeted definition changes before the latest value updates.
            if (update.counterDefinitions?.length) applyCounterDefinitions(sheet, update.counterDefinitions);
            // Change only values on existing, uniquely named sheet rows.
            const rows = Array.isArray(sheet.counters) ? sheet.counters
                : Array.isArray(sheet.native?.consumables) ? sheet.native.consumables : [];
            for (const [name, value] of Object.entries(update.counterValues ?? {})) {
                const matches = rows.filter(counter => counter.name === name);
                if (matches.length === 1 && Number.isSafeInteger(value)) matches[0].value = value;
            }
            // Merge a single edited level without reseeding unrelated spell pools.
            for (const [level, slots] of Object.entries(update.spellSlots ?? {})) {
                if (!/^[1-9]$/.test(level) || !slots || !Number.isSafeInteger(slots.current)
                    || !Number.isSafeInteger(slots.max) || slots.current < 0 || slots.current > slots.max) continue;
                if (!sheet.spellSlots && sheet.native?.spellbook) {
                    const book = sheet.native.spellbook;
                    (book.slots ??= {})[level] = slots.current;
                    (book.max_slots ??= {})[level] = slots.max;
                } else {
                    (sheet.spellSlots ??= {})[level] = {current: slots.current, max: slots.max};
                }
            }
            const pact = update.pactSlots;
            if (pact && [pact.level, pact.current, pact.max].every(Number.isSafeInteger)
                && pact.level >= 1 && pact.level <= 9 && pact.current >= 0 && pact.current <= pact.max) {
                if (!sheet.pactSlots && sheet.native?.spellbook) {
                    sheet.native.spellbook.num_pact_slots = pact.current;
                } else {
                    sheet.pactSlots = {level: pact.level, current: pact.current, max: pact.max};
                }
            }
            // The card's character can differ from the current selection, but it must
            // still belong to the acting persona (checked above).
            if (update.settingChanges && typeof update.settingChanges === "object") {
                const booleans = ["embed_image", "compact_coins", "ignore_crit", "talent", "srslots"];
                const validNumber = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;
                const changes = Object.fromEntries(Object.entries(update.settingChanges).filter(([key, value]) => {
                    if (booleans.includes(key)) return typeof value === "boolean";
                    if (key === "color") return value === null || validNumber(value, 0, 0xffffff);
                    if (key === "reroll") return value === null || validNumber(value, 1, 20);
                    if (key === "crit_on") return validNumber(value, 1, 20);
                    if (key === "extra_crit_dice") return Number.isSafeInteger(value);
                    if (key === "autoconvert_coins") return validNumber(value, 0, 2);
                    if (key === "version") return value === "2014" || value === "2024";
                    return false;
                }));
                if (Object.keys(changes).length) {
                    const native = sheet.native ??= {};
                    native.options_v2 = {...native.options_v2, ...changes};
                    if (Object.hasOwn(changes, "color")) {
                        sheet.color = changes.color === null ? null : `#${changes.color.toString(16).padStart(6, "0")}`;
                    }
                    if (Object.hasOwn(changes, "version")) sheet.edition = changes.version;
                }
            }
            if (Array.isArray(update.actionOverrideChanges)) {
                const rows = [...(sheet.actionOverrides ?? sheet.native?.overrides?.attacks ?? [])];
                for (const change of update.actionOverrideChanges) {
                    if (typeof change?.name !== "string" || !change.name.trim()) continue;
                    const matches = rows.flatMap((row, index) => row.name === change.name ? [index] : []);
                    if (matches.length > 1) continue;
                    if (change.value === null) {
                        if (matches.length === 1) rows.splice(matches[0], 1);
                    } else if (typeof change.value?.name === "string" && change.value.name.trim()) {
                        if (matches.length === 1) rows[matches[0]] = change.value;
                        else rows.push(change.value);
                    }
                }
                sheet.actionOverrides = rows;
            }
            if (update.spellOverrideChanges && typeof update.spellOverrideChanges === "object") {
                const rows = sheet.spellOverrides ?? sheet.native?.overrides?.spells ?? [];
                const values = new Map(rows.filter(row => row?.name).map(row => [row.name, row]));
                for (const [name, value] of Object.entries(update.spellOverrideChanges)) {
                    if (!name) continue;
                    if (value === null) values.delete(name);
                    else if (value?.name === name) values.set(name, value);
                }
                sheet.spellOverrides = [...values.values()];
            }
            if (update.cvarChanges && typeof update.cvarChanges === "object") {
                const values = new Map(Object.entries(sheet.cvars ?? sheet.native?.cvars ?? {}));
                for (const [name, value] of Object.entries(update.cvarChanges)) {
                    if (!name) continue;
                    if (value === null) values.delete(name);
                    else if (typeof value === "string") values.set(name, value);
                }
                sheet.cvars = Object.fromEntries(values);
            }
            const coinpurse = update.coinpurse;
            const denominations = ["pp", "gp", "ep", "sp", "cp"];
            if (coinpurse && denominations.every(coin => Number.isSafeInteger(coinpurse[coin]) && coinpurse[coin] >= 0)) {
                sheet.coinpurse = Object.fromEntries(denominations.map(coin => [coin, coinpurse[coin]]));
            }
            const death = update.deathSaves;
            if (death && [death.successes, death.fails].every(value =>
                Number.isInteger(value) && value >= 0 && value <= 3)) {
                sheet.deathSaves = {successes: death.successes, fails: death.fails};
            }
        }
        if (!copied && (reply?.scriptDeletes?.length || reply?.scriptUpdates?.length)) {
            const removed = new Set(reply.scriptDeletes);
            const changed = new Map(reply.scriptUpdates?.map(script => [script.id, script]));
            const scripts = app.state.scripts ??= [];
            for (let index = scripts.length - 1; index >= 0; index--) {
                const id = scripts[index].id;
                if (removed.has(id)) scripts.splice(index, 1);
                else if (changed.has(id)) {
                    scripts[index] = changed.get(id);
                    changed.delete(id);
                }
            }
            scripts.push(...changed.values());
            app.refreshScripts?.();
        }
        let routed = false;
        for (const raw of reply?.messages ?? []) {
            const message = normalizeMessage(raw);
            const destination = message.destination;
            const dm = destination === "dm" || destination?.type === "dm";
            const target = dm ? dmId(message.userId ?? destination?.userId ?? ctx.userId)
                : destination?.channelId ?? ctx.channelId;
            const previous = message.replaceMessageId;
            const events = session(target).events;
            const index = previous == null ? -1 : events.findIndex(event => event.messageId === previous);
            if (index < 0) {
                record(target, {...message, type: "reply", speaker: "Avrae"});
            } else {
                const {id, at} = events[index];
                events[index] = {...message, id, at, type: "reply", speaker: "Avrae"};
                if (activeInView() && refs.channelId === target && index < refs.eventCount) {
                    refs.log.children[index]?.replaceWith(renderMessage(events[index], events[index - 1]));
                }
            }
            if (target !== viewer.channelId && index < 0) session(target).unread = true;
            if (target !== ctx.channelId && index < 0) routed ||= dm;
        }
        if (routed) record(ctx.channelId, {type: "notice", content: "Avrae sent a direct message.", userId: ctx.userId});
        if (reply?.state) session(ctx.channelId).state = reply.state;
        if (reply?.runtime) app.state.avraeRuntime = reply.runtime;
    }

    async function openSession(ctx, engine) {
        if (loaded.has(ctx.channelId)) return;
        const saved = session(ctx.channelId);
        if (saved.snapshot && !app.state.avraeRuntime) {
            const result = await engine.restore({...request(ctx), snapshot: saved.snapshot});
            if (result?.state) saved.state = result.state;
            if (result?.runtime) app.state.avraeRuntime = result.runtime;
        } else {
            const result = await engine.inspect(request(ctx));
            if (result?.state) saved.state = result.state;
        }
        loaded.add(ctx.channelId);
    }

    async function checkpoint(ctx, engine) {
        const result = await engine.snapshot({...request(ctx), scenario: true});
        session(ctx.channelId).snapshot = result?.snapshot ?? null;
        if (result?.state) session(ctx.channelId).state = result.state;
        if (result?.runtime) app.state.avraeRuntime = result.runtime;
        return result;
    }

    function selectionContext(source, userId) {
        if (source && app.state.channels.some(row => row.id === source.channelId && row.serverId === source.serverId)) {
            return chatContext(app, {...source, userId});
        }
    }

    async function send(text, options = {}) {
        return run({text: String(text ?? "").trim(), ...options});
    }

    async function run({text, componentId, values, effectCard, effectCardType, effectButtonId, selectionCard, selectionReplayOrigin, context: ctx = context(), faces, currentDice, replay = false, fromComposer = false}) {
        if (!replay && app.scenarioReplayChannelId) {
            app.notify("Wait for the scenario replay to finish.");
            return null;
        }
        if ((!text && !componentId) || busy) return null;
        if (!ctx.channelId || !ctx.userId) return null;
        text = text || `Clicked ${componentId}`;
        const current = session(ctx.channelId);
        const entry = {type: componentId ? "interaction" : "command", text, speaker: ctx.userName,
            context: {...ctx}, ...(componentId ? {componentId, ...(Array.isArray(values) ? {values} : {})} : {}),
            ...(componentId?.startsWith("ie:") ? {effectControl: describeEffectControl(current.state, componentId)} : {})};
        const choosing = componentId ? /^choose:[^:]+:\d+$/.test(componentId) : /^\p{Decimal_Number}{1,4}$/u.test(text);
        let replacedMenu = false;
        if (!fromComposer && refs.input && document.activeElement === refs.input) refs.input.blur();
        setBusy(true);
        try {
            if (!componentId && refs.channelId === ctx.channelId) refs.resetHistory();
            record(ctx.channelId, entry);
            const event = current.events.at(-1);
            app.save();
            if (activeInView()) renderStream({scrollToEnd: !componentId});
            const engine = await app.getEngine();
            await openSession(ctx, engine);
            if (current.replayStart === undefined) {
                const initial = await engine.snapshot({...request(ctx), scenario: true});
                current.replayStart = initial?.snapshot ?? null;
            }
            let selectionOrigin;
            if (!ctx.serverId) {
                const sourceCard = selectionCard == null && !componentId ?
                    current.events.findLast(candidate => candidate.selectionOrigin && candidate.components?.length)
                    : current.events.find(candidate => candidate.id === selectionCard);
                selectionOrigin = selectionContext(sourceCard?.selectionOrigin, ctx.userId);
                if (replay && selectionOrigin && selectionReplayOrigin?.channelId === selectionOrigin.channelId) {
                    selectionOrigin = selectionReplayOrigin;
                }
            }
            const payload = {...request(ctx), selectionOrigin,
                ...(replay ? {scenarioReplay: true, ...(currentDice === true ? {currentDice} : {})} : {}),
                ...(Array.isArray(faces) ? {faces} : {})};
            if (!replay && ctx.serverId && current.replayStart?.schema === 1) {
                payload.context = {...ctx, recordedCharacterIds: Object.keys(current.replayStart.characters ?? {})};
            }
            // Keep the replay anchor ahead of any replies sent while a private choice resumes.
            const anchor = selectionOrigin && session(selectionOrigin.channelId).events.at(-1)?.id;
            let delivered = 0;
            function onMessages(batch) {
                const source = selectionOrigin?.channelId === batch.channelId ? selectionOrigin : ctx;
                publishMessages(batch, source, ctx);
                delivered += batch.messages.length;
                if (activeInView()) {
                    renderStream({scrollToEnd: refs.followEnd});
                    if (batch.messages.some(message => message.destination)) syncNav();
                }
            }
            const result = componentId ? await engine.interact({...payload, componentId, values, effectCardType, effectButtonId}, onMessages)
                : await engine.execute({...payload, text}, onMessages);
            if (Array.isArray(result?.rolls)) {
                event.faces = result.rolls;
                if (!replay || currentDice === true) event.currentDice = true;
            }
            const settingsMenus = openedSettingsMenus(result);
            if (settingsMenus.length) event.settingsMenus = settingsMenus;
            replacedMenu = (result?.messages ?? []).some(message => message?.replaceMessageId != null);
            const refreshed = refreshClickedEffectCard(current.events, effectCard, componentId, result?.effectControlRefresh);
            if (refreshed >= 0) {
                replacedMenu = true;
                if (activeInView() && refs.channelId === ctx.channelId && refreshed < refs.eventCount) {
                    refs.log.children[refreshed]?.replaceWith(
                        renderMessage(current.events[refreshed], current.events[refreshed - 1]));
                }
            }
            const origin = result?.originContext;
            const originContext = origin && selectionOrigin?.channelId === origin.channelId ? selectionOrigin : null;
            if (originContext && result.privateChoice && anchor) {
                event.privateStep = {
                    ...result.privateChoice, context: originContext, privateChoice: true,
                    anchor, faces: event.faces,
                };
            }
            if (result?.initialCharacters) {
                const originSession = session(originContext?.channelId ?? ctx.channelId);
                const start = originSession.replayStart;
                if (start) originSession.replayStart = {...start, characters: {...result.initialCharacters, ...start.characters}};
            }
            const remaining = delivered ? {...result, messages: result.messages.slice(delivered)} : result;
            publishMessages(remaining, originContext ?? ctx, ctx);
            if (result?.snapshot) current.snapshot = result.snapshot;
            return result;
        } catch (error) {
            record(ctx.channelId, {type: "reply", speaker: "Simulator", error: true,
                content: String(error?.message ?? error)});
            return null;
        } finally {
            app.save();
            setBusy(false);
            if (activeInView()) {
                renderStream({scrollToEnd: choosing || !replacedMenu});
                renderInspector();
                syncNav();
                updateCommandPlaceholder(refs.input);
            }
        }
    }

    async function snapshot(ctx = context()) {
        const engine = await app.getEngine();
        await openSession(ctx, engine);
        const result = await checkpoint(ctx, engine);
        app.save();
        return result;
    }

    async function restore(value, {context: ctx = context(), clearEvents = false} = {}) {
        const engine = await app.getEngine();
        const result = await engine.restore({...request(ctx), snapshot: value});
        loaded.add(ctx.channelId);
        const current = session(ctx.channelId);
        if (clearEvents) {
            current.events = [];
            current.replayStart = value;
        }
        publishMessages(result, ctx);
        current.snapshot = result?.snapshot ?? value;
        app.save();
        if (activeInView()) {
            renderStream();
            renderInspector();
        }
        return result;
    }

    function recording(channelId = context().channelId) {
        const byAnchor = new Map();
        for (const user of app.state.users) {
            for (const event of session(dmId(user.id)).events) {
                const step = event.privateStep;
                if (step?.context.channelId !== channelId) continue;
                const batch = byAnchor.get(step.anchor) ?? [];
                batch.push({step, at: event.at});
                byAnchor.set(step.anchor, batch);
            }
        }
        const events = session(channelId).events;
        const menus = new Set(events.flatMap(event => event.settingsMenus ?? []));
        return events.flatMap(event => {
            const {text, faces, currentDice, context: origin, componentId, values, effectControl, settingsMenus} = event;
            const step = event.type === "command" || event.type === "interaction"
                ? [{text, faces, ...(currentDice === true ? {currentDice} : {}), context: origin, componentId, values, ...(effectControl === undefined ? {} : {effectControl}),
                    ...(settingsMenus?.length ? {settingsMenus} : {}),
                    ...(menus.has(settingsMenuKey(componentId)) ? {settingsMenuSource: true} : {})}]
                : [];
            return [...step, ...(byAnchor.get(event.id) ?? []).sort((a,b) => a.at - b.at).map(({step: {anchor, ...decision}}) => decision)];
        });
    }

    function select(partial, {persist = true} = {}) {
        Object.assign(app.state.selection, partial);
        const channel = context().channelId;
        session(channel).unread = false;
        currentCombatantId = undefined;
        if (persist) app.save();
        if (host?.isConnected) mount(host);
        return context();
    }

    function selectDM(userId) {
        select({serverId: null, channelId: dmId(userId), userId});
    }

    function markComponent(control, component) {
        control.dataset.avraeComponent = component.id ?? component.text;
        control.dataset.disabled = String(Boolean(component.disabled));
        control.disabled = busy || Boolean(component.disabled);
        return control;
    }

    function sendGenerated(canonical) {
        return send(prefillLocalCommand(app.state, context(), canonical));
    }

    function updateCommandPlaceholder(input) {
        const prefix = localCommandPrefix(app.state, context());
        input.placeholder = prefix === "!" ? "Enter an Avrae command" : `Enter an Avrae command (prefix ${prefix})`;
    }

    function renderComponent(component, eventId, preview) {
        const label = component.label ?? "Choose an option";
        const invoke = (text, values) => preview ? preview(component, text, values)
            : component.serverCommand ? sendGenerated(`!${component.serverCommand}`)
            : component.text ? (/^!(?:server_settings|lookup_settings)\s/.test(component.text)
                ? sendGenerated(component.text) : send(component.text))
            : run({text, componentId: component.id, values, effectCard: eventId,
                effectCardType: component.effectCardType, effectButtonId: component.effectButtonId, selectionCard: eventId});
        if (component.type === "text") {
            const form = el("form", "sim-component-control sim-setting-input");
            const input = markComponent(newTextInput(component.value ?? "", component.placeholder ?? ""), component);
            input.maxLength = 1000;
            const save = markComponent(el("button", "button primary", label), component);
            save.type = "submit";
            form.append(field(component.fieldLabel ?? label, input), save);
            form.addEventListener("submit", event => {
                event.preventDefault();
                invoke(label, [input.value]);
            });
            return form;
        }
        if (component.type === "select" || component.type === 3) {
            const select = el("select", "sim-select sim-component-select");
            select.setAttribute("aria-label", label);
            const maximum = component.max_values ?? 1;
            const multi = maximum > 1;
            select.multiple = multi;
            let selected = false;
            for (const entry of component.options ?? []) {
                const option = new Option(entry.label, entry.value, entry.default, entry.default);
                if (entry.description) option.title = entry.description;
                select.append(option);
                selected ||= Boolean(entry.default);
            }
            if (!multi && !selected) {
                const placeholder = new Option(component.placeholder ?? label, "", true, true);
                placeholder.disabled = true;
                select.prepend(placeholder);
                select.selectedIndex = 0;
            }
            markComponent(select, component);
            const control = el("div", "sim-component-control");
            control.append(field(label, select));
            if (multi) {
                control.append(markComponent(action("Apply selection", () => {
                    const options = [...select.selectedOptions];
                    if (options.length < (component.min_values ?? 1) || options.length > maximum) return;
                    invoke(`${label}: ${options.map(option => option.text).join(", ")}`, options.map(option => option.value));
                }), component));
            } else {
                select.addEventListener("change", () => {
                    const option = select.selectedOptions[0];
                    if (option) invoke(`${label}: ${option.text}`, [option.value]);
                });
            }
            return control;
        }
        if (component.type === "color") {
            const input = el("input", "sim-color-input");
            input.type = "color";
            if (/^#[a-f\d]{6}$/i.test(component.value)) input.value = component.value;
            const control = el("div", "sim-component-control sim-component-color");
            const palette = accentSwatches(input.value, color => {
                input.value = color;
                palette.update(color);
            });
            input.addEventListener("input", () => palette.update(input.value));
            for (const swatch of palette.element.querySelectorAll("button")) markComponent(swatch, component);
            const submit = action("Apply color", () => invoke(`${label}: ${input.value}`, [input.value]));
            control.append(palette.element, field(label, markComponent(input, component)), markComponent(submit, component));
            return control;
        }
        if (!component.label) return null;
        const styles = {1: "primary", 3: "sim-success", 4: "danger", primary: "primary", success: "sim-success", danger: "danger"};
        return markComponent(action(label, () => invoke(label), styles[component.style]), component);
    }

    function followMediaResize(picture) {
        const {stream, followEnd} = refs;
        if (followEnd && stream.contains(picture)) stream.scrollTop = stream.scrollHeight;
    }

    function renderMessage(event, previousEvent, preview) {
        if (event.type === "notice") {
            const notice = el("aside", "sim-notice");
            notice.append(el("span", "", event.content));
            if (event.userId) notice.append(action("Open DM", () => selectDM(event.userId)));
            return notice;
        }
        const player = ["command", "interaction"].includes(event.type);
        const rich = el("article", `sim-event ${player ? "sim-event-command" : "sim-event-reply"}`);
        const avatar = el("span", "sim-avatar", event.speaker?.slice(0, 1).toUpperCase() || "A");
        avatar.setAttribute("aria-hidden", "true");
        const body = el("div", "sim-event-body");
        const line = el("div", "sim-byline");
        line.append(el("strong", "", event.speaker ?? "Avrae"));
        if (!player && event.speaker === "Avrae") line.append(el("span", "sim-app-mark", "APP"));
        if (event.at) {
            const date = new Date(event.at);
            const time = el("time", "", clock.format(date));
            time.dateTime = date.toISOString();
            line.append(time);
        }
        body.append(line);
        if (player) body.append(el("code", "sim-command-text", displayEmoji(event.text)));
        else appendRich(body, "div", `sim-rich ${event.error ? "sim-error" : ""}`, event.content, {lists: true});
        for (const embed of event.embeds ?? (event.embed ? [event.embed] : [])) {
            body.append(embedCard(embed, followMediaResize));
        }
        if (!player && event.openCharacters === true) {
            const actions = el("div", "sim-components");
            const link = el("a", "button", "Open Characters");
            link.href = app.href("characters");
            actions.append(link);
            body.append(actions);
        }
        const download = !player ? attachedText(event) : null;
        const savedScriptId = event.textAttachment?.scriptId;
        const scriptId = typeof savedScriptId === "string" && savedScriptId
            ? savedScriptId : legacyAliasLinkId(event, previousEvent, app.state.scripts);
        if (typeof event.textAttachment?.scenarioAlias === "string") {
            const details = el("details");
            details.append(el("summary", "", "View scenario alias"), el("code", "sim-command-text", event.textAttachment.scenarioAlias));
            body.append(details);
        } else if (download !== null || scriptId) {
            const attachments = el("div", "sim-components");
            if (scriptId && app.state.scripts.some(script => script.id === scriptId && script.kind === "alias")) {
                const link = el("a", "button", "Open alias in Scripts");
                link.href = app.href("scripts", {scriptId});
                link.addEventListener("click", event => {
                    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
                    event.preventDefault();
                    app.navigate("scripts", {scriptId});
                });
                attachments.append(link);
            } else if (scriptId) {
                attachments.append(el("span", "muted", "Alias unavailable in Scripts"));
            } else {
                attachments.append(action("Download output.txt", () => downloadCommandOutput(download)));
            }
            body.append(attachments);
        }
        const components = componentsFor(event).filter(component => !component.hidden);
        if (components.length) {
            const group = el("div", "sim-components");
            for (const component of components) {
                const control = renderComponent(component, event.id, preview);
                if (control) group.append(control);
            }
            if (group.childElementCount) body.append(group);
        }
        rich.append(avatar, body);
        return rich;
    }

    function runSample({serverCommand}) {
        if (!serverCommand) return;
        if (!serverCommand.startsWith("multiline\n")) return sendGenerated("!" + serverCommand);
        const ctx = context();
        if (session().state?.active) {
            app.notify("An encounter is already active. Use the inspector or end it with " + prefillLocalCommand(app.state, ctx, "!i end") + ".");
            return;
        }
        const lines = ("!" + serverCommand).split("\n");
        return send(lines.map(line => prefillLocalCommand(app.state, ctx, line)).join("\n"));
    }

    // Keep the permanent examples outside the list indexed by the worker's live card updates.
    function mountShowcase(room, ctx) {
        const examples = el("section", "sim-examples");
        examples.setAttribute("aria-label", "Built-in examples");
        const index = showcaseRooms[0];
        const open = entry => select({channelId: entry.id});
        if (room !== index) {
            const heading = el("div", "sim-example-heading");
            heading.append(el("strong", "", room.summary), action("# start-here", () => open(index)));
            examples.append(heading);
        }
        refs.samples = showcaseEvents(room, ctx, app.state.scripts);
        for (const [i, event] of refs.samples.entries()) {
            if (event.editableCard) {
                const update = controlPreview();
                const card = el("div", "sim-control-preview");
                card.setAttribute("aria-live", "polite");
                const preview = (...args) => card.replaceChildren(embedCard(update(...args)));
                preview();
                examples.append(renderMessage(event, null, preview), card);
                continue;
            }
            examples.append(renderMessage(event, refs.samples[i - 1], runSample));
        }
        if (room === index) {
            const links = el("nav", "sim-example-directory");
            links.setAttribute("aria-label", "Showcase channels");
            for (const entry of showcaseRooms.slice(1)) {
                const link = action("", () => open(entry));
                link.append(el("strong", "", "# " + entry.name), el("span", "muted", entry.summary));
                links.append(link);
            }
            examples.append(links);
        } else if (room.name === "syntax-lab") {
            const lab = el("section", "sim-syntax-lab");
            examples.append(lab);
            mountSyntaxLab(lab).catch(() => lab.replaceChildren(el("p", "sim-error", "Could not load syntax languages.")));
        } else if (room.name === "formatting") {
            const details = el("details", "sim-emoji-reference");
            details.append(el("summary", "", `All ${emojiNames.length} emoji shortcuts`));
            details.addEventListener("toggle", () => {
                const list = el("div", "sim-emoji-grid");
                for (const name of emojiNames) {
                    const item = el("span");
                    const token = ":" + name + ":";
                    item.append(displayEmoji(token) + " ", el("code", "", token));
                    list.append(item);
                }
                details.append(list);
            }, {once: true});
            examples.append(details);
        }
        refs.log = el("div", "sim-live-tests");
        refs.stream.append(examples, refs.log);
    }

    async function mountSyntaxLab(lab) {
        const {syntax} = await import("../vendor/syntax.js");
        await loadExtraGrammars(syntax);
        const languages = syntax.listLanguages().sort();
        const menu = optionList([...new Set(["text", ...Object.keys(codeSamples), "python3", "draconic", "py", "md", "yml", ...languages])]
            .map(name => ({id: name, name})), "swift");
        const source = el("textarea");
        source.rows = 6;
        source.maxLength = 10000;
        source.spellcheck = false;
        source.autocapitalize = "off";
        source.value = codeSamples.swift;
        const result = el("div");
        const render = () => result.replaceChildren(codeBlock(source.value, menu.value));
        menu.addEventListener("change", () => {
            const preset = codeSamples[menu.value];
            if (preset && (!source.value || Object.values(codeSamples).includes(source.value))) source.value = preset;
            render();
        });
        const row = el("div", "sim-quick-actions");
        row.append(field(`Language (${languages.length} bundled, plus aliases)`, menu), action("Preview", render, "primary"));
        lab.append(row, field("Source code", source), result);
        render();
    }

    function renderStream({scrollToEnd = true} = {}) {
        if (!activeInView()) return;
        const ctx = context();
        const current = session(ctx.channelId);
        if (current.events.length) {
            const last = refs.eventCount && current.events[refs.eventCount - 1];
            if (!last || last.id !== refs.lastEventId) {
                refs.log.replaceChildren();
                refs.eventCount = 0;
            }
            for (let index = refs.eventCount; index < current.events.length; index++) {
                refs.log.append(renderMessage(current.events[index], current.events[index - 1]));
            }
            refs.eventCount = current.events.length;
            refs.lastEventId = current.events.at(-1).id;
            if (scrollToEnd) {
                refs.followEnd = true;
                refs.stream.scrollTop = refs.stream.scrollHeight;
            }
        } else if (refs.samples.length) {
            refs.log.replaceChildren();
            refs.eventCount = 0;
            refs.lastEventId = null;
            refs.followEnd = false;
            refs.stream.scrollTop = 0;
        } else {
            refs.log.replaceChildren();
            refs.eventCount = 0;
            refs.lastEventId = null;
            const welcome = el("section", "sim-welcome");
            const headingText = !ctx.channelId ? "No channel selected" : ctx.serverId ? `# ${ctx.channelName}` : "Direct message with Avrae";
            const instructions = !ctx.channelId ? "Create a channel to start a transcript." : ctx.serverId
                ? "Run a command to start this channel’s transcript."
                : "Try a private command here. Alias error messages from other channels also appear here.";
            welcome.append(el("span", "sim-welcome-icon", ctx.serverId ? "#" : "✉"),
                el("h2", "", headingText), el("p", "muted", instructions));
            welcome.querySelector("h2").title = ctx.channelName || "";
            const examples = el("div", "sim-quick-actions");
            if (!ctx.channelId) {
                examples.append(action("Create channel", () => createDialog("channel"), "primary"));
            } else {
                for (const text of ctx.serverId ? ["!r 1d20+5", "!init begin", "!help"] : ["!r 1d20+5", "!help"]) {
                    examples.append(action(prefillLocalCommand(app.state, ctx, text), () => sendGenerated(text), "sim-command-button"));
                }
                if (ctx.serverId) examples.append(action("Run sample encounter",
                    () => app.navigate("scenarios", {recordId: "demo-mending"}), "sim-sample-button"));
            }
            welcome.append(examples);
            refs.stream.append(welcome);
        }
        refs.copy.disabled = !current.events.length && !refs.samples.length;
        refs.clear.disabled = busy || !current.events.length;
    }

    function newTextInput(value = "", placeholder = "") {
        const control = el("input", "");
        control.type = "text";
        control.value = value;
        control.placeholder = placeholder;
        return control;
    }

    function createDialog(kind, record = null) {
        if (record && protectedRoom(kind, record.id)) return;
        const dialog = el("dialog", "sim-dialog panel");
        const form = el("form", "sim-dialog-form");
        const input = newTextInput(record?.name);
        const status = el("p", "sim-error");
        status.setAttribute("role", "alert");
        input.required = true;
        input.maxLength = 40;
        const footer = el("div", "sim-quick-actions");
        const save = el("button", "button primary", record ? "Save name" : "Create");
        footer.append(action("Cancel", () => dialog.close()), save);
        const title = el("h2", "", record ? `Rename ${kind}` : `Create a ${kind}`);
        title.id = "sim-name-dialog-title";
        dialog.setAttribute("aria-labelledby", title.id);
        form.append(title,
            field(kind === "persona" ? "Display name" : "Name", input), status, footer);
        form.addEventListener("submit", event => {
            event.preventDefault();
            const name = input.value.trim();
            if (!name) {
                status.textContent = "Enter a name.";
                return;
            }
            const ctx = context();
            const list = kind === "server" ? app.state.servers : kind === "channel"
                ? app.state.channels.filter(c => c.serverId === (record?.serverId ?? ctx.serverId)) : app.state.users;
            if (list.some(entry => entry.id !== record?.id && entry.name.toLocaleLowerCase() === name.toLocaleLowerCase())) {
                status.textContent = "That name is already in use.";
                return;
            }
            if (record) {
                record.name = name;
                app.save();
                dialog.close();
                syncNav();
                const [channel, server] = roomLabels(context());
                refs.channelHeading.textContent = refs.channelHeading.title = channel;
                refs.serverHeading.textContent = refs.serverHeading.title = server;
                if (!session().events.length) renderStream();
                refs.nav.querySelector(`[aria-label="Rename ${kind}"]`)?.focus({preventScroll: true});
                return;
            }
            const id = app.id();
            if (kind === "server") {
                const channelId = app.id();
                app.state.servers.push({id, name});
                app.state.channels.push({id: channelId, serverId: id, name: "general"});
                select({serverId: id, channelId});
            } else if (kind === "channel") {
                app.state.channels.push({id, serverId: ctx.serverId, name});
                select({channelId: id});
            } else {
                app.state.users.push({id, name, characterId: null});
                if (ctx.serverId) select({userId: id});
                else selectDM(id);
            }
            dialog.close();
        });
        dialog.append(form);
        document.body.append(dialog);
        dialog.addEventListener("close", () => dialog.remove(), {once: true});
        dialog.showModal();
        input.focus();
        if (record) input.select();
    }

    function confirmManagement(title, description, label, perform) {
        if (busy || app.scenarioReplayChannelId) {
            app.notify("Wait for the current playtest activity to finish.");
            return;
        }
        const dialog = el("dialog", "sim-dialog sim-management-dialog panel");
        const heading = el("h2", "", title);
        heading.id = "sim-management-title";
        dialog.setAttribute("aria-labelledby", heading.id);
        const status = el("p", "sim-error");
        status.setAttribute("role", "alert");
        const choices = el("div", "sim-quick-actions");
        const cancel = action("Cancel", () => dialog.close());
        const confirm = action(label, async () => {
            if (busy || app.scenarioReplayChannelId) {
                status.textContent = "Wait for the current playtest activity to finish.";
                return;
            }
            status.textContent = "";
            cancel.disabled = confirm.disabled = true;
            setBusy(true, {focusInput: false});
            try {
                await perform();
                dialog.close();
            } catch (error) {
                status.textContent = String(error?.message ?? error);
                cancel.disabled = confirm.disabled = false;
            } finally {
                setBusy(false, {focusInput: false});
            }
        }, "danger");
        choices.append(cancel, confirm);
        dialog.append(heading, el("p", "muted", description), status, choices);
        dialog.addEventListener("cancel", event => {
            if (confirm.disabled) event.preventDefault();
        });
        dialog.addEventListener("close", () => dialog.remove(), {once: true});
        document.body.append(dialog);
        dialog.showModal();
        cancel.focus();
    }

    function clearTranscript() {
        const ctx = context();
        const current = session(ctx.channelId);
        if (!current.events.length) return;
        const description = showcaseRoom(ctx.channelId)
            ? "This removes your test messages and command history. The built-in examples and encounter stay in place."
            : "This removes messages and command history from this conversation.";
        confirmManagement("Clear transcript?", description, "Clear transcript", async () => {
            const engine = await app.getEngine();
            await openSession(ctx, engine);
            // Every chooser is keyed by its player and channel. The initiating log entry owns the prompt below it.
            let sender = ctx;
            for (const event of current.events) {
                if (event.context) sender = event.context;
                const cancel = componentsFor(event).find(({id, disabled}) => !disabled && /^choose:[^:]+:cancel$/.test(id));
                if (cancel) await engine.interact({...request(sender), componentId: cancel.id,
                    selectionOrigin: selectionContext(event.selectionOrigin, sender.userId)});
            }
            const result = await checkpoint(ctx, engine);
            current.events = [];
            current.replayStart = result?.snapshot ?? null;
            if (activeInView() && refs.channelId === ctx.channelId) {
                refs.resetHistory();
                renderStream();
            }
            await app.save();
            app.notify("Transcript cleared.");
        });
    }

    function deleteRoom(kind) {
        const ctx = context();
        if (!ctx.serverId || (kind === "channel" && !ctx.channelId)) return;
        const deletingServer = kind === "server";
        if (protectedRoom(kind, deletingServer ? ctx.serverId : ctx.channelId)) return;
        const label = deletingServer ? ctx.serverName : `#${ctx.channelName}`;
        const description = deletingServer
            ? "This removes the server, its channels, transcripts, encounters, and server scripts."
            : "This removes the channel, its transcript, and its encounter.";
        confirmManagement(`Delete ${label}?`, description, `Delete ${kind}`, async () => {
            const state = app.state;
            const serverIds = deletingServer ? [ctx.serverId] : [];
            const remove = state.channels.filter(channel => deletingServer ? channel.serverId === ctx.serverId : channel.id === ctx.channelId);
            const channelIds = remove.map(channel => channel.id);
            const removed = new Set(channelIds);
            const remaining = state.channels.filter(channel => !removed.has(channel.id));
            const retainedScopes = new Set(remaining.map(channel => channel.characterScope));
            const characterScopes = [...new Set(remove.map(channel => channel.characterScope))]
                .filter(scope => scope && !retainedScopes.has(scope));
            await app.purgePlaytest({channelIds, serverIds, characterScopes});
            for (const id of removed) {
                loaded.delete(id);
                delete state.sessions[id];
            }
            state.channels = remaining;
            if (deletingServer) {
                state.servers = state.servers.filter(server => server.id !== ctx.serverId);
                for (const user of state.users) user.serverRoles = normalizePlayerRoles(user.serverRoles, state.servers);
                state.scripts = state.scripts?.filter(script => script.scope !== "server" || script.serverId !== ctx.serverId) ?? [];
            }
            normalizeCharacterOwnership(state);
            const nextServer = deletingServer ? state.servers[0]?.id ?? null : ctx.serverId;
            const channelId = nextServer ? remaining.find(channel => channel.serverId === nextServer)?.id ?? "" : dmId(ctx.userId);
            select({serverId: nextServer, channelId}, {persist: false});
            await app.save();
            app.notify(deletingServer ? "Server deleted." : "Channel deleted.");
        });
    }

    function renderNavigation() {
        const ctx = context();
        const rail = el("nav", "sim-nav panel");
        rail.id = "sim-navigation-panel";
        rail.setAttribute("aria-label", "Simulated Discord");
        const go = callback => {
            if (smallScreen?.matches) panelStates().nav = false;
            callback();
        };
        const newServer = action("New", () => createDialog("server"), "sim-small-button");
        newServer.setAttribute("aria-label", "Create server");
        function managementActions(add, name, room) {
            const controls = el("div", "sim-quick-actions sim-nav-controls");
            controls.append(add);
            if (room && protectedRoom(name, room.id)) {
                controls.prepend(el("span", "muted sim-built-in", "Built-in"));
            } else if (room) {
                const editLabel = `Rename ${name}`;
                const rename = action("✎", () => createDialog(name, room), "sim-add");
                rename.setAttribute("aria-label", editLabel);
                rename.title = editLabel;
                const label = `Delete ${name}`;
                const remove = action("×", () => deleteRoom(name), "sim-add danger");
                remove.setAttribute("aria-label", label);
                remove.title = label;
                controls.append(rename, remove);
            }
            return controls;
        }
        const server = app.state.servers.find(item => item.id === ctx.serverId);
        rail.append(heading("Server", managementActions(newServer, "server", server)));
        const servers = optionList(app.state.servers, ctx.serverId, "Direct messages");
        servers.setAttribute("aria-label", "Server");
        servers.addEventListener("change", () => {
            if (!servers.value) return selectDM(ctx.userId);
            const channel = app.state.channels.find(entry => entry.serverId === servers.value);
            select({serverId: servers.value, channelId: channel?.id});
        });
        rail.append(servers);
        if (ctx.serverId) {
            const addChannel = action("+", () => createDialog("channel"), "sim-add");
            addChannel.setAttribute("aria-label", "Create channel");
            const current = app.state.channels.find(item => item.id === ctx.channelId);
            rail.append(heading("Channels", managementActions(addChannel, "channel", current), "sim-nav-section"));
            const channels = el("div", "sim-nav-list");
            for (const channel of app.state.channels.filter(entry => entry.serverId === ctx.serverId)) {
                const label = `#  ${channel.name}`;
                const link = action("", () => go(() => select({channelId: channel.id})), "sim-nav-item");
                link.append(el("span", "sim-nav-label", label));
                link.title = label;
                if (channel.id === ctx.channelId) link.setAttribute("aria-current", "page");
                channels.append(link);
            }
            rail.append(channels);
        }
        rail.append(heading("Direct messages", null, "sim-nav-section"));
        const dms = el("div", "sim-nav-list");
        for (const user of app.state.users) {
            const unread = session(dmId(user.id)).unread;
            const link = action("", () => go(() => selectDM(user.id)), "sim-nav-item sim-dm-item");
            link.append(el("span", "sim-nav-label", `${user.name}${unread ? " •" : ""}`));
            link.title = user.name;
            if (unread) {
                link.classList.add("sim-unread");
                link.setAttribute("aria-label", `${user.name}, unread direct messages`);
            }
            if (ctx.channelId === dmId(user.id)) link.setAttribute("aria-current", "page");
            dms.append(link);
        }
        rail.append(dms);
        return rail;
    }

    function syncNav() {
        const rail = renderNavigation();
        rail.inert = !panelStates().nav;
        const scrollTop = refs.nav.scrollTop;
        refs.nav.replaceWith(rail);
        refs.nav = rail;
        rail.scrollTop = scrollTop;
    }

    function selectSheet(characterId) {
        // A command can change the scope without remounting the composer.
        const ctx = context();
        const copied = app.state.channels.find(row => row.id === ctx.channelId)?.characterScope;
        const {channel, server} = ctx.characterBindings;
        const scope = channel ? "channel" : server ? "server" : null;
        if (!scope && !copied) return activateCharacter(app.state, ctx.userId, characterId);
        if (characterId && !app.state.characters.some(sheet => sheet.id === characterId && sheet.ownerId === ctx.userId)) {
            throw new Error("Assign the character to this player in Characters first.");
        }
        if (!scope) {
            (session(ctx.channelId).activeCharacters ??= {})[ctx.userId] = characterId;
        } else if (copied) {
            updateScenarioCharacterBinding(app.state, ctx.userId, session(ctx.channelId), {scope, characterId});
        } else {
            updateCharacterBinding(app.state, ctx.userId, ctx.serverId, ctx.channelId, {scope, characterId});
        }
    }

    function renderPersona() {
        const ctx = context();
        const identity = el("div", "sim-persona");
        const players = optionList(app.state.users, ctx.userId);
        players.addEventListener("change", () => {
            if (ctx.serverId) select({userId: players.value});
            else selectDM(players.value);
        });
        const copied = app.state.channels.find(row => row.id === ctx.channelId)?.characterScope;
        const selectable = selectableCharacters(app.state, ctx.userId);
        const sheets = optionList(copied ? selectable.filter(sheet => sheet.ownerId === ctx.userId) : selectable,
            ctx.characterId, "No character");
        sheets.setAttribute("aria-label", "Active character");
        sheets.addEventListener("change", () => {
            try {
                selectSheet(sheets.value || null);
                sheets.value = context().characterId ?? "";
                app.save();
            } catch (error) {
                sheets.value = context().characterId ?? "";
                app.notify(String(error?.message ?? error), "error");
            }
        });
        function withCreate(label, select, title, callback) {
            const group = el("div", "sim-identity-choice");
            const add = action("+", callback, "sim-add");
            add.title = title;
            add.setAttribute("aria-label", title);
            group.append(field(label, select), add);
            return group;
        }
        identity.append(withCreate("Send as", players, "New persona", () => createDialog("persona")),
            withCreate("Active character", sheets, "New character", () => app.navigate("characters",
                {create: true, assignUserId: ctx.userId})));
        return identity;
    }

    async function edit(patch, id, metadata) {
        if (busy) return;
        if (app.scenarioReplayChannelId) return app.notify("Wait for the scenario replay to finish.");
        const ctx = context();
        setBusy(true);
        try {
            const engine = await app.getEngine();
            await openSession(ctx, engine);
            const result = await engine.editCombatant({...request(ctx), id, patch, metadata});
            publishMessages(result, ctx);
            if (result?.snapshot) session(ctx.channelId).snapshot = result.snapshot;
            await app.save();
            if (activeInView()) {
                renderStream();
                renderInspector();
            }
            if (!result?.messages?.some(message => message.error)) {
                app.notify(metadata ? "Encounter metadata updated." : "Combatant updated.");
            }
        } catch (error) {
            app.notify(String(error?.message ?? error));
        } finally {
            setBusy(false);
        }
    }

    function statInput(value, type = "number") {
        const input = newTextInput(value ?? "");
        input.type = type;
        return input;
    }

    function combatantEditor(combatant) {
        const form = el("form", "sim-combatant-form");
        const specs = [["name", "Name", "text"], ["hp", "HP"], ["maxHp", "Max HP"],
            ["tempHp", "Temp HP"], ["ac", "AC"], ["initiative", "Initiative"], ["note", "Notes", "text"]];
        const entries = [];
        for (const [key, caption, type] of specs) {
            const input = statInput(combatant[key], type);
            const label = field(caption, input);
            if (key === "name" || key === "note") label.classList.add("sim-field-wide");
            if (key === "name") input.required = true;
            entries.push({key, input});
            form.append(label);
        }
        const hidden = el("input");
        hidden.type = "checkbox";
        hidden.checked = Boolean(combatant.isHidden);
        const hiddenLabel = el("label", "sim-checkbox-row");
        hiddenLabel.append(hidden, el("span", "", "Private combatant"));
        const footer = el("div", "sim-quick-actions sim-field-wide");
        footer.append(el("button", "button primary", "Apply edits"));
        form.append(hiddenLabel, footer);
        form.addEventListener("submit", event => {
            event.preventDefault();
            const patch = {};
            for (const {key, input} of entries) {
                if (input.type === "number" && input.value === "") continue;
                const value = input.type === "number" ? Number(input.value) : input.value.trim();
                if (value !== (combatant[key] ?? "")) patch[key] = value;
            }
            if (hidden.checked !== Boolean(combatant.isHidden)) patch.isHidden = hidden.checked;
            if (Object.keys(patch).length) edit(patch, combatant.id);
        });
        return form;
    }

    function metadataSection(metadata) {
        const details = el("details", "sim-inspect-details");
        details.append(el("summary", "", "Initiative metadata"));
        const list = el("dl", "sim-metadata");
        const form = el("form", "sim-meta-form");
        const key = newTextInput("", "map");
        key.required = true;
        const value = el("textarea");
        value.placeholder = 'JSON value or plain text';
        value.rows = 3;
        for (const [name, item] of Object.entries(metadata ?? {})) {
            const term = el("dt", "", name);
            const definition = el("dd");
            const serialized = typeof item === "string" ? item : JSON.stringify(item, null, 2);
            definition.append(el("code", "", serialized));
            const tools = el("div", "sim-quick-actions");
            tools.append(action("Edit", () => {
                key.value = name;
                value.value = serialized;
                value.focus();
            }, "sim-small-button"), action("Remove", () => edit(undefined, undefined, {key: name, value: null}),
                "sim-small-button"));
            definition.append(tools);
            list.append(term, definition);
        }
        form.append(field("Key", key), field("Value", value), el("button", "button", "Save metadata"));
        form.addEventListener("submit", event => {
            event.preventDefault();
            const trimmed = key.value.trim();
            if (!trimmed) return;
            // Avrae stores metadata as strings. Preserve JSON syntax and literal text exactly.
            edit(undefined, undefined, {key: trimmed, value: value.value});
        });
        if (list.childElementCount) details.append(list);
        details.append(form);
        return details;
    }

    function renderInspector() {
        if (!activeInView()) return;
        const {state} = session();
        const wrap = refs.inspectorContent;
        wrap.replaceChildren();
        if (!context().serverId || !context().channelId) {
            wrap.append(el("p", "muted", "Open a server channel to inspect initiative."));
            return;
        }
        if (!state?.active && !state?.combatants?.length) {
            wrap.append(el("p", "muted", "No encounter is active in this channel."),
                action("Begin initiative", () => sendGenerated("!init begin")));
            return;
        }
        if (state.round != null) wrap.append(el("p", "sim-round", `Round ${state.round}`));
        const combatants = Array.isArray(state.combatants) ? state.combatants : [];
        const list = el("div", "sim-roster");
        for (const combatant of combatants) {
            const active = combatant.contractId ?? combatant.id;
            const button = action("", () => {
                currentCombatantId = currentCombatantId === active ? undefined : active;
                renderInspector();
            }, "sim-combatant");
            const top = el("div", "sim-combatant-top");
            top.append(el("strong", "", combatant.name), el("span", "sim-init-number", combatant.initiative ?? "—"));
            button.append(top);
            const extras = [combatant.hp != null ? `${combatant.hp}${combatant.maxHp == null ? "" : `/${combatant.maxHp}`} HP` : "",
                combatant.tempHp ? `${combatant.tempHp} temp HP` : "", combatant.active ? "Active turn" : "",
                combatant.isHidden ? "Private" : ""];
            button.append(el("span", "sim-vitals", extras.filter(Boolean).join(" · ")));
            button.classList.toggle("sim-turn-active", Boolean(combatant.active));
            button.setAttribute("aria-expanded", String(currentCombatantId === active));
            list.append(button);
            if (currentCombatantId === active) {
                const detail = el("section", "sim-combatant-detail");
                detail.append(combatantEditor(combatant));
                for (const key of ["actions", "effects"]) {
                    if (combatant[key]?.length) detail.append(el("p", "sim-vitals", `${key === "actions" ? "Actions" : "Effects"} · ${combatant[key].join(", ")}`));
                }
                const raw = el("details", "sim-inspect-details");
                raw.append(el("summary", "", "Native details"));
                raw.addEventListener("toggle", () => {
                    raw.append(codeBlock(JSON.stringify(combatant.details ?? combatant, null, 2), "json"));
                }, {once: true});
                detail.append(raw);
                list.append(detail);
            }
        }
        if (combatants.length) wrap.append(list);
        else wrap.append(el("p", "muted", "Initiative is open. Join with an active character or add a combatant."));
        wrap.append(metadataSection(state.metadata));
        const commands = el("div", "sim-quick-actions");
        commands.append(action("Next turn", () => sendGenerated("!init next")), action("Join", () => sendGenerated("!init join")));
        wrap.append(commands);
    }

    async function copyTranscript() {
        const log = [...refs.samples, ...session().events].map(event => `[${event.speaker ?? "Simulator"}] ${eventMessage(event)}`).join("\n\n");
        try {
            await navigator.clipboard.writeText(log);
            app.notify("Transcript copied.");
        } catch {
            const output = el("textarea");
            output.value = log;
            output.readOnly = true;
            const dialog = el("dialog", "sim-dialog panel");
            dialog.append(el("h2", "", "Copy transcript"), output, action("Close", () => dialog.close()));
            dialog.addEventListener("close", () => dialog.remove(), {once: true});
            document.body.append(dialog);
            dialog.showModal();
            output.select();
        }
    }

    function mount(container) {
        cancelDrawerDrag?.();
        host = container;
        const launch = app.params && app.params !== appliedParams ? app.params : null;
        let command = launch?.command;
        if (launch) {
            appliedParams = launch;
            for (const key of ["serverId", "channelId", "userId"]) {
                if (Object.hasOwn(launch, key)) app.state.selection[key] = launch[key];
            }
            const sheet = app.state.characters.find(item => item.id === launch.characterId);
            if (sheet) {
                const players = app.state.users;
                const player = players.find(item => item.id === sheet.ownerId)
                    ?? players.find(item => item.id === app.state.selection.userId) ?? players[0];
                if (player) {
                    app.state.selection.userId = player.id;
                    try {
                        selectSheet(sheet.id);
                        app.save();
                    } catch (error) {
                        app.notify(error.message, "error");
                        command = "";
                    }
                }
            }
        }
        const ctx = context();
        const active = session(ctx.channelId);
        const root = el("section", "sim-workspace");
        root.dataset.density = app.state.preferences?.playtestDensity || "standard";
        const nav = renderNavigation();
        const chat = el("section", "sim-channel panel");
        const header = el("header", "sim-channel-header");
        function sidebarToggle(side, controls) {
            const toggle = action("", () => setPanel(side, !panelStates()[side]), "sim-small-button sim-sidebar-toggle");
            const icon = el("span", `sim-sidebar-icon sim-sidebar-${side}`);
            icon.setAttribute("aria-hidden", "true");
            toggle.append(icon);
            toggle.setAttribute("aria-controls", controls);
            return toggle;
        }
        const navToggle = sidebarToggle("nav", nav.id);
        const inspectToggle = sidebarToggle("inspector", "sim-inspector-panel");
        const title = el("div", "sim-channel-title");
        const [channelLabel, serverLabel] = roomLabels(ctx);
        const channelHeading = el("h2", "", channelLabel);
        channelHeading.title = channelLabel;
        const serverHeading = el("p", "muted", serverLabel);
        serverHeading.title = serverLabel;
        title.append(channelHeading, serverHeading);
        const tools = el("div", "sim-channel-tools");
        const copy = action("Copy", copyTranscript, "sim-small-button");
        copy.setAttribute("aria-label", "Copy transcript");
        copy.title = "Copy transcript";
        const clear = action("Clear", clearTranscript, "sim-small-button");
        clear.setAttribute("aria-label", "Clear transcript");
        clear.title = "Clear transcript";
        const saves = action("Save", () => app.navigate("scenarios",
            {channelId: ctx.channelId, action: "save"}), "sim-small-button");
        saves.setAttribute("aria-label", "Save encounter");
        saves.title = "Save encounter";
        saves.hidden = !ctx.serverId || !ctx.channelId;
        tools.append(copy, saves, clear, inspectToggle);
        header.append(navToggle, title, tools);
        const stream = el("div", "sim-stream");
        stream.setAttribute("role", "log");
        stream.setAttribute("aria-label", "Command transcript");
        stream.tabIndex = 0;
        stream.addEventListener("scroll", () => {
            if (refs.stream === stream) refs.followEnd = stream.scrollHeight - stream.clientHeight - stream.scrollTop <= 2;
        }, {passive: true});
        const composer = el("div", "sim-composer");
        composer.append(renderPersona());
        const form = el("form", "sim-send-form");
        const input = el("textarea", "sim-command-input");
        input.setAttribute("aria-label", "Avrae command");
        updateCommandPlaceholder(input);
        input.rows = 1;
        input.wrap = "off";
        input.maxLength = 20000;
        input.required = true;
        input.autocomplete = "off";
        input.autocapitalize = "off";
        input.spellcheck = false;
        input.disabled = !ctx.channelId;
        if (command) input.value = prefillLocalCommand(app.state, ctx, command);
        const sendButton = el("button", "button primary", "Send");
        sendButton.type = "submit";
        form.append(input, sendButton);
        form.addEventListener("submit", event => {
            event.preventDefault();
            if (event.submitter !== sendButton) return;
            const text = input.value.trim();
            if (!text || busy || !ctx.channelId) return;
            send(text, {fromComposer: true});
            if (!app.scenarioReplayChannelId) {
                resetHistory(text);
                input.value = "";
            }
        });
        input.addEventListener("keydown", event => {
            if (event.key !== "Enter" || mobileComposer() || event.shiftKey || event.isComposing || event.keyCode === 229
                || event.ctrlKey || event.metaKey || event.altKey) return;
            event.preventDefault();
            if (!input.readOnly) form.requestSubmit(sendButton);
        });
        const resetHistory = bindCommandHistory(input, () => session(ctx.channelId).events
            .filter(event => event.type === "command").map(event => event.text));
        composer.append(form);
        chat.append(header, stream, composer);
        const inspector = el("aside", "sim-inspector panel");
        inspector.id = "sim-inspector-panel";
        inspector.setAttribute("aria-label", "Combatant inspector");
        const inspectorContent = el("div", "sim-inspector-content");
        inspector.append(heading("Encounter inspector", null), inspectorContent);
        root.append(nav, chat, inspector);
        container.replaceChildren(root);
        refs = {root, nav, inspector, header, channelHeading, serverHeading, stream, log: stream, samples: [], copy, clear, input,
            send: sendButton, resetHistory, inspectorContent, toggles: {nav: navToggle, inspector: inspectToggle},
            channelId: ctx.channelId, eventCount: 0, lastEventId: null};
        const room = showcaseRoom(ctx.channelId);
        if (room) mountShowcase(room, ctx);
        app.syncShowcaseRoute?.(room);
        cancelDrawerDrag = bindMobileDrawers(root);
        syncComposerKeys();
        syncPanels();
        renderStream({scrollToEnd: !room});
        renderInspector();
        sendButton.disabled = busy || !ctx.channelId;
        input.readOnly = busy;
        if (ctx.channelId && !loaded.has(ctx.channelId) && (active.snapshot || app.state.avraeRuntime) && !busy) {
            app.getEngine().then(engine => openSession(ctx, engine)).then(() => {
                if (context().channelId === ctx.channelId) renderInspector();
            }).catch(error => app.notify(String(error?.message ?? error)));
        }
    }

    app.chat = {context, session, send, snapshot, restore, recording, select, mount,
        interact: (componentId, options = {}) => run({componentId, ...options})};
    return app.chat;
}

export function renderChat(root, app) {
    ensureChat(app).mount(root);
}
