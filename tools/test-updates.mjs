import assert from 'node:assert/strict';
import { test, beforeEach } from 'node:test';
globalThis.window = {};
globalThis.localStorage = new Map();
localStorage.getItem = key => localStorage.get(key) ?? null;
localStorage.setItem = (key, value) => localStorage.set(key, value);
localStorage.removeItem = key => localStorage.delete(key);

const { session } = await import('../app/js/session.js');
const updates = await import('../app/js/plex/updates.js');

const STATUS = { product: 'flexplex-installer', installed: '0.31.0', latest: { version: '0.32.0', notes: '' } };
let calls = [];

// routes: { 'http://host:port/path': { status, data } | 'down' }
function serve(routes) {
  calls = [];
  globalThis.fetch = async (url, opts = {}) => {
    const path = url.split('?')[0];
    calls.push((opts.method || 'GET') + ' ' + path);
    const r = routes[path];
    if (!r || r === 'down') throw new TypeError('Failed to fetch');
    return { status: r.status, ok: r.status >= 200 && r.status < 300, json: async () => r.data };
  };
}

beforeEach(() => {
  session.server = { uri: 'http://192.168.1.10:32400' };
  updates.setMode('auto');
});

test('Orama Server answers on 8789 under /api/updates', async () => {
  serve({ 'http://192.168.1.10:8789/api/updates/status': { status: 200, data: STATUS },
    'http://192.168.1.10:8789/api/updates/check': { status: 200, data: STATUS } });
  const s = await updates.installerStatus();
  assert.equal(s.latest.version, '0.32.0');
  assert.equal(updates.baseUrl(), 'http://192.168.1.10:8789');
  await updates.installerCheck();
  assert.equal(calls.at(-1), 'POST http://192.168.1.10:8789/api/updates/check');
});

test('an older Watchlist Sync on 8789 falls through to the standalone installer on 8790', async () => {
  serve({ 'http://192.168.1.10:8789/api/updates/status': { status: 404, data: { error: 'not found' } },
    'http://192.168.1.10:8790/api/status': { status: 200, data: STATUS },
    'http://192.168.1.10:8790/api/install': { status: 202, data: { started: true } } });
  await updates.installerStatus();
  assert.equal(updates.baseUrl(), 'http://192.168.1.10:8790');
  const r = await updates.startInstall('0.32.0');
  assert.equal(r.started, true);
  assert.equal(calls.at(-1), 'POST http://192.168.1.10:8790/api/install');
});

test('a password prompt is reported over an unreachable fallback', async () => {
  serve({ 'http://192.168.1.10:8789/api/updates/status': { status: 401, data: {} },
    'http://192.168.1.10:8790/api/status': 'down' });
  await assert.rejects(updates.installerStatus(), /needs its password/);
});

test('nothing running says it cannot reach Orama Server', async () => {
  serve({});
  await assert.rejects(updates.installerStatus(), /Can't reach Orama Server at 192\.168\.1\.10:87(89|90)/);
});

test('a manual address without a port means Orama Server; :8790 tries the installer first', async () => {
  updates.setManualUrl('192.168.1.20');
  assert.deepEqual(updates.candidates().map(c => c.base + c.api),
    ['http://192.168.1.20:8789/api/updates', 'http://192.168.1.20:8789/api']);
  updates.setManualUrl('192.168.1.20:8790');
  assert.deepEqual(updates.candidates().map(c => c.base + c.api),
    ['http://192.168.1.20:8790/api', 'http://192.168.1.20:8790/api/updates']);
  updates.setManualUrl('');
});
