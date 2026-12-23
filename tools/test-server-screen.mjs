import assert from 'node:assert/strict';
import { test } from 'node:test';

const noop = () => {};
function makeClassList(el) {
  const set = new Set();
  return {
    add(...names) { names.forEach(n => set.add(n)); el._syncClass(); },
    remove(...names) { names.forEach(n => set.delete(n)); el._syncClass(); },
    toggle(name, force) {
      const on = force === undefined ? !set.has(name) : !!force;
      if (on) set.add(name);
      else set.delete(name);
      el._syncClass();
      return on;
    },
    contains(name) { return set.has(name); },
    _set: set,
  };
}

function makeEl(tag = 'div') {
  const el = {
    tagName: tag.toUpperCase(),
    children: [],
    parentNode: null,
    style: {},
    _className: '',
    _text: '',
    _innerHTML: '',
    _syncClass() { this._className = Array.from(this.classList._set).join(' '); },
    get className() { return this._className; },
    set className(v) {
      this.classList._set.clear();
      String(v || '').split(/\s+/).filter(Boolean).forEach(c => this.classList._set.add(c));
      this._className = String(v || '');
    },
    get textContent() { return this._text; },
    set textContent(v) { this._text = String(v == null ? '' : v); },
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) {
      this._innerHTML = String(v == null ? '' : v);
      if (this._innerHTML === '') this.children = [];
    },
    get firstChild() { return this.children[0] || null; },
    get nextSibling() {
      if (!this.parentNode) return null;
      const idx = this.parentNode.children.indexOf(this);
      return idx >= 0 ? (this.parentNode.children[idx + 1] || null) : null;
    },
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === rootDoc.body) return true;
        cur = cur.parentNode;
      }
      return false;
    },
    appendChild(child) {
      if (child.parentNode) {
        const idx = child.parentNode.children.indexOf(child);
        if (idx >= 0) child.parentNode.children.splice(idx, 1);
      }
      child.parentNode = this;
      this.children.push(child);
      return child;
    },
    insertBefore(child, ref) {
      if (child.parentNode) {
        const oldIdx = child.parentNode.children.indexOf(child);
        if (oldIdx >= 0) child.parentNode.children.splice(oldIdx, 1);
      }
      child.parentNode = this;
      const idx = ref ? this.children.indexOf(ref) : -1;
      if (idx >= 0) this.children.splice(idx, 0, child);
      else this.children.push(child);
      return child;
    },
    removeChild(child) {
      const idx = this.children.indexOf(child);
      if (idx >= 0) this.children.splice(idx, 1);
      child.parentNode = null;
      return child;
    },
    remove() {
      if (this.parentNode) this.parentNode.removeChild(this);
    },
    setAttribute() {},
    getContext(type) {
      if (type !== '2d') return null;
      return {
        createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
        putImageData: noop,
      };
    },
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
    querySelectorAll(sel) {
      const parts = sel.trim().split(/\s+/);
      let current = [this];
      for (const part of parts) {
        const classes = part.split('.').filter(Boolean);
        const next = [];
        const walk = node => {
          for (const c of node.children) {
            if (classes.every(cls => c.classList.contains(cls))) next.push(c);
            walk(c);
          }
        };
        for (const root of current) walk(root);
        current = next;
      }
      return current;
    },
  };
  el.classList = makeClassList(el);
  return el;
}

const rootDoc = {
  documentElement: makeEl('html'),
  body: makeEl('body'),
  activeElement: null,
  addEventListener: noop,
  removeEventListener: noop,
  createElement: tag => makeEl(tag),
  getElementById: () => null,
  querySelectorAll: sel => rootDoc.body.querySelectorAll(sel),
};
globalThis.document = rootDoc;
globalThis.window = { addEventListener: noop, removeEventListener: noop };
globalThis.localStorage = new Map();
localStorage.getItem = key => localStorage.get(key) ?? null;
localStorage.setItem = (key, value) => localStorage.set(key, value);
localStorage.removeItem = key => localStorage.delete(key);
globalThis.requestAnimationFrame = () => 0;
globalThis.cancelAnimationFrame = noop;

