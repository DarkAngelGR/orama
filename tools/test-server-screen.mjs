import assert from 'node:assert/strict';
import { test } from 'node:test';

const noop = () => {};
const classList = { add: noop, remove: noop, toggle: noop, contains: () => false };
globalThis.document = {
  documentElement: { classList },
  addEventListener: noop,
  removeEventListener: noop,
  activeElement: null,
  createElement: () => ({ classList, style: {}, appendChild: noop, setAttribute: noop, className: '' }),
  getElementById: () => null,
  querySelectorAll: () => [],
  body: { appendChild: noop, insertBefore: () => ({}) },
};
globalThis.window = { addEventListener: noop, removeEventListener: noop };
globalThis.localStorage = new Map();
localStorage.getItem = key => localStorage.get(key) ?? null;
localStorage.setItem = (key, value) => localStorage.set(key, value);
localStorage.removeItem = key => localStorage.delete(key);

const { railItemKey, railFocusIndex } = await import('../app/js/ui/rail.js');
const {
  rowsFor, updateAllText, rowKey, staleLine, downloadKey, actionAllowed, playingBlock, confirmCopy,
  passwordStatus, offlineRows, focusAfterStale, createLatest,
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
  assert.equal(first.message, 'It will stop and start again.');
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
