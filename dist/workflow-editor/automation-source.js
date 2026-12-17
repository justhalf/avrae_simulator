/* Source locations and narrow, semantic YAML cleanup for the automation editor. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PrestiAutomationSource = api;
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  'use strict';

  function lineStarts(text) {
    const starts = [0];
    for (let i = 0; i < text.length; i++) {
      if (text[i] === '\r' && text[i + 1] === '\n') i++;
      else if (text[i] !== '\r' && text[i] !== '\n') continue;
      starts.push(i + 1);
    }
    return starts;
  }

  function atOffset(starts, offset) {
    let lo = 0, hi = starts.length;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >>> 1;
      if (starts[mid] > offset) hi = mid;
      else lo = mid;
    }
    return { line: lo + 1, column: offset - starts[lo] + 1 };
  }

  function fromMark(text, error, yaml) {
    const message = error.reason || error.message;
    if (!Number.isInteger(error.mark?.position)) return { severity: 'error', message };
    let from = Math.max(0, Math.min(text.length, error.mark.position));
    if (yaml && message === 'duplicated mapping key') {
      const node = indexSource(text, yaml).keyAt(from);
      if (node) return { severity: 'error', message, from: node.from, to: node.to, ...atOffset(lineStarts(text), node.from) };
    }
    const character = text.codePointAt(from);
    const to = character === undefined ? from : from + (character > 0xffff ? 2 : 1);
    return { severity: 'error', message, from, to, ...atOffset(lineStarts(text), from) };
  }

  // Only call after the same parser has accepted the source. Skip trivia between
  // flow tokens, never inside a scalar, to locate delimiters not emitted as events.
  function afterTrivia(source, start) {
    let pos = start;
    while (pos < source.length) {
      if (/\s/.test(source[pos])) pos++;
      else if (source[pos] === '#') {
        while (pos < source.length && source[pos] !== '\n' && source[pos] !== '\r') pos++;
      } else break;
    }
    return pos;
  }

  function indexSource(source, yaml, events = yaml.parseEvents(source)) {
    const index = new Map(), keys = [], anchors = new Map(), aliases = [], starts = lineStarts(source);
    let cursor = 1;
    function read(path, fallback = 0) {
      const event = events[cursor++];
      let from = fallback, to = fallback, name, binding;
      if (event.anchorStart >= 0 && event.type !== yaml.EVENT_ALIAS) {
        binding = { path, offset: event.anchorStart };
        anchors.set(source.slice(event.anchorStart, event.anchorEnd), binding);
      }
      if (event.type === yaml.EVENT_SCALAR) {
        if (event.valueStart >= 0) {
          from = event.valueStart;
          to = event.valueEnd;
          if (event.style === yaml.SCALAR_STYLE_SINGLE_QUOTED || event.style === yaml.SCALAR_STYLE_DOUBLE_QUOTED) {
            from--;
            to++;
          } else if ((event.style === yaml.SCALAR_STYLE_LITERAL_BLOCK || event.style === yaml.SCALAR_STYLE_FOLDED_BLOCK)
              && (source[fallback] === '|' || source[fallback] === '>')) {
            from = fallback;
          }
        }
        name = yaml.getScalarValue(source, event);
        if (binding) binding.name = name;
      } else if (event.type === yaml.EVENT_ALIAS) {
        from = event.anchorStart - 1;
        to = event.anchorEnd;
        binding = anchors.get(source.slice(event.anchorStart, event.anchorEnd));
        if (binding) {
          name = binding.name;
          aliases.push({ path, target: binding.path, anchorOffset: binding.offset, from, to });
        }
      } else if (event.type === yaml.EVENT_MAPPING || event.type === yaml.EVENT_SEQUENCE) {
        from = event.start;
        to = from + 1;
        const flow = event.style === yaml.COLLECTION_STYLE_FLOW;
        const pairs = [];
        let indexInList = 0;
        while (events[cursor]?.type !== yaml.EVENT_POP) {
          if (event.type === yaml.EVENT_MAPPING) {
            const key = read(null, to);
            const childPath = path && typeof key.name === 'string' ? [...path, key.name] : null;
            let valueStart = afterTrivia(source, key.to);
            if (source[valueStart] === ':') {
              valueStart++;
              while (source[valueStart] === ' ' || source[valueStart] === '\t') valueStart++;
            } else valueStart = key.to;
            const child = read(childPath, valueStart);
            const pair = { key, child, flow, siblings: pairs };
            pairs.push(pair);
            keys.push(key);
            child.pair = pair;
            to = child.to;
          } else {
            const child = read(path && [...path, indexInList++], to);
            to = child.to;
          }
        }
        cursor++;
        if (flow) {
          let end = afterTrivia(source, to);
          if (source[end] === ',') end = afterTrivia(source, end + 1);
          if (source[end] === ']' || source[end] === '}') to = end + 1;
        }
      } else {
        throw Error('Unexpected YAML source event.');
      }
      // Full range includes an explicit anchor or tag, including the introducer.
      let fullFrom = from;
      for (const offset of [event.anchorStart, event.tagStart]) {
        if (offset >= 0) fullFrom = Math.min(fullFrom, Math.max(0, offset - 1));
      }
      const value = { from, to, fullFrom, name, event };
      if (path) index.set(JSON.stringify(path), value);
      return value;
    }
    if (events.length && events[0].type === yaml.EVENT_DOCUMENT) read([]);

    function get(path) { return index.get(JSON.stringify(path)); }
    function locate(issue) {
      if (!Array.isArray(issue.path)) return issue;
      let path = issue.path;
      let node = get(path);
      while (!node && path.length) {
        path = path.slice(0, -1);
        node = get(path);
      }
      if (!node) return issue;
      // A missing field has no token of its own. Identify the owner's type/name.
      if (path.length < issue.path.length || issue.anchor === 'owner') {
        node = get([...path, 'type']) || get([...path, 'name']) || get([...path, 'label']) || node;
      } else if (issue.anchor === 'key' && node.pair) node = node.pair.key;
      const from = node.from, block = (node.event.type === yaml.EVENT_MAPPING || node.event.type === yaml.EVENT_SEQUENCE)
        && node.event.style === yaml.COLLECTION_STYLE_BLOCK;
      const to = block ? Math.min(source.length, from + 1) : node.to;
      return { ...issue, from, to, ...atOffset(starts, from) };
    }
    return { get, locate, aliases, keyAt: pos => keys.find(n => n.from <= pos && pos < n.to) };
  }

  function deletionEdits(source, pair) {
    const from = pair.key.fullFrom, to = pair.child.to;
    const fieldText = source.slice(from, to);
    const comments = [...fieldText.matchAll(/(?:^|[ \t[,{])(#[^\r\n]*)/gm)].map(match => match[1]);
    let start = from;
    while (start && source[start - 1] !== '\r' && source[start - 1] !== '\n') start--;
    const prefix = source.slice(start, from), indent = /^\s*/.exec(prefix)[0];
    const eol = source.includes('\r\n') ? '\r\n' : '\n';
    if (pair.flow) {
      const keep = comments.length ? ' ' + comments.join(eol + indent) + eol + indent : '';
      return [[from, to, keep]];
    }
    let end = to;
    while (end < source.length && source[end] !== '\r' && source[end] !== '\n') end++;
    const suffix = source.slice(to, end);
    // Keep a sequence-item dash or a comment following an omitted field.
    if (prefix.trim() || suffix.trim()) {
      const keep = comments.length ? comments.join(eol + indent) + eol + indent : '';
      return [[from, suffix.trimStart().startsWith('#') ? to + suffix.length - suffix.trimStart().length : to, keep]];
    }
    if (source[end] === '\r') end++;
    if (source[end] === '\n') end++;
    return [[start, end, comments.map(comment => indent + comment + eol).join('')]];
  }

  function flowSeparators(source, siblings, removedPairs) {
    const edits = [];
    const kept = siblings.filter(pair => !removedPairs.has(pair));
    const lastKept = kept.at(-1);
    const lastOfAll = siblings.at(-1);
    for (const pair of siblings) {
      const comma = afterTrivia(source, pair.child.to);
      if (source[comma] !== ',') continue;
      if (!removedPairs.has(pair) && (pair !== lastKept || pair === lastOfAll)) continue;
      let end = comma + 1;
      while (source[end] === ' ' || source[end] === '\t') end++;
      if (source[end] === '#') end = comma + 1;
      edits.push([comma, end]);
    }
    return edits;
  }

  function applyEdits(source, edits) {
    edits.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
    let pos = 0, result = '';
    for (const [from, to, replacement = ''] of edits) {
      if (to <= pos) continue;
      result += source.slice(pos, Math.max(pos, from)) + replacement;
      pos = to;
    }
    return result + source.slice(pos);
  }

  function valueAt(root, path) {
    if (!path) return undefined;
    let node = root;
    for (const key of path) {
      if (!node || !Object.hasOwn(node, key)) return undefined;
      node = node[key];
    }
    return node;
  }

  function normalizeSource(source, yaml, automation, model, removed, replaced, sourceIndex) {
    if (!removed.length && !replaced.length) return { text: source, model, removed, reformatted: false };
    const index = sourceIndex || indexSource(source, yaml);
    const edits = [], flowMaps = new Map();
    for (const path of removed) {
      const pair = index.get(path)?.pair;
      if (!pair) continue;  // A whole grant owner may be an alias.
      edits.push(...deletionEdits(source, pair));
      if (pair.flow) {
        if (!flowMaps.has(pair.siblings)) flowMaps.set(pair.siblings, new Set());
        flowMaps.get(pair.siblings).add(pair);
      }
    }
    for (const [siblings, removedPairs] of flowMaps) edits.push(...flowSeparators(source, siblings, removedPairs));
    for (const path of replaced) {
      const field = index.get(path);
      if (!field) continue;
      const original = source.slice(field.from, field.to);
      const quote = original[0] === original.at(-1) && ['"', "'"].includes(original[0]) ? original[0] : '';
      edits.push([field.from, field.to, quote + 'all' + quote]);
    }
    // When cleanup would change a different consumer of an anchor, detach only
    // that alias with a flow-style JSON value. The original anchor and comments
    // elsewhere in the source keep their spellings.
    for (const alias of index.aliases) {
      const related = (a, b) => b && a.slice(0, Math.min(a.length, b.length)).every((part, i) => part === b[i]);
      if (![...removed, ...replaced].some(path => related(path, alias.path) || related(path, alias.target))
          && !edits.some(([a, b]) => a <= alias.anchorOffset && alias.anchorOffset < b)) continue;
      const value = valueAt(model, alias.path);
      if (value === undefined) continue;
      const replacement = JSON.stringify(value);
      if (replacement !== JSON.stringify(valueAt(model, alias.target))) edits.push([alias.from, alias.to, replacement]);
    }
    if (edits.length) {
      const candidate = applyEdits(source, edits);
      try {
        const parsed = yaml.load(candidate, { schema: yaml.JSON_SCHEMA, json: false, maxAliases: 50 });
        // Aliases may share an anchor with unrelated user data. Adopt a
        // surgical edit only if all data, including opaque fields, still match.
        if (JSON.stringify(parsed) === JSON.stringify(model)) {
          return { text: candidate, model, removed, reformatted: false };
        }
      } catch { /* A removed anchor may still be used by an unrelated entry. */ }
    }
    return { text: automation.stringify(model, yaml), model, removed, reformatted: true };
  }

  function inspect(text, yaml, automation, { canonicalize = false, simplify = false } = {}) {
    const result = { model: null, issues: [], text, removed: [], replaced: [], reformatted: false };
    if (text.length > 1000000) {
      result.issues.push({ severity: 'error', message: 'Choose YAML below 1 MB.' });
      return result;
    }
    let value;
    try {
      value = yaml.load(text, { schema: yaml.JSON_SCHEMA, json: false, maxAliases: 50 });
    } catch (error) {
      result.issues.push(fromMark(text, error, yaml));
      return result;
    }
    const validation = automation.validate(value);
    let index;
    if (validation.issues.length) {
      index = indexSource(text, yaml);
      result.issues = validation.issues.map(issue => index.locate(issue));
    }
    if (validation.errors.length) return result;
    result.removed = simplify ? automation.defaultValuePaths(value) : automation.emptyGrantPaths(value);
    result.replaced = automation.legacyTargetPaths(value);
    result.model = automation.omitFields(automation.normalizeTargets(automation.clone(value), result.replaced), result.removed);
    if ((canonicalize || simplify) && (result.removed.length || result.replaced.length)) {
      Object.assign(result, normalizeSource(text, yaml, automation, result.model, result.removed, result.replaced, index));
      if (result.issues.length && result.text !== text) {
        const canonicalIndex = indexSource(result.text, yaml);
        result.issues = validation.issues.map(issue => canonicalIndex.locate(issue));
      }
    }
    return result;
  }

  return { inspect, indexSource, fromMark };
});