const router = await import('../app/js/router.js');
const { hideNotice } = await import('../app/js/ui/notice.js');
const { session } = await import('../app/js/session.js');
const mediadash = await import('../app/js/plex/mediadash.js');
const { railItemKey, railFocusIndex } = await import('../app/js/ui/rail.js');
const {
  rowsFor, updateAllText, rowKey, staleLine, downloadKey, actionAllowed, playingBlock, confirmCopy,
  passwordStatus, offlineRows, focusAfterStale, createLatest, ServerScreen,
} = await import('../app/js/screens/server.js');

test('read-only mode lists each update and hides the action rows', () => {
  const rows = rowsFor({
    actions_enabled: false,
    updates: { available: ['radarr', 'tailscale'], running: 'Bazarr' },
    problems: [],
    services: [
      { id: 'radarr', name: 'Radarr', version_from: '5.14.0', version_to: '5.15.1' },
      { id: 'tailscale', name: 'Tailscale' },
    ],
    downloads: [],
  });
  assert.equal(rows.some(r => r.kind === 'update_all' || r.kind === 'check'), false);
  const updates = rows.filter(r => r.kind === 'info' && String(r.key || '').indexOf('upd:') === 0);
  assert.equal(updates.length, 2);
  assert.equal(updates[0].label, 'Radarr');
  assert.equal(updates[0].value, '5.14.0 → 5.15.1');
  assert.equal(updates[1].label, 'Tailscale');
  assert.equal(updates[1].value, '');
  assert.ok(rows.some(r => r.label === 'Updating Bazarr…'));
  assert.ok(rows.some(r => r.label === 'Actions are off until MediaDash has a password'));
  assert.equal(rows.filter(r => r.kind === 'head' && r.label === 'Updates').length, 1);
});

test('actions on still offers Update all and Check', () => {
  const rows = rowsFor({
    actions_enabled: true,
    updates: { available: ['Radarr'], running: 'Bazarr' },
    problems: [], services: [], downloads: [],
  });
  assert.equal(rows.some(r => r.kind === 'update_all'), true);
  assert.equal(rows.some(r => r.kind === 'check'), true);
  assert.ok(rows.some(r => r.label === 'Updating Bazarr…'));
});

test('unknown since and eta are not shown as an age', () => {
  const rows = rowsFor({
    problems: [{ id: 'radarr', name: 'Radarr', status: 'down', text: 'Not reachable', since: null }],
    services: [],
    downloads: [{ title: 'Film', client: 'qBittorrent', progress: 0.5, eta_s: null, state: 'downloading' }],
    updates: {},
  });
  assert.equal(rows.find(r => r.kind === 'problem').sub, 'Not reachable');
  assert.equal(/left/.test(rows.find(r => r.kind === 'download').value), false);
});

test('a failed refresh keeps the last update time', () => {
  const now = 1_700_000_000_000;
  assert.equal(staleLine(now - 120000, now), 'Last updated 2m ago · can\'t reach MediaDash');
  assert.equal(staleLine(now, now), 'Last updated just now · can\'t reach MediaDash');
});

test('update all confirm names stop at five', () => {
  assert.equal(updateAllText(['a', 'b']), 'a, b');
  assert.equal(updateAllText(['a', 'b', 'c', 'd', 'e', 'f', 'g']), 'a, b, c, d, e and 2 more');
  assert.equal(updateAllText([]), 'Everything with an update will be updated.');
});

