const kinds = {
  alias: {
    title: 'Aliases',
    item: 'alias',
    body: 'Turn a command name into an Avrae command or a Draconic script.',
    code: 'Alias code',
    template: 'echo Ready for initiative.',
    example: 'example',
  },
  snippet: {
    title: 'Snippets',
    item: 'snippet',
    body: 'Reuse an argument fragment inside Avrae commands.',
    code: 'Snippet code',
    template: 'adv',
    example: 'example',
  },
  gvar: {
    title: 'Gvars',
    item: 'gvar',
    body: 'Load a local value or module by UUID from any simulated server or persona.',
    code: 'Gvar value or module',
    template: 'def example():\n    return "ready"\n',
    example: 'Example module',
  },
};

const view = {kind: 'alias', selected: {}, search: {}, drafts: new Map()};
const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function element(tag, classes, text) {
  const node = document.createElement(tag);
  if (classes) node.className = classes;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(label, click, classes = '') {
  const node = element('button', `button${classes ? ` ${classes}` : ''}`, label);
  node.type = 'button';
  node.addEventListener('click', click);
  return node;
}

function labeled(text, input, classes = '') {
  const label = element('label', `form-field${classes ? ` ${classes}` : ''}`);
  label.append(element('span', '', text), input);
  return label;
}

function option(value, text) {
  const node = element('option', '', text);
  node.value = value == null ? '' : value;
  return node;
}

function inputText(value = '') {
  const node = element('input');
  node.type = 'text';
  node.value = value;
  node.spellcheck = false;
  node.autocomplete = 'off';
  return node;
}

function isScript(record) {
  return Object.hasOwn(kinds, record?.kind) && typeof record.code === 'string';
}

function keyFor(record) {
  if (record.kind === 'gvar') return `gvar:${record.address?.toLowerCase()}`;
  const subject = record.scope === 'server' ? record.serverId : record.ownerId;
  return `${record.kind}:${record.scope}:${subject ?? ''}:${record.name.toLowerCase()}`;
}

function normalizeScript(record) {
  const scope = record.scope === 'server' && record.kind !== 'gvar' ? 'server' : 'user';
  const address = typeof record.address === 'string' ? record.address.trim().toLowerCase() : '';
  const name = typeof record.name === 'string' ? record.name.trim() : '';
  const next = {...record, name, scope};
  if (record.kind === 'gvar') {
    next.address = address;
    delete next.serverId;
  } else if (scope === 'server') {
    delete next.ownerId;
    delete next.address;
  } else {
    delete next.serverId;
    delete next.address;
  }
  return next;
}

export function validateScript(record, records = []) {
  if (!isScript(record)) return 'Choose an alias, snippet, or gvar with text content.';
  const next = normalizeScript(record);
  if (!next.name) return 'Enter a name.';
  if (next.kind !== 'gvar' && !/^(?!\!)[^\s"'’“”]+$/.test(next.name)) {
    return 'Use a single command word without the prefix or quotation marks.';
  }
  if (next.kind === 'gvar' && !uuid.test(next.address)) {
    return 'Enter a UUID such as 43a980ab-fcae-4baa-9d66-260b2b0d8672.';
  }
  if (next.kind !== 'gvar' && next.scope === 'server' && !next.serverId) {
    return 'Choose a server for this script.';
  }
  const key = keyFor(next);
  if (records.some(other => isScript(other) && other.id !== next.id && keyFor(normalizeScript(other)) === key)) {
    return next.kind === 'gvar' ? 'This gvar address is already used.' : 'This name is already used in this scope.';
  }
  return '';
}

function recordsOf(app) {
  return app.state.scripts ?? (app.state.scripts = []);
}

function scopeLabel(item, app) {
  if (item.kind === 'gvar') return 'Workspace';
  if (item.scope === 'server') {
    return (app.state.servers ?? []).find(server => server.id === item.serverId)?.name ?? 'Server';
  }
  if (!item.ownerId) return item.builtIn ? 'All personas' : 'Workspace';
  return (app.state.users ?? []).find(user => user.id === item.ownerId)?.name ?? 'Persona';
}

function fresh(app, kind, data = {}) {
  const record = {
    id: app.id(),
    kind,
    name: '',
    code: kinds[kind].template,
    scope: 'user',
    ownerId: app.state.selection.userId || app.state.users?.[0]?.id,
    ...data,
  };
  if (kind === 'gvar') record.address ||= app.id();
  return normalizeScript(record);
}

function relatedReferences(script, records) {
  if (!uuid.test(script.address ?? '')) return [];
  const address = script.address.toLowerCase();
  return records.filter(item => item.id !== script.id && isScript(item) && item.code.toLowerCase().includes(address));
}

function downloadFile(filename, content, type = 'text/plain;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([content], {type}));
  const link = element('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function outName(value) {
  return value.replaceAll(/[^-a-z0-9_]+/gi, '-').replace(/^-+|-+$/g, '') || 'script';
}

async function copyText(value) {
  if (navigator.clipboard) {
    try {
      await navigator.clipboard.writeText(value);
      return;
    } catch {
      // Try selection-based copy when permission for the modern API is unavailable.
    }
  }
  const temporary = element('textarea');
  temporary.value = value;
  temporary.className = 'scripts-copy';
  document.body.append(temporary);
  temporary.select();
  const copied = document.execCommand('copy');
  temporary.remove();
  if (!copied) throw Error('Copy is unavailable in this browser.');
}

function fieldSets(form, app, current) {
  const records = recordsOf(app);
  const users = app.state.users ?? [];
  const servers = app.state.servers ?? [];
  const name = inputText(current.name);
  name.placeholder = kinds[current.kind].example;
  name.required = true;
  let address;
  let scope;
  let owner;
  let server;
  if (current.kind === 'gvar') {
    address = inputText(current.address);
    address.placeholder = '00000000-0000-0000-0000-000000000000';
    address.className = 'scripts-mono';
    address.required = true;
    const newAddress = button('Generate', () => {
      address.value = app.id();
      address.dispatchEvent(new Event('input'));
    });
    newAddress.classList.add('scripts-generate');
    const addressLabel = labeled('UUID address', address, 'scripts-address-label');
    const addressRow = element('div', 'scripts-address');
    const copy = button('Copy address', async () => {
      try {
        if (!uuid.test(address.value.trim())) throw Error('Enter a valid UUID first.');
        await copyText(address.value.trim().toLowerCase());
        app.notify('Gvar address copied.');
      } catch (error) {
        app.notify(error.message);
      }
    });
    addressRow.append(addressLabel, newAddress, copy);
    form.append(labeled('Name', name), addressRow);
  } else {
    scope = element('select');
    scope.append(option('user', 'Personal'), option('server', 'Server'));
    scope.value = current.scope;
    owner = element('select');
    owner.append(option('', 'All local personas'), ...users.map(user => option(user.id, user.name)));
    owner.value = current.ownerId ?? '';
    server = element('select');
    server.append(option('', 'Choose a server'), ...servers.map(item => option(item.id, item.name)));
    server.value = current.serverId ?? app.state.selection.serverId ?? '';
    const ownerLabel = labeled('Persona', owner);
    const serverLabel = labeled('Server', server);
    const updateScope = () => {
      ownerLabel.hidden = scope.value !== 'user';
      serverLabel.hidden = scope.value !== 'server';
    };
    scope.addEventListener('input', updateScope);
    updateScope();
    form.append(labeled('Name', name), labeled('Scope', scope), ownerLabel, serverLabel);
  }

  const existing = records.find(item => item.id === current.id);
  const dependencies = current.kind === 'gvar' && existing ? relatedReferences(existing, records) : [];
  const updateReferences = element('input');
  updateReferences.type = 'checkbox';
  const dependencyNote = element('div', 'scripts-reference-note muted');
  if (dependencies.length) {
    const reader = element('span', '', dependencies.map(item => item.name).join(', '));
    const updateLabel = element('label', 'scripts-reference-check');
    updateLabel.append(updateReferences, element('span', '', 'Update matching addresses in these scripts when I save'));
    dependencyNote.append(element('span', '', 'Referenced by '), reader, updateLabel);
    updateLabel.hidden = !address || existing.address === address.value;
    address?.addEventListener('input', () => {
      updateLabel.hidden = existing.address === address.value.trim().toLowerCase();
    });
    form.append(dependencyNote);
  }

  const read = () => ({
    ...current,
    name: name.value,
    ...(address ? {address: address.value} : {
      scope: scope.value,
      ownerId: owner.value || undefined,
      serverId: server.value || undefined,
    }),
  });

  return {name, address, read, updateReferences, dependencies};
}

function isChanged(record, existing) {
  if (!existing) return true;
  return ['name', 'code', 'address', 'scope', 'ownerId', 'serverId'].some(key => record[key] !== existing[key]);
}

function importEntries(items, app) {
  const records = recordsOf(app);
  const imported = [];
  const rejected = [];
  for (const raw of items) {
    if (!isScript(raw)) {
      rejected.push('Entry has an invalid kind or missing code.');
      continue;
    }
    const candidate = {...raw, id: app.id()};
    // Imported packs may reference an identity from another browser.
    if (candidate.ownerId && !(app.state.users ?? []).some(user => user.id === candidate.ownerId)) {
      candidate.ownerId = app.state.selection.userId ?? undefined;
    }
    if (candidate.scope === 'server' && !(app.state.servers ?? []).some(server => server.id === candidate.serverId)) {
      candidate.serverId = app.state.selection.serverId ?? undefined;
    }
    const next = normalizeScript(candidate);
    const error = validateScript(next, [...records, ...imported]);
    if (error) {
      rejected.push(`${next.name || kinds[next.kind].item} — ${error}`);
      continue;
    }
    imported.push(next);
  }
  if (imported.length) {
    records.push(...imported);
    app.save();
  }
  return {imported, rejected};
}

function fileEntries(filename, source, app) {
  const parts = filename.split('.');
  const suffix = parts.at(-1)?.toLowerCase();
  const name = parts.length > 1 ? parts.slice(0, -1).join('.') : filename;
  if (suffix === 'json') {
    const value = JSON.parse(source);
    if (Array.isArray(value) && value.every(isScript)) return value;
    if (Array.isArray(value?.scripts)) return value.scripts;
    if (isScript(value)) return [value];
    return [fresh(app, 'gvar', {name, code: source})];
  }
  const kind = Object.hasOwn(kinds, suffix) ? suffix : view.kind;
  const address = source.match(/^\s*# GVAR:\s*([0-9a-f-]+)\s*$/im)?.[1];
  return [fresh(app, kind, {name, code: source, ...(address && kind === 'gvar' ? {address} : {})})];
}

function showImportResult(result, app, render) {
  const {imported, rejected} = result;
  if (imported.length) {
    const last = imported.at(-1);
    view.kind = last.kind;
    view.search[last.kind] = '';
    view.selected[last.kind] = last.id;
  }
  const success = imported.length ? `Imported ${imported.length} ${imported.length === 1 ? 'script' : 'scripts'}.` : '';
  const failure = rejected.length ? `Skipped ${rejected.length}. ${rejected[0]}` : '';
  app.notify([success, failure].filter(Boolean).join(' ') || 'No scripts found.');
  render();
}

function duplicate(script, app) {
  const records = recordsOf(app);
  const next = fresh(app, script.kind, {
    code: script.code,
    description: script.description,
  });
  let index = 1;
  do {
    const suffix = index === 1 ? 'copy' : `copy${index}`;
    next.name = script.kind === 'gvar' ? `${script.name} ${suffix}` : `${script.name}-${suffix}`;
    index++;
  } while (records.some(item => item.name.toLowerCase() === next.name.toLowerCase() && item.kind === next.kind));
  return next;
}

function launchAlias(app, script) {
  const params = {command: `!${script.name}`};
  if (script.ownerId) params.userId = script.ownerId;
  if (script.serverId) params.serverId = script.serverId;
  app.navigate('chat', params);
}

function sourceLink(item) {
  try {
    const url = new URL(item?.sourceUrl);
    if (url.protocol !== 'https:') return null;
    const link = element('a', 'scripts-source', item.collection ? `${item.collection} source` : 'Source');
    link.href = url.href;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    return link;
  } catch {
    return null;
  }
}

export function renderScripts(root, app) {
  const id = app.params.scriptId;
  const target = id ? recordsOf(app).find(item => item.id === id && isScript(item)) : null;
  if (target) {
    view.kind = target.kind;
    view.selected[target.kind] = target.id;
    view.search[target.kind] = '';
  } else if (id) {
    app.notify('This script is no longer in this workspace.');
  }
  const render = () => paintScripts(root, app, render);
  root.addEventListener('scripts-changed', render);
  render();
  if (target) {
    const title = root.querySelector('.scripts-editor-heading h2');
    if (title) {
      title.tabIndex = -1;
      title.focus();
    }
  }
}

function paintScripts(root, app, render) {
  const records = recordsOf(app);
  const kind = view.kind;
  const copy = kinds[kind];
  const stage = element('div', 'scripts-page');

  const header = element('header', 'scripts-heading');
  const heading = element('div');
  heading.append(element('h1', '', 'Scripts'), element('p', 'muted', 'Keep local aliases, snippets and gvars together.'));
  const topActions = element('div', 'scripts-top-actions');
  const file = element('input');
  file.type = 'file';
  file.multiple = true;
  file.accept = '.alias,.snippet,.gvar,.json,.txt';
  file.hidden = true;
  file.addEventListener('change', async () => {
    try {
      const imports = await Promise.all([...file.files].map(async input => fileEntries(input.name, await input.text(), app)));
      showImportResult(importEntries(imports.flat(), app), app, render);
    } catch (error) {
      app.notify(`Import failed. ${error.message}`);
    }
  });
  const exportButton = button('Export library', () => {
    const pack = {name: 'Avrae Simulator scripts', version: 1, scripts: records};
    downloadFile('avrae-scripts.json', JSON.stringify(pack, null, 2) + '\n', 'application/json');
  });
  exportButton.disabled = records.length === 0;
  topActions.append(button('Import', () => file.click()), exportButton, file);
  header.append(heading, topActions);
  stage.append(header);

  const tabs = element('nav', 'scripts-tabs');
  tabs.setAttribute('aria-label', 'Script type');
  for (const [key, data] of Object.entries(kinds)) {
    const label = element('span', '', data.title);
    const count = element('span', 'scripts-count', String(records.filter(item => item.kind === key).length));
    const item = button('', () => {
      view.kind = key;
      render();
    }, 'scripts-tab');
    item.setAttribute('aria-current', key === kind ? 'page' : 'false');
    item.append(label, count);
    tabs.append(item);
  }
  stage.append(tabs);

  const grid = element('div', 'scripts-grid');
  const sidebar = element('aside', 'panel scripts-list-panel');
  const sideHeading = element('div', 'scripts-side-heading');
  const title = element('h2', '', copy.title);
  const newButton = button(`New ${copy.item}`, () => {
    const draft = fresh(app, kind);
    view.drafts.set(draft.id, draft);
    view.selected[kind] = draft.id;
    render();
    root.querySelector('.scripts-editor-form input')?.focus();
  }, 'primary');
  sideHeading.append(title, newButton);
  const search = inputText(view.search[kind] ?? '');
  search.type = 'search';
  search.placeholder = kind === 'gvar' ? 'Search names or UUIDs' : 'Search scripts';
  search.setAttribute('aria-label', `Search ${copy.title.toLowerCase()}`);
  const list = element('div', 'scripts-list');
  sidebar.append(sideHeading, search, list);
  grid.append(sidebar);

  const saved = records.filter(item => item.kind === kind && isScript(item));
  const drafts = [...view.drafts.values()].filter(item => item.kind === kind && !records.some(record => record.id === item.id));
  const items = saved.concat(drafts);
  const activeId = view.selected[kind];
  const active = items.find(item => item.id === activeId) ?? items[0];
  if (active) view.selected[kind] = active.id;
  const updateList = () => {
    const term = search.value.trim().toLowerCase();
    view.search[kind] = search.value;
    list.replaceChildren();
    const visible = items.filter(item => !term || `${item.name} ${item.address ?? ''} ${scopeLabel(item, app)}`.toLowerCase().includes(term));
    if (!visible.length) list.append(element('p', 'muted scripts-empty-list', term ? 'No scripts match this search.' : copy.body));
    for (const item of visible) {
      const name = view.drafts.get(item.id)?.name || item.name || `Untitled ${copy.item}`;
      const row = button('', () => {
        view.selected[kind] = item.id;
        render();
      }, 'scripts-row');
      row.setAttribute('aria-current', item.id === active?.id ? 'true' : 'false');
      row.append(element('strong', '', item.kind === 'alias' ? `!${name}` : name));
      const info = [scopeLabel(item, app), item.collection].filter(Boolean).join(' · ');
      row.append(element('span', 'muted', info));
      if (item.kind === 'gvar' && item.address) row.append(element('code', 'muted', item.address));
      list.append(row);
    }
  };
  search.addEventListener('input', updateList);
  updateList();

  const editor = element('section', 'panel scripts-editor');
  grid.append(editor);
  stage.append(grid);
  if (!active) {
    const empty = element('div', 'scripts-no-selection');
    empty.append(element('h2', '', `Add your first ${copy.item}`), element('p', 'muted', copy.body),
      button(`New ${copy.item}`, () => newButton.click(), 'primary'));
    editor.append(empty);
    root.replaceChildren(stage);
    return;
  }

  const original = records.find(item => item.id === active.id);
  const draft = view.drafts.get(active.id) ?? active;
  const editorHead = element('div', 'scripts-editor-heading');
  const context = element('div');
  const itemLabel = draft.name ? `${draft.kind === 'alias' ? '!' : ''}${draft.name}` : `Untitled ${copy.item}`;
  context.append(element('h2', '', itemLabel));
  if (draft.description) context.append(element('p', 'muted', draft.description));
  const status = element('span', 'scripts-status muted');
  editorHead.append(context, status);
  editor.append(editorHead);

  const form = element('form', 'scripts-editor-form');
  const fields = fieldSets(form, app, draft);
  const code = element('textarea', 'scripts-code');
  code.spellcheck = false;
  code.autocomplete = 'off';
  code.value = draft.code;
  code.rows = 16;
  const codeLabel = labeled(copy.code, code, 'scripts-code-label');
  const codeFoot = element('div', 'scripts-code-foot muted');
  const errorText = element('p', 'scripts-error');
  errorText.setAttribute('role', 'alert');
  errorText.hidden = true;
  const controls = element('div', 'scripts-editor-actions');
  const save = element('button', 'button primary', 'Save script');
  save.type = 'submit';
  let tryButton;
  if (draft.kind === 'alias') {
    tryButton = button('Try in chat', () => {
      if (original) launchAlias(app, original);
    });
  }
  const getDraft = () => normalizeScript({...fields.read(), code: code.value});
  const refresh = () => {
    const next = getDraft();
    const changed = isChanged(next, original);
    status.textContent = changed ? 'Unsaved changes' : original.builtIn ? (original.modified ? 'Edited copy' : 'Built-in copy') : 'Saved locally';
    status.classList.toggle('unsaved', changed);
    codeFoot.textContent = `${code.value.split('\n').length.toLocaleString()} lines · ${code.value.length.toLocaleString()} characters`;
    save.disabled = !changed;
    if (tryButton) {
      tryButton.disabled = changed || !original;
      tryButton.title = changed ? 'Save to try this version in chat.' : '';
    }
  };
  form.addEventListener('input', () => {
    view.drafts.set(draft.id, getDraft());
    errorText.hidden = true;
    fields.name.removeAttribute('aria-invalid');
    fields.address?.removeAttribute('aria-invalid');
    refresh();
  });
  refresh();
  form.append(codeLabel, codeFoot, errorText);
  controls.append(save);
  if (tryButton) controls.append(tryButton);
  controls.append(button('Download code', () => {
    const next = getDraft();
    downloadFile(`${outName(next.name)}.${next.kind}`, next.code);
  }));
  controls.append(button('Duplicate', () => {
    const copied = duplicate(getDraft(), app);
    view.drafts.set(copied.id, copied);
    view.selected[kind] = copied.id;
    render();
    root.querySelector('.scripts-editor-form input')?.focus();
  }));
  const remove = button(original ? 'Delete' : 'Discard', () => {
    if (original) {
      remove.hidden = true;
      deleteConfirmation.hidden = false;
      deleteConfirmation.querySelector('button')?.focus();
    } else {
      view.drafts.delete(draft.id);
      delete view.selected[kind];
      render();
    }
  }, 'danger scripts-remove');
  controls.append(remove);
  const deleteConfirmation = element('div', 'scripts-delete-row');
  deleteConfirmation.hidden = true;
  deleteConfirmation.append(element('span', '', `Delete ${original?.name ?? 'this script'} from this workspace?`),
    button('Cancel', () => {
      deleteConfirmation.hidden = true;
      remove.hidden = false;
      remove.focus();
    }),
    button('Delete script', () => {
      const index = records.findIndex(item => item.id === draft.id);
      if (index !== -1) records.splice(index, 1);
      view.drafts.delete(draft.id);
      delete view.selected[kind];
      app.save();
      app.notify('Script deleted.');
      render();
    }, 'danger'));
  form.append(controls, deleteConfirmation);
  const source = sourceLink(original);
  if (source) form.append(source);
  form.addEventListener('submit', event => {
    event.preventDefault();
    const next = getDraft();
    const error = validateScript(next, records);
    if (error) {
      errorText.textContent = error;
      errorText.hidden = false;
      const badField = next.kind === 'gvar' && (error.includes('UUID') || error.includes('address')) ? fields.address : fields.name;
      badField?.setAttribute('aria-invalid', 'true');
      return;
    }
    if (original?.builtIn && isChanged(next, original)) next.modified = true;
    if (fields.updateReferences.checked && uuid.test(original?.address ?? '') && next.address !== original.address) {
      const from = new RegExp(original.address, 'ig');
      for (const record of fields.dependencies) {
        record.code = record.code.replace(from, next.address);
        if (record.builtIn) record.modified = true;
        const openDraft = view.drafts.get(record.id);
        if (openDraft) openDraft.code = openDraft.code.replace(from, next.address);
      }
    }
    const index = records.findIndex(item => item.id === draft.id);
    if (index === -1) records.push(next);
    else records[index] = next;
    view.drafts.delete(draft.id);
    app.save();
    app.notify('Script saved.');
    render();
  });
  editor.append(form);
  root.replaceChildren(stage);
}
