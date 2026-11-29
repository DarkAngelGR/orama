// Server: MediaDash's view of the home media stack, drawn like the rest of Orama.
// The list keeps the last good payload on screen while a refresh is in flight.
import { h, setText, setTransform, toggleClass } from '../util/dom.js';
import { useAmbience } from '../ui/backdrop.js';
import { Picker } from '../ui/picker.js';
import { notice } from '../ui/notice.js';
import * as icons from '../ui/icons.js';
import * as router from '../router.js';
import * as mediadash from '../plex/mediadash.js';
import { plexLanHost } from '../plex/watchlist.js';
import { asList } from '../util/shape.js';
import { ConfirmScreen } from './confirm.js';
import { PromptScreen } from './prompt.js';

const VIEW = 720;
const GAP = 12;

function tone(status) {
  if (status === 'down' || status === 'error' || status === 'bad') return 'bad';
  if (status === 'warn' || status === 'updating') return 'warn';
  return '';
}

function chipText(status) {
  const s = String(status || '');
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : '';
}

function isPlayer(svc) {
  const id = String((svc && svc.id) || '').toLowerCase();
  const name = String((svc && svc.name) || '').toLowerCase();
  return id === 'plex' || id === 'jellyfin' || name === 'plex' || name === 'jellyfin';
}

function updateLabel(svc) {
  if (svc && svc.version_from && svc.version_to) return 'Update · ' + svc.version_from + ' → ' + svc.version_to;
  return 'Update';
}

function askPassword() {
  return new Promise(resolve => {
    router.push(PromptScreen({
      title: 'MediaDash password',
      hint: 'The password set on MediaDash',
      secret: true,
      onDone: v => resolve(v || ''),
      onCancel: () => resolve(''),
    }));
  });
}

// Saved only when an action is accepted. A 401 clears it and asks once more.
async function runAct(action, id, opts) {
  let again = false;
  for (;;) {
    if (!mediadash.password()) {
      const pw = await askPassword();
      if (!pw) return null;
      mediadash.setPassword(pw);
    }
    try {
      return await mediadash.act(action, id, opts);
    } catch (e) {
      if (e.status === 401 && !again) {
        again = true;
        mediadash.setPassword('');
        continue;
      }
      if (e.status === 401) mediadash.setPassword('');
      throw e;
    }
  }
}

function rowsFor(data) {
  const rows = [];
  const problems = asList(data.problems);
  const services = asList(data.services);
  const problemIds = new Set(problems.map(p => p && p.id).filter(Boolean));
  const head = (label, sub) => rows.push({ kind: 'head', label, sub: !!sub });

  if (problems.length) {
    head('Needs attention');
    problems.forEach(p => {
      const bits = [];
      if (p.text) bits.push(p.text);
      if (p.note) bits.push(p.note);
      const when = mediadash.ago(p.since);
      if (when) bits.push(when);
      rows.push({
        kind: 'problem', id: p.id, name: p.name || p.id || 'Service', sub: bits.join(' · '),
        status: p.status, service: services.find(s => s && s.id === p.id) || null,
      });
    });
  }

  const downloads = asList(data.downloads);
  if (downloads.length) {
    head('Downloading');
    downloads.forEach(d => {
      const pct = Math.round(Math.max(0, Math.min(1, Number(d.progress) || 0)) * 100);
      const bits = [];
      if (d.client) bits.push(d.client);
      bits.push(pct + '%');
      if (d.state && d.state !== 'downloading') bits.push(d.state);
      const eta = mediadash.etaLabel(d.eta_s);
      if (eta) bits.push(eta);
      rows.push({ kind: 'download', name: d.title || 'Download', value: bits.join(' · '), pct });
    });
  }

  const updates = data.updates || {};
  const available = asList(updates.available);
  head('Updates');
  if (data.actions_enabled === false) {
    rows.push({ kind: 'info', label: 'Actions are off until MediaDash has a password' });
  } else {
    if (available.length) {
      rows.push({
        kind: 'update_all',
        label: available.length + (available.length === 1 ? ' update available' : ' updates available'),
        value: 'Update all',
        names: available,
      });
    }
    if (updates.running) rows.push({ kind: 'info', label: 'Updating ' + updates.running + '…' });
    rows.push({ kind: 'check', label: 'Check for updates' });
  }

  const rest = services.filter(s => s && !problemIds.has(s.id));
  if (rest.length) {
    head('Everything else');
    let group = null;
    rest.forEach(s => {
      const g = s.group || 'Other';
      if (g !== group) { group = g; head(g, true); }
      rows.push({ kind: 'service', name: s.name || s.id || 'Service', value: s.text || '', status: s.status, service: s });
    });
  }
  return rows;
}