test('row keys stay put for problems, downloads and update rows', () => {
  assert.equal(rowKey({ kind: 'problem', id: 'radarr', name: 'Radarr' }), 'problem:radarr');
  assert.equal(rowKey({ kind: 'service', name: 'Plex', service: { id: 'plex' } }), 'service:plex');
  assert.equal(rowKey({ kind: 'download', id: 'dl-1', name: 'The Long Field', client: 'qBittorrent' }), 'download:dl-1');
  assert.equal(rowKey({ kind: 'download', name: 'The Long Field', client: 'qBittorrent' }), 'download:qBittorrent|The Long Field|0');
  assert.equal(rowKey({ kind: 'info', key: 'actions_off', label: 'x' }), 'info:actions_off');
  assert.equal(rowKey({ kind: 'check', label: 'Check for updates' }), 'check');
  assert.equal(rowKey({ kind: 'update_all', label: '2 updates available' }), 'update_all');
});

test('rail focus stays on the library that had it', () => {
  const items = [
    { id: 'home' },
    { id: 'section', section: { key: '1', title: 'Movies' } },
    { id: 'section', section: { key: '2', title: 'Shows' } },
    { id: 'server' },
  ];
  assert.equal(railItemKey(items[2]), 'section:2');
  assert.equal(railFocusIndex(items, { open: true, current: '1', keepKey: 'section:2' }), 2);
  assert.equal(railFocusIndex(items, { open: true, current: '1', keepKey: 'server' }), 3);
  assert.equal(railFocusIndex(items, { open: false, current: '2', keepKey: 'section:2' }), 2);
  assert.equal(railFocusIndex(items, { open: true, current: '1', keepKey: 'section:9' }), 1);
});

test('two downloads with the same title stay separate rows', () => {
  const rows = rowsFor({
    problems: [], services: [], updates: {},
    downloads: [
      { title: 'Harbor Lights S02E04', client: 'SABnzbd', progress: 0.8 },
      { id: 'job-b', title: 'Harbor Lights S02E04', client: 'SABnzbd', progress: 0.1 },
      { title: 'Harbor Lights S02E04', client: 'SABnzbd', progress: 0.2 },
    ],
  });
  const keys = rows.filter(r => r.kind === 'download').map(rowKey);
  assert.deepEqual(keys, [
    'download:SABnzbd|Harbor Lights S02E04|0',
    'download:job-b',
    'download:SABnzbd|Harbor Lights S02E04|2',
  ]);
  assert.equal(new Set(keys).size, 3);
  assert.equal(downloadKey({ id: 'job-b', title: 'Harbor Lights S02E04' }, 1), 'job-b');
  assert.equal(downloadKey({ title: 'Film', client: 'qBittorrent' }, 4), 'qBittorrent|Film|4');
});

test('an action is allowed only while the snapshot, the eligibility and the service still agree', () => {
  const data = {
    actions_enabled: true,
    services: [{ id: 'jellyfin', actions: ['restart', 'update'] }],
    updates: { available: ['radarr'] },
  };
  const ok = { fresh: true, eligible: true, data };
  assert.equal(actionAllowed(Object.assign({ action: 'restart', serviceId: 'jellyfin' }, ok)), true);
  assert.equal(actionAllowed(Object.assign({ action: 'update', serviceId: 'jellyfin' }, ok)), true);
  assert.equal(actionAllowed(Object.assign({ action: 'test_indexers', serviceId: 'jellyfin' }, ok)), false);
  assert.equal(actionAllowed(Object.assign({ action: 'restart', serviceId: 'plex' }, ok)), false);
  assert.equal(actionAllowed(Object.assign({ action: 'update_all' }, ok)), true);
  assert.equal(actionAllowed(Object.assign({ action: 'check_updates' }, ok)), true);
  assert.equal(actionAllowed({ fresh: false, eligible: true, data, action: 'restart', serviceId: 'jellyfin' }), false);
  assert.equal(actionAllowed({ fresh: true, eligible: false, data, action: 'restart', serviceId: 'jellyfin' }), false);
  assert.equal(actionAllowed({
    fresh: true, eligible: true, action: 'check_updates',
    data: { actions_enabled: false, services: [], updates: { available: ['radarr'] } },
  }), false);
  assert.equal(actionAllowed({
    fresh: true, eligible: true, action: 'update_all',
    data: { actions_enabled: true, services: [], updates: { available: [] } },
  }), false);
});

