// Server: MediaDash's view of the home media stack, drawn like the rest of Orama.
// The list keeps the last good payload on screen while a refresh is in flight.
import { h, setText, setTransform, toggleClass } from '../util/dom.js';
import { useAmbience } from '../ui/backdrop.js';
import { Picker } from '../ui/picker.js';
import { Rail, mountCrumb } from '../ui/rail.js';
import { dress } from '../ui/season.js';
import { notice, hideNotice } from '../ui/notice.js';
import * as icons from '../ui/icons.js';
import * as router from '../router.js';
import * as nav from '../nav.js';
import { session } from '../session.js';
import * as mediadash from '../plex/mediadash.js';
import { plexLanHost } from '../plex/watchlist.js';
import { asList } from '../util/shape.js';
import { enabled as kidsOn } from '../util/kids.js';
import { ConfirmScreen } from './confirm.js';
import { PromptScreen } from './prompt.js';

const VIEW = 736;
const GAP = 8;
const ROW_H = 88;
const HEAD_H = 44;
const SUB_H = 40;

function tone(status) {
  if (status === 'down' || status === 'error' || status === 'bad') return 'bad';
  if (status === 'warn' || status === 'updating') return 'warn';
  if (status === 'ok' || status === 'idle' || status === 'active') return 'ok';
  return '';
}

function dotTone(status) {
  if (status === 'down' || status === 'error' || status === 'bad') return 'danger';
  if (status === 'warn' || status === 'updating') return 'warn';
  if (status === 'ok' || status === 'idle' || status === 'active') return 'ok';
  return 'idle';
}

function serviceChip(svc, status) {
  const actions = asList(svc && svc.actions);
  const s = String(status || '').toLowerCase();
  if (s === 'down' || s === 'error' || s === 'bad') return { text: 'DOWN', tone: 'bad' };
  if (s === 'updating') return { text: 'UPDATING', tone: 'warn' };
  if ((svc && svc.version_to) || actions.indexOf('update') >= 0) return { text: 'UPDATE', tone: 'warn' };
  if (s === 'warn') return { text: 'WARN', tone: 'warn' };
  if (s === 'ok' || s === 'idle' || s === 'active') return { text: 'OK', tone: 'ok' };
  return s ? { text: s.toUpperCase(), tone: '' } : null;
}

function chipText(status) {
  const s = String(status || '');
  return s ? s.toUpperCase() : '';
}

function updateLabel(svc) {
  if (svc && svc.version_from && svc.version_to) return 'Update · ' + svc.version_from + ' → ' + svc.version_to;
  return 'Update';
}

function checkedTime(ms) {
  const d = new Date(ms || Date.now());
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}