function rowHeight(row) {
  if (row.kind === 'head') return row.sub ? 36 : 40;
  if (row.kind === 'problem' || row.kind === 'download') return 112 + GAP;
  return 96 + GAP;
}

export function ServerScreen() {
  const el = h('div', 'screen server');
  const ambience = useAmbience();
  const head = h('div', 'server-head', el);
  const eye = h('div', 'server-eye', head);
  const title = h('h1', 'server-title', head);
  const meta = h('div', 'server-meta', head);
  const clip = h('div', 'server-clip', el);
  const list = h('div', 'server-track', clip);
  const picker = new Picker(el);

  let rows = [];
  let index = 0;
  let scrollY = 0;
  let data = null;
  let generation = 0;
  let timer = 0;
  let alive = true;
  let focusKey = '';

  function focusable() {
    return rows.filter(r => r.kind !== 'head');
  }

  function rememberFocus() {
    const row = focusable()[index];
    focusKey = row ? row.kind + ':' + (row.id || row.name || row.label || '') : '';
  }

  function paintList() {
    list.innerHTML = '';
    let y = 0;
    rows.forEach(row => {
      row.y = y;
      row.h = rowHeight(row);
      y += row.h;
      if (row.kind === 'head') {
        row.el = h('div', 'server-sec' + (row.sub ? ' sub' : ''), list);
        row.el.textContent = row.label;
        return;
      }
      const tall = row.kind === 'problem' || row.kind === 'download';
      row.el = h('div', 'setting' + (tall ? ' server-tall' : ''), list);
      if (row.kind === 'problem') {
        const copy = h('div', 'server-copy', row.el);
        h('div', 'setting-label', copy).textContent = row.name;
        h('div', 'server-sub', copy).textContent = row.sub || '';
        const chip = h('span', 'server-chip ' + tone(row.status), row.el);
        chip.textContent = chipText(row.status);
      } else if (row.kind === 'download') {
        const copy = h('div', 'server-copy', row.el);
        h('div', 'setting-label', copy).textContent = row.name;
        const bar = h('div', 'server-bar', copy);
        h('span', 'server-fill', bar).style.width = row.pct + '%';
        h('span', 'setting-value', row.el).textContent = row.value || '';
      } else if (row.kind === 'service') {
        const line = h('div', 'server-line', row.el);
        h('i', 'server-dot ' + (row.status || ''), line);
        h('span', 'setting-label', line).textContent = row.name;
        h('span', 'setting-value', row.el).textContent = row.value || '';
      } else {
        h('span', 'setting-label', row.el).textContent = row.label;
        if (row.value) h('span', 'setting-value', row.el).textContent = row.value;
      }
    });
    const items = focusable();
    if (focusKey) {
      const again = items.findIndex(r => r.kind + ':' + (r.id || r.name || r.label || '') === focusKey);
      if (again >= 0) index = again;
    }
    if (!items.length) index = 0;
    else if (index >= items.length) index = items.length - 1;
    render();
  }

  function render() {
    const items = focusable();
    rows.forEach(r => { if (r.el && r.kind !== 'head') toggleClass(r.el, 'focus', false); });
    const row = items[index];
    if (row) toggleClass(row.el, 'focus', true);
    let next = scrollY;
    if (row) {
      if (row.y < scrollY) next = row.y;
      else if (row.y + row.h > scrollY + VIEW) next = row.y + row.h - VIEW;
    } else next = 0;
    const total = rows.reduce((sum, r) => sum + r.h, 0);
    next = Math.max(0, Math.min(next, Math.max(0, total - VIEW)));
    scrollY = next;
    setTransform(list, 'translateY(' + (-scrollY) + 'px)');
  }

  function showData(next) {
    rememberFocus();
    data = next;
    const bits = [];
    if (next.title) bits.push(next.title);
    if (next.host) bits.push(next.host);
    setText(eye, bits.join(' · ') || 'Server');
    setText(title, next.headline || (next.level === 'ok' ? 'All good' : 'Needs a look'));
    title.className = 'server-title' + (next.level === 'bad' ? ' bad' : (next.level === 'warn' || next.level === 'updating' ? ' warn' : ''));
    setText(meta, mediadash.systemLine(next));
    rows = rowsFor(next);
    paintList();
  }

  function showError(err) {
    data = null;
    const msg = (err && err.message) || 'Can\'t reach MediaDash';
    let headText = msg;
    let sub = '';
    const at = /^Can't reach MediaDash at (.+)$/.exec(msg);
    if (at) { headText = 'Can\'t reach MediaDash'; sub = at[1]; }
    setText(eye, 'Server');
    setText(title, headText);
    title.className = 'server-title bad';
    setText(meta, sub);
    rows = [{ kind: 'settings', label: 'Server settings', value: 'Address and password' }];
    paintList();
  }

  async function refresh() {
    const gen = ++generation;
    if (!data) {
      setText(eye, 'Server');
      setText(title, 'Checking…');
      title.className = 'server-title';
      setText(meta, '');
    }
    try {
      const next = await mediadash.fetchServer();
      if (!alive || gen !== generation) return;
      showData(next);
    } catch (e) {
      if (!alive || gen !== generation) return;
      if (data) return; // keep the last good payload; the next tick tries again
      showError(e);
    }
  }

  function arm() {
    clearInterval(timer);
    timer = setInterval(() => { if (alive && !picker.isOpen) refresh(); }, 10000);
  }

  function serviceOf(row) {
    if (row.service) return row.service;
    return null;
  }

  function openActions(row) {
    const svc = serviceOf(row);
    if (data && data.actions_enabled === false) {
      notice('Actions are off until MediaDash has a password');
      return;
    }
    const actions = asList(svc && svc.actions);
    const options = [];
    actions.forEach(a => {
      if (a === 'restart') options.push({ label: 'Restart', value: 'restart' });
      else if (a === 'update') options.push({ label: updateLabel(svc), value: 'update' });
      else if (a === 'test_indexers') options.push({ label: 'Test indexers', value: 'test_indexers' });
    });
    if (!options.length) options.push({ label: 'No actions', value: '' });
    const name = (svc && svc.name) || row.name || 'Service';
    picker.open(name, options, value => {
      if (!value) return;
      if (value === 'test_indexers') doAct(value, svc.id);
      else confirmService(svc, value);
    });
  }

  function confirmService(svc, action) {
    const watching = data && Number(data.playing) > 0 && isPlayer(svc);
    const verb = action === 'restart' ? 'Restart' : 'Update';
    let message = action === 'restart' ? 'It will stop and start again.' : 'MediaDash will update it.';
    if (watching) {
      const n = Number(data.playing);
      message = (n === 1 ? 'Someone is watching. ' : n + ' people are watching. ') + 'This will interrupt them.';
    }
    router.push(ConfirmScreen({
      title: verb + ' ' + (svc.name || 'this') + '?',
      message,
      confirmLabel: verb,
      confirmIcon: action === 'restart' ? icons.restart : icons.download,
      danger: !!watching,
      run: async () => {
        const r = await runAct(action, svc.id, watching ? { force: true } : undefined);
        if (!r) return false;
        notice(r.message || 'Done');
        router.back();
      },
    }));
  }

  function confirmAll(row) {
    const names = asList(row.names);
    router.push(ConfirmScreen({
      title: 'Update all?',
      message: names.length ? names.join(', ') : 'Everything with an update will be updated.',
      confirmLabel: 'Update all',
      confirmIcon: icons.download,
      danger: false,
      run: async () => {
        const r = await runAct('update_all', '');
        if (!r) return false;
        notice(r.message || 'Done');
        router.back();
      },
    }));
  }

  async function doAct(action, id) {
    try {
      const r = await runAct(action, id);
      if (!r) return;
      notice(r.message || 'Done');
      refresh();
    } catch (e) {
      notice(e.message || 'Couldn\'t do that');
    }
  }

  function activate(row) {
    if (!row) return;
    if (row.kind === 'settings') { router.push(ServerSettingsScreen()); return; }
    if (row.kind === 'check') { doAct('check_updates', ''); return; }
    if (row.kind === 'update_all') { confirmAll(row); return; }
    if (row.kind === 'problem' || row.kind === 'service') { openActions(row); return; }
  }

  return {
    el,
    name: 'server',
    onShow() {
      ambience.restore();
      alive = true;
      refresh();
      arm();
    },
    onHide() { clearInterval(timer); timer = 0; },
    destroy() { alive = false; generation++; clearInterval(timer); },
    onKey(action) {
      if (picker.isOpen) return picker.onKey(action);
      const items = focusable();
      if (action === 'up') {
        if (items.length) { index = Math.max(0, index - 1); render(); }
        return true;
      }
      if (action === 'down') {
        if (items.length) { index = Math.min(items.length - 1, index + 1); render(); }
        return true;
      }
      if (action === 'enter') { activate(items[index]); return true; }
      return false;
    },
  };
}