test('playback confirm escalates only for a 409 playing code, and says it once', () => {
  assert.equal(playingBlock({ status: 409, code: 'playing' }), true);
  assert.equal(playingBlock({ status: 409, code: 'busy' }), false);
  assert.equal(playingBlock({ status: 500, code: 'playing' }), false);
  assert.equal(playingBlock({ status: 409, code: '' }), false);
  const first = confirmCopy({ action: 'restart', name: 'Jellyfin' });
  assert.equal(first.title, 'Restart Jellyfin?');
  assert.equal(first.message, 'MediaDash will stop this service and start it again.');
  assert.equal(first.confirmLabel, 'Restart');
  const second = confirmCopy({ action: 'restart', name: 'Jellyfin', force: true, errorText: 'Someone is watching on Jellyfin' });
  assert.equal(second.title, 'Restart Jellyfin?');
  assert.equal(second.message, 'Someone is watching on Jellyfin. Restarting will stop their stream.');
  const update = confirmCopy({ action: 'update', name: 'Jellyfin', force: true, errorText: 'Someone is watching on Jellyfin.' });
  assert.equal(update.title, 'Update Jellyfin?');
  assert.equal(update.message, 'Someone is watching on Jellyfin. Updating will stop their stream.');
  const all = confirmCopy({ action: 'update_all', names: ['Radarr', 'Sonarr'], force: true, errorText: 'Someone is watching on Jellyfin' });
  assert.equal(all.title, 'Update all?');
  assert.equal(all.message, 'Someone is watching on Jellyfin. Updating will stop their stream.');
  assert.equal(confirmCopy({ action: 'update', name: 'Jellyfin' }).message, 'MediaDash will update it.');
});

test('a cold failure offers Try again first, and a stale focus lands there', () => {
  const rows = offlineRows();
  assert.equal(rows[0].kind, 'retry');
  assert.equal(rows[0].label, 'Try again');
  assert.equal(rows[1].label, 'Server settings');
  assert.equal(focusAfterStale('service:plex', rows.concat([{ kind: 'service', name: 'Plex', service: { id: 'plex' } }])), 'retry');
  assert.equal(focusAfterStale('retry', rows), 'retry');
  assert.equal(focusAfterStale('settings', rows), 'settings');
});

test('a settings password is described as unsaved until it is stored', () => {
  assert.equal(passwordStatus('secret', ''), 'Not saved yet');
  assert.equal(passwordStatus('secret', 'old'), 'Not saved yet');
  assert.equal(passwordStatus('', 'saved'), 'Set');
  assert.equal(passwordStatus('', ''), 'None');
});

test('one settings check runs at a time and the latest request wins', async () => {
  const gate = createLatest();
  const log = [];
  let release;
  let wait = true;
  const run = gate.start(async (gen) => {
    log.push('start');
    if (wait) {
      wait = false;
      await new Promise(r => { release = r; });
    }
    if (gate.current(gen)) log.push('apply');
  });
  gate.start(async () => { log.push('ignored'); });
  assert.deepEqual(log, ['start']);
  release();
  await run;
  assert.deepEqual(log, ['start', 'start', 'apply']);
});

test('rowsFor orders Needs attention, Downloads, Media server (and existing service groups), Updates', () => {
  const rows = rowsFor({
    actions_enabled: true,
    problems: [{ id: 'sonarr', name: 'Sonarr', status: 'down', text: 'Not reachable' }],
    services: [
      { id: 'radarr', name: 'Radarr', status: 'ok', text: 'Up', group: 'Automation' },
      { id: 'plex', name: 'Plex', status: 'ok', text: 'Idle', group: 'Watching' },
      { id: 'sonarr', name: 'Sonarr', status: 'down', text: 'Not reachable', group: 'Automation' },
    ],
    downloads: [{ id: 'dl-1', title: 'Movie', client: 'SABnzbd', progress: 0.4 }],
    updates: { available: ['plex'] },
  });
  const heads = rows.filter(r => r.kind === 'head').map(r => r.label);
  assert.deepEqual(heads, ['Needs attention', 'Downloads', 'Media server', 'Automation', 'Updates']);
});