// One settings connection check at a time. A newer request drops the result in flight and runs once more.
export function createLatest() {
  let running = false;
  let again = false;
  let generation = 0;
  return {
    current(gen) { return gen === generation && !again; },
    bump() { generation += 1; again = false; },
    start(job) {
      if (running) { again = true; return; }
      running = true;
      return (async () => {
        try {
          do {
            again = false;
            const gen = ++generation;
            await job(gen);
          } while (again);
        } finally {
          running = false;
        }
      })();
    },
  };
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

function capture() {
  return { screen: router.top(), account: mediadash.accountKey(), base: mediadash.baseUrl() };
}

function settled(ctx) {
  return !!(ctx && router.top() === ctx.screen && mediadash.accountKey() === ctx.account && mediadash.baseUrl() === ctx.base);
}

function blockedError(why) {
  const code = mediadash.locked() ? 'lockout' : 'blocked';
  return new mediadash.MediaDashError(why, code === 'lockout' ? 429 : 0, code);
}

// One password prompt after a 401. A typed password is stored only if that retry succeeds.
// `permit` is rechecked before the prompt and again before the request.
async function runAct(action, id, opts, ctx, permit, ask) {
  let prompted = false;
  for (;;) {
    if (!settled(ctx)) return null;
    const why = permit ? permit() : '';
    if (why) throw blockedError(why);
    let pw = mediadash.credential();
    let typed = '';
    if (!pw) {
      if (prompted) throw new mediadash.MediaDashError('Wrong or missing MediaDash password', 401, 'auth');
      const got = await (ask || askPassword)();
      if (!settled(ctx)) return null;
      if (!got) return null;
      const whyAfter = permit ? permit() : '';
      if (whyAfter) throw blockedError(whyAfter);
      typed = got;
      pw = got;
      prompted = true;
    }
    try {
      const r = await mediadash.act(action, id, Object.assign({}, opts, { password: pw }));
      if (!settled(ctx)) return null;
      mediadash.settlePassword(typed || mediadash.pendingPassword(), null);
      return r;
    } catch (e) {
      if (!settled(ctx)) return null;
      // Keep a typed password for the retry (a 409 playing confirm). 401 still clears it.
      if (typed) mediadash.setPendingPassword(typed);
      mediadash.settlePassword(typed || mediadash.pendingPassword(), e);
      if (e.code === 'lockout' || e.code === 'auth' || e.status === 401) {
        if (e.code === 'lockout' || prompted) throw e;
        continue;
      }
      throw e;
    }
  }
}

export function staleLine(sinceMs, nowMs) {
  const when = mediadash.ago(sinceMs / 1000, nowMs == null ? undefined : nowMs / 1000);
  return 'Last updated ' + (when || 'just now') + ' · can\'t reach MediaDash';
}

export function updateAllText(names) {
  const list = asList(names);
  if (!list.length) return 'Everything with an update will be updated.';
  if (list.length <= 5) return list.join(', ');
  return list.slice(0, 5).join(', ') + ' and ' + (list.length - 5) + ' more';
}

export function rowKey(row) {
  if (!row) return '';
  if (row.key) return row.kind + ':' + row.key;
  if (row.kind === 'problem') return 'problem:' + (row.id || row.name || '');
  if (row.kind === 'service') return 'service:' + ((row.service && row.service.id) || row.name || '');
  if (row.kind === 'download') return 'download:' + (row.id || ((row.client || '') + '|' + (row.name || '') + '|0'));
  if (row.kind === 'head') return 'head:' + (row.sub ? 's:' : '') + (row.label || '');
  return row.kind || '';
}

// Stable id from MediaDash. An older reply with no id falls back to client, title and index.
export function downloadKey(item, occurrenceIndex) {
  if (item && item.id != null && String(item.id) !== '') return String(item.id);
  return (item && item.client || '') + '|' + (item && item.title || '') + '|' + (occurrenceIndex || 0);
}

// Fresh snapshot, still eligible, and the latest payload still offers this action.
export function actionAllowed({ fresh, eligible, data, action, serviceId }) {
  if (!fresh || !eligible || !data || data.actions_enabled === false) return false;
  if (action === 'check_updates') return true;
  if (action === 'update_all') return asList(data.updates && data.updates.available).length > 0;
  const svc = asList(data.services).find(s => s && s.id === serviceId);
  return !!(svc && asList(svc.actions).indexOf(action) >= 0);
}

// The second confirm is only a real "someone is watching" refusal.
export function playingBlock(err) {
  return !!(err && err.status === 409 && err.code === 'playing');
}

function playingMessage(errorText, gerund) {
  const lead = String(errorText || 'Someone is watching').replace(/[. ]+$/, '');
  return lead + '. ' + gerund + ' will stop their stream.';
}

export function confirmCopy({ action, name, force, errorText, names }) {
  if (action === 'update_all') {
    return {
      title: 'Update all?',
      message: force ? playingMessage(errorText, 'Updating') : updateAllText(names),
      confirmLabel: 'Update all',
    };
  }
  const verb = action === 'restart' ? 'Restart' : 'Update';
  const title = verb + ' ' + (name || 'this') + '?';
  let message;
  if (force) message = playingMessage(errorText, action === 'restart' ? 'Restarting' : 'Updating');
  else if (action === 'restart') message = 'MediaDash will stop this service and start it again.';
  else message = 'MediaDash will update it.';
  return { title, message, confirmLabel: verb };
}

export function passwordStatus(pending, saved) {
  if (pending) return 'Not saved yet';
  if (saved) return 'Set';
  return 'None';
}

export function offlineRows() {
  return [
    { kind: 'retry', label: 'Try again' },
    { kind: 'settings', label: 'Server settings', value: 'Address and password' },
  ];
}

// A stale refresh makes every action row unusable. Retry and settings still work.
export function focusAfterStale(currentKey, rows) {
  const row = (rows || []).find(r => rowKey(r) === currentKey);
  if (row && (row.kind === 'retry' || row.kind === 'settings')) return currentKey || 'retry';
  return 'retry';
}

function updateOffer(item, services) {
  const raw = item && typeof item === 'object' ? item : null;
  const key = raw ? (raw.id || raw.name || '') : String(item || '');
  const svc = asList(services).find(s => s && (s.id === key || s.name === key));
  const name = (svc && (svc.name || svc.id)) || (raw && (raw.name || raw.id)) || key || 'Update';
  const from = (raw && raw.version_from) || (svc && svc.version_from) || '';
  const to = (raw && raw.version_to) || (svc && svc.version_to) || '';
  return { id: (svc && svc.id) || key || name, name, value: from && to ? from + ' → ' + to : '' };
}

export function rowsFor(data) {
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
    head('Downloads');
    downloads.forEach((d, i) => {
      const pct = Math.round(Math.max(0, Math.min(1, Number(d.progress) || 0)) * 100);
      const bits = [];
      if (d.client) bits.push(d.client);
      bits.push(pct + '%');
      if (d.state && d.state !== 'downloading') bits.push(d.state);
      const eta = mediadash.etaLabel(d.eta_s);
      if (eta) bits.push(eta);
      rows.push({
        kind: 'download', id: downloadKey(d, i), name: d.title || 'Download', client: d.client || '',
        value: bits.join(' · '), pct,
      });
    });
  }

  // MediaDash labels streaming services "Watching" (older versions used "Media").
  const groups = new Map([['Media server', []]]);
  services.forEach(s => {
    if (!s || problemIds.has(s.id)) return;
    const group = !s.group || /^(Watching|Media|Streaming)$/i.test(s.group) ? 'Media server' : s.group;
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push(s);
  });
  groups.forEach((items, group) => {
    if (!items.length) return;
    head(group);
    items.forEach(s => {
      rows.push({ kind: 'service', name: s.name || s.id || 'Service', value: s.text || '', status: s.status, service: s });
    });
  });

  const updates = data.updates || {};
  const available = asList(updates.available);
  const countLabel = available.length + (available.length === 1 ? ' update available' : ' updates available');
  head('Updates');
  if (data.actions_enabled === false) {
    available.forEach(item => {
      const offer = updateOffer(item, services);
      rows.push({ kind: 'info', key: 'upd:' + offer.id, label: offer.name, value: offer.value });
    });
    if (updates.running) rows.push({ kind: 'info', key: 'updating', label: 'Updating ' + updates.running + '…' });
    rows.push({ kind: 'info', key: 'actions_off', label: 'Actions are off until MediaDash has a password' });
  } else {
    if (available.length) {
      rows.push({ kind: 'update_all', label: countLabel, value: 'Update all', names: available });
    }
    if (updates.running) rows.push({ kind: 'info', key: 'updating', label: 'Updating ' + updates.running + '…' });
    rows.push({ kind: 'check', label: 'Check for updates' });
  }
  return rows;
}

