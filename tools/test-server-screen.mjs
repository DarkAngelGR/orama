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
const { rowsFor, updateAllText, rowKey, staleLine } = await import('../app/js/screens/server.js');

test('read-only mode still lists updates and hides the action rows', () => {
  const rows = rowsFor({
    actions_enabled: false,
    updates: { available: ['Radarr', 'Sonarr'], running: 'Bazarr' },
    problems: [], services: [], downloads: [],
  });
  assert.equal(rows.some(r => r.kind === 'update_all' || r.kind === 'check'), false);
  assert.ok(rows.some(r => r.label === '2 updates available'));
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
  assert.equal(rowKey({ kind: 'download', name: 'The Long Field', client: 'qBittorrent' }), 'download:The Long Field|qBittorrent');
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