test('ServerScreen focuses Refresh during initial Checking, preserves Refresh focus on stale error, and guards Update all', async () => {
  const container = makeEl('div');
  rootDoc.body.appendChild(container);
  router.init(container, () => false);

  const prevServer = session.server;
  const prevFetch = globalThis.fetch;
  session.server = { owned: true, sections: async () => [] };
  mediadash.setManualUrl('http://127.0.0.1:8765');

  let resolveFirst;
  let fetchMode = 'pending';
  globalThis.fetch = () => {
    if (fetchMode === 'pending') {
      return new Promise(r => { resolveFirst = r; });
    }
    if (fetchMode === 'fail') {
      return Promise.reject(new Error('Network down'));
    }
    return Promise.resolve({
      ok: true,
      status: 200,
      json: async () => ({
        product: 'mediadash',
        level: 'warn',
        headline: '1 update',
        actions_enabled: true,
        problems: [],
        services: [{ id: 'plex', name: 'Plex', status: 'ok', text: 'Idle', actions: ['restart'] }],
        downloads: [],
        updates: { available: ['radarr'] },
      }),
    });
  };

  const screen = ServerScreen();
  try {
    router.reset(screen);

    const buttons = screen.el.querySelectorAll('.server-actions .btn');
    const refreshBtn = buttons[0];
    const updateAllBtn = buttons[1];

    // First load: Checking... must focus Refresh immediately.
    assert.equal(screen.el.querySelector('.server-title').textContent, 'Checking…');
    assert.equal(refreshBtn.classList.contains('focus'), true);
    assert.equal(updateAllBtn.classList.contains('hidden'), true);

    // Resolve first load with available updates.
    resolveFirst({
      ok: true,
      status: 200,
      json: async () => ({
        product: 'mediadash',
        level: 'warn',
        headline: '1 update',
        actions_enabled: true,
        problems: [],
        services: [{ id: 'plex', name: 'Plex', status: 'ok', text: 'Idle', actions: ['restart'] }],
        downloads: [],
        updates: { available: ['radarr'] },
      }),
    });
    await new Promise(resolve => setImmediate(resolve));

    assert.equal(refreshBtn.classList.contains('focus'), true);
    assert.equal(updateAllBtn.classList.contains('hidden'), false);

    // Press Refresh while focused on Refresh, and make the request fail -> stale payload.
    fetchMode = 'fail';
    assert.equal(screen.onKey('enter'), true);
    await new Promise(resolve => setImmediate(resolve));

    // Focus must stay on Refresh (not jump to Try again), and Update all must be hidden/guarded.
    assert.equal(refreshBtn.classList.contains('focus'), true);
    assert.equal(updateAllBtn.classList.contains('hidden'), true);
    assert.equal(screen.el.querySelectorAll('.srow').some(r => r.classList.contains('focus')), false);
    assert.equal(router.top(), screen);

    // Navigating right on header must not move onto hidden Update all.
    screen.onKey('right');
    assert.equal(refreshBtn.classList.contains('focus'), true);
    assert.equal(updateAllBtn.classList.contains('focus'), false);

    // Stale data remains readable, with no update actions.
    screen.onKey('down');
    const srows = screen.el.querySelectorAll('.srow');
    assert.equal(srows[0].querySelector('.srow-label').textContent, 'Try again');
    assert.ok(!srows.some(r => r.querySelector('.srow-value').textContent === 'Update all'));
    assert.ok(!srows.some(r => r.querySelector('.srow-label').textContent === 'Check for updates'));

    fetchMode = 'ok';
    assert.equal(srows[0].classList.contains('focus'), true);
    screen.onKey('enter');
    await new Promise(resolve => setImmediate(resolve));

    // Back in list on row 0; move up to Refresh, then right to Update all.
    screen.onKey('up');
    assert.equal(refreshBtn.classList.contains('focus'), true);
    assert.equal(updateAllBtn.classList.contains('hidden'), false);
    screen.onKey('right');
    assert.equal(updateAllBtn.classList.contains('focus'), true);

    // Verify Update all focus moves to Refresh when markStale hides Update all.
    fetchMode = 'fail';
    screen.onShow(); // runs refresh(true) while Update all is focused
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(updateAllBtn.classList.contains('hidden'), true);
    assert.equal(refreshBtn.classList.contains('focus'), true);
  } finally {
    hideNotice();
    screen.destroy();
    session.server = prevServer;
    globalThis.fetch = prevFetch;
    mediadash.setManualUrl('');
    mediadash.setMode('auto');
    container.remove();
  }
});