function rowHeight(row) {
  if (row.kind === 'head') return row.sub ? SUB_H : HEAD_H;
  return ROW_H + GAP;
}

export function ServerScreen() {
  const el = h('div', 'screen server');
  const ambience = useAmbience();
  const rail = Rail(el, { current: 'server', onActivate: nav.activateRail });
  const head = h('div', 'server-head', el);
  const eye = h('div', 'server-eye', head);
  const title = h('h1', 'server-title', head);
  const meta = h('div', 'server-meta', head);
  const actionsWrap = h('div', 'server-actions', head);
  const refreshBtn = h('div', 'btn sm', actionsWrap);
  setText(refreshBtn, 'Refresh');
  const updateAllBtn = h('div', 'btn sm hidden', actionsWrap);
  setText(updateAllBtn, 'Update all');

  const clip = h('div', 'server-clip', el);
  const list = h('div', 'server-track', clip);
  const picker = new Picker(el);

  let rows = [];
  let focusables = [];
  let zone = 'head'; // 'head' | 'list'
  let headIdx = 0;
  let index = 0;
  let scrollY = 0;
  let totalH = 0;
  let data = null;
  let generation = 0;
  let secGen = 0;
  let timer = 0;
  let alive = true;
  let focusKey = '';
  let focusEl = null;
  let acting = false;
  let refreshing = false;
  let refreshAgain = false;
  let covered = false;
  let stale = false;
  let staleError = '';
  let freshAt = 0;
  let landed = false;
  const pool = new Map();

  function loadSections() {
    if (!session.server || !session.server.sections) return;
    const gen = ++secGen;
    session.server.sections().then(secs => {
      if (alive && gen === secGen) rail.setSections(secs || []);
    }, () => {});
  }

  function headButtons() {
    const out = [{ id: 'refresh', el: refreshBtn }];
    if (!updateAllBtn.classList.contains('hidden')) out.push({ id: 'update_all', el: updateAllBtn });
    return out;
  }

  function rememberFocus() {
    const row = focusables[index];
    focusKey = row ? rowKey(row) : '';
  }

  function buildRow(row) {
    if (row.kind === 'head') {
      row.el = h('div', 'server-sec' + (row.sub ? ' sub' : ''));
      row.refs = null;
      return;
    }
    const tall = row.kind === 'problem' || row.kind === 'download';
    row.el = h('div', 'srow' + (tall ? ' server-tall' : ''));
    const refs = {};
    if (row.kind === 'problem') {
      refs.dot = h('i', 'status-dot server-dot', row.el);
      const copy = h('div', 'server-copy', row.el);
      refs.label = h('div', 'srow-label', copy);
      refs.sub = h('div', 'server-sub', copy);
      refs.chip = h('span', 'server-chip', row.el);
    } else if (row.kind === 'download') {
      const copy = h('div', 'server-copy', row.el);
      const top = h('div', 'server-top', copy);
      refs.label = h('span', 'srow-label', top);
      refs.value = h('span', 'srow-value', top);
      const bar = h('div', 'bar server-bar', copy);
      refs.fill = h('i', 'server-fill', bar);
    } else if (row.kind === 'service') {
      const line = h('div', 'server-line', row.el);
      refs.dot = h('i', 'status-dot server-dot', line);
      refs.label = h('span', 'srow-label', line);
      refs.value = h('span', 'srow-value', row.el);
      refs.chip = h('span', 'server-chip', row.el);
    } else {
      refs.label = h('span', 'srow-label', row.el);
      refs.value = h('span', 'srow-value', row.el);
    }
    row.refs = refs;
  }

  function fillRow(row) {
    const refs = row.refs;
    if (row.kind === 'head') { setText(row.el, row.label); return; }
    if (row.kind === 'problem') {
      const dot = 'status-dot server-dot ' + dotTone(row.status);
      if (refs.dot.className !== dot) refs.dot.className = dot;
      setText(refs.label, row.name);
      setText(refs.sub, row.sub || '');
      toggleClass(refs.sub, 'hidden', !row.sub);
      const chip = 'server-chip' + (tone(row.status) ? ' ' + tone(row.status) : '');
      if (refs.chip.className !== chip) refs.chip.className = chip;
      setText(refs.chip, chipText(row.status));
      return;
    }
    if (row.kind === 'download') {
      setText(refs.label, row.name);
      setText(refs.value, row.value || '');
      const scale = Math.max(0, Math.min(1, (row.pct || 0) / 100));
      setTransform(refs.fill, 'scaleX(' + scale + ')');
      return;
    }
    if (row.kind === 'service') {
      const dot = 'status-dot server-dot ' + dotTone(row.status);
      if (refs.dot.className !== dot) refs.dot.className = dot;
      setText(refs.label, row.name);
      setText(refs.value, row.value || '');
      const chip = serviceChip(row.service, row.status);
      if (chip) {
        const cls = 'server-chip' + (chip.tone ? ' ' + chip.tone : '');
        if (refs.chip.className !== cls) refs.chip.className = cls;
        setText(refs.chip, chip.text);
        toggleClass(refs.chip, 'hidden', false);
      } else {
        toggleClass(refs.chip, 'hidden', true);
      }
      return;
    }
    setText(refs.label, row.label || '');
    setText(refs.value, row.value || '');
  }

  function paintList() {
    const seen = new Set();
    rows.forEach(row => {
      const key = rowKey(row);
      row.stable = key;
      seen.add(key);
      const prev = pool.get(key);
      if (prev && prev.kind === row.kind && prev.el) {
        row.el = prev.el;
        row.refs = prev.refs;
      } else {
        if (prev && prev.el && prev.el.parentNode) prev.el.parentNode.removeChild(prev.el);
        buildRow(row);
      }
      fillRow(row);
      pool.set(key, row);
    });
    pool.forEach((prev, key) => {
      if (seen.has(key)) return;
      if (prev.el && prev.el.parentNode) prev.el.parentNode.removeChild(prev.el);
      pool.delete(key);
    });
    let cursor = list.firstChild;
    rows.forEach(row => {
      if (cursor === row.el) cursor = cursor.nextSibling;
      else list.insertBefore(row.el, cursor);
    });
    while (cursor) {
      const next = cursor.nextSibling;
      list.removeChild(cursor);
      cursor = next;
    }
    let y = 0;
    rows.forEach(row => {
      row.y = y;
      row.h = rowHeight(row);
      y += row.h;
    });
    totalH = y;
    focusables = [];
    rows.forEach(row => { if (row.kind !== 'head') focusables.push(row); });
    if (focusKey) {
      const again = focusables.findIndex(r => rowKey(r) === focusKey);
      if (again >= 0) index = again;
    }
    if (!focusables.length) { index = 0; zone = 'head'; }
    else if (index >= focusables.length) index = focusables.length - 1;
    if (focusEl) toggleClass(focusEl, 'focus', false);
    focusEl = null;
    render();
  }

  function render() {
    const btns = headButtons();
    if (headIdx >= btns.length) headIdx = Math.max(0, btns.length - 1);
    const showHead = zone === 'head' && !picker.isOpen && !rail.isOpen();
    toggleClass(refreshBtn, 'focus', showHead && btns[headIdx] && btns[headIdx].id === 'refresh');
    toggleClass(updateAllBtn, 'focus', showHead && btns[headIdx] && btns[headIdx].id === 'update_all');

    const row = focusables[index];
    const elFocus = row && row.el;
    if (focusEl !== elFocus) {
      if (focusEl) toggleClass(focusEl, 'focus', false);
      focusEl = elFocus || null;
    }
    if (focusEl) toggleClass(focusEl, 'focus', zone === 'list' && !picker.isOpen && !rail.isOpen());

    let next = scrollY;
    if (zone === 'list' && row) {
      if (row.y < scrollY) next = row.y;
      else if (row.y + row.h > scrollY + VIEW) next = row.y + row.h - VIEW;
    } else if (!row) next = 0;
    next = Math.max(0, Math.min(next, Math.max(0, totalH - VIEW)));
    scrollY = next;
    setTransform(list, 'translateY(' + (-scrollY) + 'px)');
  }

  function showData(next) {
    rememberFocus();
    data = next;
    stale = false;
    freshAt = Date.now();
    toggleClass(meta, 'stale', false);
    const bits = ['SERVER'];
    if (next.host) bits.push(next.host);
    setText(eye, bits.join(' · '));
    const headWord = next.headline || (next.level === 'ok' ? 'Healthy' : 'Needs attention');
    setText(title, headWord);
    const tTone = next.level === 'bad' ? 'bad' : (next.level === 'warn' || next.level === 'updating' ? 'warn' : 'ok');
    title.className = 'server-title ' + tTone;
    const sysLine = mediadash.systemLine(next);
    setText(meta, 'Checked ' + checkedTime(freshAt) + (sysLine ? ' · ' + sysLine : ''));
    const canBulk = next.actions_enabled !== false && asList(next.updates && next.updates.available).length > 0;
    toggleClass(updateAllBtn, 'hidden', !canBulk);
    rows = rowsFor(next);
    paintList();
    if (!landed) {
      landed = true;
      const problemAt = focusables.findIndex(r => r.kind === 'problem');
      if (problemAt >= 0 && zone === 'head') {
        zone = 'list';
        index = problemAt;
        render();
      }
    }
  }

  function pollNow() {
    return {
      gen: generation,
      account: mediadash.accountKey(),
      kids: kidsOn(),
      origin: mediadash.originOf(mediadash.baseUrl()),
      visible: alive || covered,
      allowed: mediadash.allowed(),
    };
  }

  function showError(err) {
    data = null;
    stale = false;
    toggleClass(meta, 'stale', false);
    toggleClass(updateAllBtn, 'hidden', true);
    const msg = (err && err.message) || 'Can\'t reach MediaDash';
    setText(eye, 'SERVER');
    setText(title, 'Offline');
    title.className = 'server-title bad';
    setText(meta, msg);
    rememberFocus();
    rows = offlineRows();
    paintList();
  }

  function markStale(err) {
    stale = true;
    staleError = (err && err.message) || 'Can\'t reach MediaDash';
    const pickerWas = picker.isOpen;
    const confirmWas = covered && router.top() && router.top().name === 'confirm';
    if (pickerWas) picker.close();
    setText(meta, staleLine(freshAt));
    toggleClass(meta, 'stale', true);
    toggleClass(updateAllBtn, 'hidden', true);
    if (!rows.some(r => r.kind === 'retry')) {
      rows = offlineRows().concat(rows.filter(r => r.kind !== 'update_all' && r.kind !== 'check'));
      if (rows[rows.length - 1].kind === 'head') rows.pop();
    }
    if (zone === 'list') {
      const currentKey = focusables[index] ? rowKey(focusables[index]) : focusKey;
      focusKey = focusAfterStale(currentKey, rows);
    }
    paintList();
    if ((pickerWas || confirmWas) && !acting) notice(staleLine(freshAt));
    if (confirmWas && !acting) router.back();
  }

  async function refresh(force) {
    if (!alive) return;
    if (refreshing) { if (force) refreshAgain = true; return; }
    refreshing = true;
    refreshAgain = false;
    const gen = generation;
    const started = { gen, account: mediadash.accountKey(), kids: kidsOn(), origin: mediadash.originOf(mediadash.baseUrl()) };
    if (!data) {
      setText(eye, 'SERVER');
      setText(title, 'Checking…');
      title.className = 'server-title';
      toggleClass(meta, 'stale', false);
      toggleClass(updateAllBtn, 'hidden', true);
      setText(meta, '');
      render();
    }
    try {
      const next = await mediadash.fetchServer();
      if (gen !== generation || !mediadash.acceptLevel(next, started, pollNow())) return;
      showData(next);
    } catch (e) {
      if (gen !== generation || !mediadash.pollCurrent(started, pollNow())) return;
      if (data) markStale(e);
      else showError(e);
    } finally {
      refreshing = false;
      if (refreshAgain && alive) refresh(true);
    }
  }

  function arm() {
    clearInterval(timer);
    timer = setInterval(() => { if (alive && !picker.isOpen && !rail.isOpen() && !acting) refresh(false); }, 10000);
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
      const why = blocked(value, svc && svc.id);
      if (why) { notice(why); return; }
      if (value === 'test_indexers') doAct(value, svc.id);
      else confirmService(svc, value);
    });
  }

  function blocked(action, serviceId) {
    if (mediadash.locked()) return 'Too many wrong passwords. Try again in a few minutes';
    if (!mediadash.allowed()) {
      if (kidsOn()) return 'Kids mode is on';
      if (mediadash.mode() === 'off') return 'MediaDash is off';
      return 'Only the server owner can do that';
    }
    if (stale || !data) return staleError || 'Can\'t reach MediaDash';
    if (!actionAllowed({ fresh: true, eligible: true, data, action, serviceId })) return 'That action is no longer available';
    return '';
  }

  const FRESH_MS = 15000;
  async function ensureFresh(action, id) {
    if (data && !stale && Date.now() - freshAt <= FRESH_MS) return blocked(action, id);
    const started = { gen: generation, account: mediadash.accountKey(), kids: kidsOn(), origin: mediadash.originOf(mediadash.baseUrl()) };
    let next;
    try { next = await mediadash.fetchServer(); } catch (e) { return (e && e.message) || 'Can\'t reach MediaDash'; }
    if (started.gen !== generation || !mediadash.acceptLevel(next, started, pollNow())) return 'That action is no longer available';
    showData(next);
    return blocked(action, id);
  }

  function askHere() {
    covered = true;
    return askPassword();
  }

  function pushConfirm(screen) {
    covered = true;
    hideNotice();
    router.push(screen);
  }

  function finishAct(r, ctx) {
    if (!r || !settled(ctx)) return false;
    notice(r.message || 'Done');
    if (!settled(ctx)) return false;
    router.back();
    return true;
  }

  function confirmScreen(svc, action, force, errorText) {
    const copy = confirmCopy({ action, name: svc && svc.name, force, errorText });
    const id = svc && svc.id;
    return ConfirmScreen({
      title: copy.title,
      message: copy.message,
      confirmLabel: copy.confirmLabel,
      confirmIcon: action === 'restart' ? icons.restart : icons.download,
      danger: !!force,
      run: async () => {
        if (acting) return false;
        acting = true;
        const ctx = capture();
        try {
          const why = await ensureFresh(action, id);
          if (why) throw new Error(why);
          if (!settled(ctx)) return false;
          const r = await runAct(action, id, force ? { force: true } : undefined, ctx, () => blocked(action, id), askHere);
          if (!settled(ctx)) return false;
          return finishAct(r, ctx) ? undefined : false;
        } catch (e) {
          if (!settled(ctx)) return false;
          if (!force && (action === 'restart' || action === 'update') && playingBlock(e)) {
            router.replace(confirmScreen(svc, action, true, e.message));
            return false;
          }
          throw e;
        } finally {
          acting = false;
        }
      },
    });
  }

  function confirmService(svc, action) {
    const why = blocked(action, svc && svc.id);
    if (why) { notice(why); return; }
    pushConfirm(confirmScreen(svc, action, false));
  }

  function confirmAll(row, force, errorText) {
    const copy = confirmCopy({ action: 'update_all', force, errorText, names: row && row.names });
    return ConfirmScreen({
      title: copy.title,
      message: copy.message,
      confirmLabel: copy.confirmLabel,
      confirmIcon: icons.download,
      danger: !!force,
      run: async () => {
        if (acting) return false;
        acting = true;
        const ctx = capture();
        try {
          const why = await ensureFresh('update_all', '');
          if (why) throw new Error(why);
          if (!settled(ctx)) return false;
          const r = await runAct('update_all', '', force ? { force: true } : undefined, ctx, () => blocked('update_all', ''), askHere);
          if (!settled(ctx)) return false;
          if (r) finishAct(r, ctx);
          else return false;
        } catch (e) {
          if (!settled(ctx)) return false;
          throw e;
        } finally {
          acting = false;
        }
      },
    });
  }

  async function doAct(action, id) {
    if (acting) return;
    acting = true;
    const row = focusables[index];
    if (row && row.el) toggleClass(row.el, 'busy', true);
    const ctx = capture();
    try {
      const why = await ensureFresh(action, id);
      if (why) { if (settled(ctx)) notice(why); return; }
      if (!settled(ctx)) return;
      const r = await runAct(action, id, undefined, ctx, () => blocked(action, id), askHere);
      if (!r || !settled(ctx)) return;
      notice(r.message || 'Done');
      if (settled(ctx)) refresh(true);
    } catch (e) {
      if (!settled(ctx)) return;
      notice(e.message || 'Couldn\'t do that');
    } finally {
      acting = false;
      if (row && row.el) toggleClass(row.el, 'busy', false);
    }
  }

  function activate(row) {
    if (!row || acting) return;
    if (row.kind === 'retry') { refresh(true); return; }
    if (row.kind === 'settings') { router.push(ServerSettingsScreen()); return; }
    if (mediadash.locked()) {
      notice('Too many wrong passwords. Try again in a few minutes');
      return;
    }
    if (stale || !data) {
      notice(staleError || 'Can\'t reach MediaDash');
      return;
    }
    if (row.kind === 'check') { doAct('check_updates', ''); return; }
    if (row.kind === 'update_all') {
      const why = blocked('update_all', '');
      if (why) { notice(why); return; }
      pushConfirm(confirmAll(row, false));
      return;
    }
    if (row.kind === 'problem' || row.kind === 'service') { openActions(row); return; }
  }

  loadSections();

  return {
    el,
    name: 'server',
    crumb: 'Server',
    onShow() {
      if (!mediadash.allowed()) { router.back(); return; }
      covered = false;
      ambience.restore();
      dress(el);
      rail.paintWho();
      rail.syncServer();
      loadSections();
      alive = true;
      refresh(true);
      arm();
    },
    onHide() { alive = false; generation++; clearInterval(timer); timer = 0; },
    destroy() { alive = false; covered = false; generation++; secGen++; clearInterval(timer); rail.destroy(); },
    onKey(action) {
      if (rail.isOpen()) {
        const r = rail.onKey(action);
        if (r === 'closed') render();
        return true;
      }
      if (picker.isOpen) {
        const handled = picker.onKey(action);
        if (!picker.isOpen) render();
        return handled;
      }
      if (zone === 'head') {
        const btns = headButtons();
        if (action === 'up') { rail.openRail(); render(); return true; }
        if (action === 'down') {
          if (focusables.length) { zone = 'list'; index = 0; render(); }
          return true;
        }
        if (action === 'left') { headIdx = Math.max(0, headIdx - 1); render(); return true; }
        if (action === 'right') { headIdx = Math.min(btns.length - 1, headIdx + 1); render(); return true; }
        if (action === 'enter') {
          if (acting) return true;
          const b = btns[headIdx];
          if (b && b.id === 'refresh') refresh(true);
          else if (b && b.id === 'update_all') {
            const why = blocked('update_all', '');
            if (why) { notice(why); return true; }
            pushConfirm(confirmAll({ names: asList(data.updates && data.updates.available) }, false));
          }
          return true;
        }
        return false;
      }
      if (action === 'up') {
        if (index === 0) { zone = 'head'; headIdx = 0; render(); return true; }
        if (focusables.length) { index = Math.max(0, index - 1); render(); }
        return true;
      }
      if (action === 'down') {
        if (focusables.length) { index = Math.min(focusables.length - 1, index + 1); render(); }
        return true;
      }
      if (action === 'left') return true;
      if (action === 'enter') {
        if (acting) return true;
        activate(focusables[index]);
        return true;
      }
      return false;
    },
  };
}

