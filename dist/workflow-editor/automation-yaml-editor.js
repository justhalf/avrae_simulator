/* Progressive enhancement for the automation source field. The controller owns document history and validation. */
(function (root) {
  'use strict';

  const normalized = text => String(text).replace(/\r\n?/g, '\n');
  const within = (value, limit) => Math.max(0, Math.min(limit, Number(value) || 0));

  // Parser offsets refer to the original file; both edit controls count a CRLF as one newline.
  function offsetMapper(source) {
    if (typeof source !== 'string' || !source.includes('\r\n')) return value => value;
    const breaks = [];
    for (const match of source.matchAll(/\r\n/g)) breaks.push(match.index);
    return position => {
      let lo = 0, hi = breaks.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (breaks[mid] < position) lo = mid + 1;
        else hi = mid;
      }
      return position - lo;
    };
  }

  function create({host, textarea, onSelection, onIndent, onHistory, onNextIssue, onEdit}) {
    const doc = textarea.ownerDocument;
    const win = doc.defaultView;
    const cm = win.PrestiCodeMirror;
    const label = textarea.labels?.[0];
    const name = textarea.getAttribute('aria-label') || label?.textContent.trim() || 'Automation YAML';
    const enhanced = !!(cm && win.ResizeObserver && doc.createRange().getClientRects);
    const originalHostHidden = host.hidden, originalFieldHidden = textarea.hidden;
    const pending = new Map();
    let view, external, attributes;
    let notifying = false, composing = false, flushQueued = false, destroyed = false;
    let viewText = textarea.value, lastAttrs = '', lastDiagnostics = '[]', lastSelection = '';
    let fallbackFind;

    // Controller listeners can request editor changes during a CodeMirror update.
    // Coalesce those requests after the current transaction or IME composition.
    function schedule(kind, operation) {
      if (destroyed) return;
      if (!notifying && !composing && !flushQueued && pending.size === 0) {
        operation();
        return;
      }
      pending.set(kind, operation);
      queueFlush();
    }

    function queueFlush() {
      if (destroyed || flushQueued || composing || pending.size === 0) return;
      flushQueued = true;
      win.queueMicrotask(() => {
        flushQueued = false;
        if (destroyed || composing) return;
        for (const key of ['value', 'attributes', 'diagnostics', 'selection', 'focus', 'find']) {
          const operation = pending.get(key);
          if (operation) {
            pending.delete(key);
            operation();
          }
        }
        queueFlush();
      });
    }

    function selection() {
      if (view) {
        const {from:start, to:end, anchor, head} = view.state.selection.main;
        const line = view.state.doc.lineAt(head);
        return {start, end, anchor, head, direction:anchor > head ? 'backward' : 'forward',
          line:line.number, column:head - line.from + 1};
      }
      const start = textarea.selectionStart, end = textarea.selectionEnd;
      const direction = textarea.selectionDirection;
      const [anchor, head] = direction === 'backward' ? [end, start] : [start, end];
      const preceding = textarea.value.slice(0, head);
      return {start, end, anchor, head, direction,
        line:preceding.split('\n').length, column:head - preceding.lastIndexOf('\n')};
    }

    function notifySelection() {
      if (!onSelection) return;
      const range = selection();
      const key = [range.anchor, range.head, range.line, range.column].join(',');
      if (key !== lastSelection) {
        lastSelection = key;
        onSelection(range);
      }
    }

    function mirrorSelection(range) {
      if (textarea.selectionStart !== range.from || textarea.selectionEnd !== range.to ||
          (range.from !== range.to && (textarea.selectionDirection === 'backward') !== (range.anchor > range.head))) {
        textarea.setSelectionRange(range.from, range.to, range.anchor > range.head ? 'backward' : 'forward');
      }
    }

    function updateFromView(update) {
      if (!update.docChanged && !update.selectionSet) return;
      notifying = true;
      try {
        const edited = update.docChanged && !update.transactions.every(t => t.annotation(external));
        if (update.docChanged) {
          viewText = update.state.doc.toString();
          lastDiagnostics = null;
          if (textarea.value !== viewText) textarea.value = viewText;
        }
        mirrorSelection(update.state.selection.main);
        if (edited) {
          const before = update.startState.selection.main;
          onEdit?.({value:viewText, previousSelection:{anchor:before.anchor, head:before.head}, composing});
          textarea.dispatchEvent(new win.Event('input', {bubbles:true}));
        }
        notifySelection();
      } finally {
        notifying = false;
        queueFlush();
      }
    }

    function contentAttrs() {
      const result = {
        'aria-label':name, 'aria-multiline':'true', 'aria-readonly':String(textarea.disabled),
        'aria-invalid':textarea.getAttribute('aria-invalid') || 'false',
        autocapitalize:'off', autocorrect:'off', spellcheck:'false',
      };
      const description = textarea.getAttribute('aria-describedby');
      if (description) result['aria-describedby'] = description;
      if (textarea.disabled) result.tabindex = '-1';
      return result;
    }

    function editingAttributes() {
      return [cm.EditorState.readOnly.of(textarea.disabled), cm.EditorView.editable.of(!textarea.disabled),
        cm.EditorView.contentAttributes.of(contentAttrs())];
    }

    function sharedKeys() {
      const bindings = [{key:'Mod-f', run:() => {find(); return true;}}];
      function bind(key, callback, argument) {
        if (callback) bindings.push({key, run:() => {callback(argument); return true;}});
      }
      bind('Mod-[', onIndent, 'outdent');
      bind('Mod-]', onIndent, 'indent');
      bind('Mod-z', onHistory, 'undo');
      bind('Mod-Shift-z', onHistory, 'redo');
      bind('Ctrl-y', onHistory, 'redo');
      bind('F8', onNextIssue, 1);
      bind('Shift-F8', onNextIssue, -1);
      return bindings;
    }

    function handleHistoryInput(event) {
      if (event.defaultPrevented || event.isComposing || !onHistory) return false;
      if (event.inputType !== 'historyUndo' && event.inputType !== 'historyRedo') return false;
      event.preventDefault();
      onHistory(event.inputType === 'historyUndo' ? 'undo' : 'redo');
      return true;
    }

    function nativeKeys(event) {
      if (event.defaultPrevented || event.isComposing || event.altKey) return;
      const mod = event.ctrlKey || event.metaKey, key = event.key.toLowerCase();
      if (mod && key === 'f') {
        event.preventDefault();
        find();
      } else if (mod && onHistory && (key === 'z' || (key === 'y' && event.ctrlKey))) {
        event.preventDefault();
        onHistory(key === 'y' || event.shiftKey ? 'redo' : 'undo');
      } else if (key === 'f8' && onNextIssue) {
        event.preventDefault();
        onNextIssue(event.shiftKey ? -1 : 1);
      }
    }

    function startComposition() { composing = true; }
    function endComposition() { composing = false; queueFlush(); }

    function labelFocus(event) {
      if (!textarea.disabled) { event.preventDefault(); focus(); }
    }

    if (enhanced) {
      external = cm.Annotation.define();
      attributes = new cm.Compartment();
      const t = cm.tags;
      const colors = cm.HighlightStyle.define([
        {tag:t.propertyName, class:'pa-yaml-key'}, {tag:t.string, class:'pa-yaml-string'},
        {tag:t.comment, class:'pa-yaml-comment'}, {tag:[t.typeName, t.keyword, t.labelName, t.meta], class:'pa-yaml-tag'},
        {tag:[t.punctuation, t.separator], class:'pa-yaml-punctuation'},
      ]);
      const extensions = [
        cm.yaml(), cm.syntaxHighlighting(colors), cm.bracketMatching(), cm.indentOnInput(), cm.indentUnit.of('  '),
        cm.EditorState.tabSize.of(2), cm.lineNumbers(), cm.highlightActiveLine(), cm.highlightActiveLineGutter(),
        cm.lintGutter(), cm.search({top:true}), attributes.of(editingAttributes()),
        cm.keymap.of([...sharedKeys(), ...cm.searchKeymap, ...cm.defaultKeymap]),
        cm.EditorView.domEventHandlers({beforeinput:handleHistoryInput}), cm.EditorView.updateListener.of(updateFromView),
      ];
      host.classList.add('pa-yaml-workbench');
      host.hidden = false;
      view = new cm.EditorView({state:cm.EditorState.create({doc:viewText, extensions}), parent:host});
      textarea.hidden = true;
      host.addEventListener('compositionstart', startComposition, true);
      host.addEventListener('compositionend', endComposition, true);
      label?.addEventListener('click', labelFocus);
      lastAttrs = JSON.stringify(contentAttrs());
    } else {
      host.hidden = true;
      textarea.hidden = false;
      textarea.addEventListener('keydown', nativeKeys);
      textarea.addEventListener('beforeinput', handleHistoryInput);
      for (const event of ['input', 'select', 'keyup', 'click', 'selectionchange']) textarea.addEventListener(event, notifySelection);
    }

    function syncValue(text = textarea.value) {
      const value = normalized(text);
      if (textarea.value !== value) textarea.value = value;
      if (!view) { notifySelection(); return; }
      if (value === viewText && !pending.has('value')) return;
      schedule('value', () => {
        const current = textarea.value;
        if (current === viewText) return;
        const {anchor, head} = view.state.selection.main;
        view.dispatch({changes:{from:0, to:view.state.doc.length, insert:current},
          selection:{anchor:within(anchor,current.length), head:within(head,current.length)}, annotations:external.of(true)});
      });
    }

    function setDisabled(disabled, options = {}) {
      textarea.disabled = !!disabled;
      if (options.invalid !== undefined) textarea.setAttribute('aria-invalid', String(!!options.invalid));
      if (options.describedBy !== undefined) textarea.setAttribute('aria-describedby', options.describedBy || '');
      if (view) schedule('attributes', () => {
        const key = JSON.stringify(contentAttrs());
        if (key === lastAttrs) return;
        lastAttrs = key;
        view.dispatch({effects:attributes.reconfigure(editingAttributes())});
      });
    }

    function focus() {
      if (textarea.disabled) return;
      if (view) schedule('focus', () => view.focus());
      else textarea.focus({preventScroll:true});
    }

    function setSelection(start, end = start, direction = 'forward', scroll = false) {
      const limit = textarea.value.length;
      const from = within(start, limit), to = Math.max(from, within(end, limit));
      if (!view) {
        textarea.setSelectionRange(from, to, direction);
        if (scroll) {
          const target = selection();
          const lineHeight = parseFloat(win.getComputedStyle(textarea).lineHeight);
          if (lineHeight) textarea.scrollTop = Math.max(0, (target.line - 1) * lineHeight - textarea.clientHeight / 2);
          textarea.scrollIntoView?.({block:'nearest'});
        }
        notifySelection();
        return;
      }
      schedule('selection', () => {
        const max = view.state.doc.length;
        const a = within(from, max), b = within(to, max);
        const range = direction === 'backward' ? {anchor:b, head:a} : {anchor:a, head:b};
        const effects = scroll ? cm.EditorView.scrollIntoView(a, {y:'center', x:'nearest'}) : [];
        view.dispatch({selection:range, effects, annotations:external.of(true)});
        if (scroll) view.dom.scrollIntoView?.({block:'nearest'});
      });
    }

    function reveal(from, to = from, source) {
      const map = offsetMapper(source);
      focus();
      setSelection(map(from), map(to), 'forward', true);
    }

    function showDiagnostics(issues = [], source) {
      if (!view) return;
      schedule('diagnostics', () => {
        if (source !== undefined && normalized(source) !== viewText) return;
        const map = offsetMapper(source), length = view.state.doc.length;
        const items = issues.filter(i => Number.isInteger(i.from) && i.from >= 0).map(i => {
          const from = within(map(i.from), length);
          const to = Math.max(from, within(map(Number.isInteger(i.to) ? i.to : i.from), length));
          return {from, to, severity:i.severity || 'error', message:String(i.message)};
        });
        const key = JSON.stringify(items);
        if (key === lastDiagnostics) return;
        lastDiagnostics = key;
        view.dispatch(cm.setDiagnostics(view.state, items));
      });
    }

    function buildNativeFinder() {
      const form = doc.createElement('form');
      form.className = 'pa-yaml-native-find';
      form.setAttribute('role', 'search');
      form.setAttribute('aria-label', 'Find in YAML');
      const input = doc.createElement('input');
      input.type = 'search';
      input.setAttribute('aria-label','Find in YAML');
      const result = doc.createElement('output');
      function move(direction) {
        const query = input.value, value = textarea.value;
        if (!query) {result.textContent = ''; return;}
        const pattern = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const matches = Array.from(value.matchAll(new RegExp(pattern, 'giu')));
        if (!matches.length) {result.textContent = 'No match'; return;}
        if (direction < 0) matches.reverse();
        const match = matches.find(hit => direction < 0 ? hit.index < textarea.selectionStart : hit.index >= textarea.selectionEnd)
          || matches[0];
        setSelection(match.index, match.index + match[0].length, 'forward', true);
        result.textContent = 'Match at line ' + value.slice(0, match.index).split('\n').length;
      }
      function close() {host.hidden = true; focus();}
      form.append(input);
      for (const [text, action] of [['Next', () => move(1)], ['Previous', () => move(-1)], ['Close', close]]) {
        const button = doc.createElement('button');
        button.type = 'button'; button.textContent = text;
        button.addEventListener('click', action); form.append(button);
      }
      form.append(result); host.append(form);
      form.addEventListener('submit', event => {event.preventDefault(); move(1);});
      form.addEventListener('keydown', event => {
        if (event.key === 'Escape') {event.preventDefault(); close();}
      });
      return input;
    }

    function find() {
      if (view) {
        schedule('find', () => {
          cm.openSearchPanel(view);
          const field = host.querySelector('.cm-search [main-field]');
          field?.focus();
          field?.select();
        });
      } else {
        if (!fallbackFind) fallbackFind = buildNativeFinder();
        host.hidden = false;
        fallbackFind.focus(); fallbackFind.select();
      }
    }

    function destroy() {
      destroyed = true;
      pending.clear();
      host.removeEventListener('compositionstart', startComposition, true);
      host.removeEventListener('compositionend', endComposition, true);
      label?.removeEventListener('click', labelFocus);
      textarea.removeEventListener('keydown', nativeKeys);
      textarea.removeEventListener('beforeinput', handleHistoryInput);
      for (const event of ['input', 'select', 'keyup', 'click', 'selectionchange']) textarea.removeEventListener(event, notifySelection);
      view?.destroy();
      fallbackFind?.closest('form')?.remove();
      host.classList.remove('pa-yaml-workbench');
      host.hidden = originalHostHidden;
      textarea.hidden = originalFieldHidden;
    }

    notifySelection();
    return {enhanced, syncValue, selection, setSelection, focus, reveal, showDiagnostics, find, setDisabled, destroy};
  }

  root.PrestiYamlEditor = {create};
})(globalThis);