test('first load with problems focuses the first problem, not Refresh', async () => {
  const container = makeEl('div');
  rootDoc.body.appendChild(container);
  router.init(container, () => false);
  const prevServer = session.server;
  const prevFetch = globalThis.fetch;
  session.server = { owned: true, sections: async () => [] };
  mediadash.setManualUrl('http://127.0.0.1:8765');
  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      product: 'mediadash',
      level: 'bad',
      headline: 'Radarr is down',
      actions_enabled: true,
      problems: [{ id: 'radarr', name: 'Radarr', status: 'down', text: 'Not reachable' }],
      services: [{ id: 'plex', name: 'Plex', status: 'ok', text: 'Idle', actions: ['restart'] }],
      downloads: [],
      updates: { available: [] },
    }),
  });
  const screen = ServerScreen();
  try {
    router.reset(screen);
    assert.equal(screen.el.querySelector('.server-title').textContent, 'Checking…');
    assert.equal(screen.el.querySelector('.server-actions .btn').classList.contains('focus'), true);
    await new Promise(resolve => setImmediate(resolve));
    const problem = screen.el.querySelectorAll('.srow').find(r => r.querySelector('.srow-label') && r.querySelector('.srow-label').textContent === 'Radarr');
    assert.ok(problem);
    assert.equal(problem.classList.contains('focus'), true);
    assert.equal(screen.el.querySelector('.server-actions .btn').classList.contains('focus'), false);
  } finally {
    hideNotice();
    screen.destroy();
    session.server = prevServer;
    globalThis.fetch = prevFetch;
    mediadash.setManualUrl('');
    mediadash.setMode('auto');
    container.remove();
  }
});

test('Server keeps header or offline list focus during repeated cold failures', async () => {
  const container = makeEl('div');
  router.init(container, () => false);
  const prevServer = session.server;
  const prevFetch = globalThis.fetch;
  session.server = { owned: true, sections: async () => [] };
  mediadash.setManualUrl('http://127.0.0.1:8765');
  globalThis.fetch = async () => { throw new Error('Offline'); };
  const screen = ServerScreen();
  try {
    router.reset(screen);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(screen.el.querySelector('.server-title').textContent, 'Offline');
    assert.ok(screen.el.querySelector('.server-actions .btn').classList.contains('focus'));
    screen.onKey('down');
    screen.onKey('down');
    const settings = screen.el.querySelectorAll('.srow')[1];
    assert.equal(settings.querySelector('.srow-label').textContent, 'Server settings');
    screen.onShow();
    assert.ok(settings.classList.contains('focus'));
    await new Promise(resolve => setImmediate(resolve));
    assert.ok(settings.classList.contains('focus'));
  } finally {
    screen.destroy();
    session.server = prevServer;
    globalThis.fetch = prevFetch;
    mediadash.setManualUrl('');
  }
});