export function ServerSettingsScreen() {
  const el = h('div', 'screen settings');
  const ambience = useAmbience();
  const crumb = mountCrumb(el);
  h('h1', 'sub-title', el).textContent = 'Server';
  const clip = h('div', 'sub-clip', el);
  const list = h('div', 'settings-track', clip);
  const foot = h('div', 'sub-help', el);
  foot.textContent = 'MediaDash on this server (port ' + mediadash.DEFAULT_PORT + ') reports health, downloads and '
    + 'updates. It\'s found automatically when it runs on the same machine as your media server.';

  let index = 0;
  let items = [];
  let status = 'Checking…';
  const checks = createLatest();
  let fromPrompt = false;   // a prompt's onDone runs its own check

  function addressValue() {
    const m = mediadash.mode();
    if (m === 'off') return 'Off';
    if (m === 'manual') return 'Manual';
    return 'Automatic';
  }

  function check() {
    checks.start(async (gen) => {
      const base = mediadash.baseUrl();
      if (!base) {
        if (!checks.current(gen)) return;
        status = mediadash.mode() === 'off' ? 'Off' : 'No local server address to try';
        build();
        return;
      }
      status = 'Checking…';
      build();
      try {
        const data = await mediadash.fetchServer();
        if (!checks.current(gen)) return;
        mediadash.rememberLevel(data, mediadash.originOf(base));
        status = 'Connected · ' + (data.title || data.host || 'MediaDash');
      } catch (e) {
        if (!checks.current(gen)) return;
        status = e.message;
      }
      build();
    });
  }

  function build() {
    list.innerHTML = '';
    items = [
      { label: 'Connection', value: status, run: check, action: 'Check again' },
      { label: 'Address', value: addressValue(), run: cycleAddress },
      { label: 'Manual address', value: mediadash.manualUrl().replace(/^https?:\/\//, '') || '—', run: editAddress },
      { label: 'Password', value: passwordStatus(mediadash.pendingPassword(), mediadash.password()), run: editPassword },
      { label: 'Forget password', value: mediadash.password() ? 'Saved' : 'None', run: forgetPassword },
    ];
    items.forEach(it => {
      it.el = h('div', 'srow', list);
      h('span', 'srow-label', it.el).textContent = it.label;
      h('span', 'srow-value', it.el).textContent = it.value + (it.action ? ' · ' + it.action : '');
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
    fromPrompt = true;
    router.push(PromptScreen({
      title: 'MediaDash address',
      hint: 'e.g. 192.168.1.10:' + mediadash.DEFAULT_PORT + '. Leave empty for automatic',
      value: mediadash.manualUrl().replace(/^http:\/\//, ''),
      placeholder: plexLanHost() ? plexLanHost() + ':' + mediadash.DEFAULT_PORT : '192.168.1.10:' + mediadash.DEFAULT_PORT,
      onDone: v => { mediadash.setManualUrl(v); check(); },
    }));
  }

  function editPassword() {
    if (mediadash.locked()) {
      notice('Too many wrong passwords. Try again in a few minutes');
      return;
    }
    router.push(PromptScreen({
      title: 'MediaDash password',
      hint: 'Used for the next action. Saved if that works.',
      secret: true,
      onDone: v => { mediadash.setPendingPassword(v); build(); },
    }));
  }

  function forgetPassword() {
    mediadash.forgetPassword();
    build();
  }

  return {
    el,
    name: 'server-settings',
    crumb: 'Server',
    onShow(screen) {
      crumb.set(screen && screen.from);
      ambience.restore();
      if (fromPrompt) { fromPrompt = false; build(); return; }
      check();
    },
    onKey(action) {
      if (action === 'up') { index = Math.max(0, index - 1); render(); return true; }
      if (action === 'down') { index = Math.min(items.length - 1, index + 1); render(); return true; }
      if (action === 'enter') { if (items[index]) items[index].run(); return true; }
      return false;
    },
    destroy() { checks.bump(); },
  };
}