export function ServerSettingsScreen() {
  const el = h('div', 'screen settings');
  const ambience = useAmbience();
  h('h1', 'settings-title', el).textContent = 'Server';
  const list = h('div', 'settings-list', el);
  const foot = h('div', 'settings-foot downloads-foot', el);
  foot.textContent = 'MediaDash on this server (port ' + mediadash.DEFAULT_PORT + ') reports health, downloads and '
    + 'updates. It\'s found automatically when it runs on the same machine as your media server.';

  let index = 0;
  let items = [];
  let status = 'Checking…';
  let generation = 0;

  function addressValue() {
    const m = mediadash.mode();
    if (m === 'off') return 'Off';
    if (m === 'manual') return 'Manual';
    return 'Automatic';
  }

  async function check() {
    const gen = ++generation;
    const base = mediadash.baseUrl();
    if (!base) {
      status = mediadash.mode() === 'off' ? 'Off' : 'No local server address to try';
      build();
      return;
    }
    status = 'Checking…';
    build();
    try {
      const data = await mediadash.fetchServer();
      if (gen !== generation) return;
      status = 'Connected · ' + (data.title || data.host || 'MediaDash');
    } catch (e) {
      if (gen !== generation) return;
      status = e.message;
    }
    build();
  }

  function build() {
    list.innerHTML = '';
    items = [
      { label: 'Connection', value: status, run: check, action: 'Check again' },
      { label: 'Address', value: addressValue(), run: cycleAddress },
      { label: 'Manual address', value: mediadash.manualUrl().replace(/^https?:\/\//, '') || '—', run: editAddress },
      { label: 'Password', value: mediadash.password() ? 'Set' : 'None', run: editPassword },
    ];
    items.forEach(it => {
      it.el = h('div', 'setting', list);
      h('span', 'setting-label', it.el).textContent = it.label;
      h('span', 'setting-value', it.el).textContent = it.value + (it.action ? '  ·  ' + it.action : '');
    });
    if (index >= items.length) index = items.length - 1;
    render();
  }

  function render() {
    items.forEach((it, i) => toggleClass(it.el, 'focus', i === index));
  }

  function cycleAddress() {
    const m = mediadash.mode();
    if (m === 'auto') {
      if (mediadash.manualUrl()) mediadash.setMode('manual');
      else { editAddress(); return; }
    } else if (m === 'manual') mediadash.setMode('off');
    else mediadash.setMode('auto');
    check();
  }

  function editAddress() {
    router.push(PromptScreen({
      title: 'MediaDash address',
      hint: 'e.g. 192.168.1.10:' + mediadash.DEFAULT_PORT + '. Leave empty for automatic',
      value: mediadash.manualUrl().replace(/^https?:\/\//, ''),
      placeholder: plexLanHost() ? plexLanHost() + ':' + mediadash.DEFAULT_PORT : '192.168.1.10:' + mediadash.DEFAULT_PORT,
      onDone: v => { mediadash.setManualUrl(v); check(); },
    }));
  }

  function editPassword() {
    router.push(PromptScreen({
      title: 'MediaDash password',
      hint: 'Leave empty to forget it',
      secret: true,
      onDone: v => { mediadash.setPassword(v); check(); },
    }));
  }

  return {
    el,
    name: 'server-settings',
    onShow() { ambience.restore(); check(); },
    onKey(action) {
      if (action === 'up') { index = Math.max(0, index - 1); render(); return true; }
      if (action === 'down') { index = Math.min(items.length - 1, index + 1); render(); return true; }
      if (action === 'enter') { if (items[index]) items[index].run(); return true; }
      return false;
    },
    destroy() { generation++; },
  };
}
