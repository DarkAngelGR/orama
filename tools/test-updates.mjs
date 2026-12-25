import assert from 'node:assert/strict';
import { test, beforeEach } from 'node:test';
globalThis.window = {};
globalThis.localStorage = new Map();
localStorage.getItem = key => localStorage.get(key) ?? null;
localStorage.setItem = (key, value) => localStorage.set(key, value);
localStorage.removeItem = key => localStorage.delete(key);

const { session } = await import('../app/js/session.js');
const updates = await import('../app/js/plex/updates.js');
const watchlist = await import('../app/js/plex/watchlist.js');
const { VERSION } = await import('../app/js/config.js');

const STATUS = { product: 'flexplex-installer', installed: '0.31.0', latest: { version: '0.32.0', notes: '' } };
let calls = [];
let lastOpts = [];

// routes: { 'http://host:port/path': { status, data } | 'down' }
function serve(routes) {
  calls = [];
  lastOpts = [];
  globalThis.fetch = async (url, opts = {}) => {
    const path = url.split('?')[0];
    calls.push((opts.method || 'GET') + ' ' + path);
    lastOpts.push(opts);
    const r = routes[path];
    if (!r || r === 'down') throw new TypeError('Failed to fetch');
    return { status: r.status, ok: r.status >= 200 && r.status < 300, json: async () => r.data };
  };
}

beforeEach(() => {
  session.server = { uri: 'http://192.168.1.10:32400', owned: true };
  updates.setMode('auto');
  updates.setPassword('');
  watchlist.setMode('auto');
  watchlist.setManualUrl('');
  watchlist.setPassword('');
});

test('Orama Server answers on 8789 under /api/updates', async () => {
  serve({ 'http://192.168.1.10:8789/api/updates/status': { status: 200, data: STATUS },
    'http://192.168.1.10:8789/api/updates/check': { status: 200, data: STATUS } });
  const s = await updates.installerStatus();
  assert.equal(s.latest.version, '0.32.0');
  assert.equal(updates.baseUrl(), 'http://192.168.1.10:8789');
  await updates.installerCheck();
  assert.equal(calls.at(-1), 'POST http://192.168.1.10:8789/api/updates/check');
  assert.equal(lastOpts.at(-1).headers['Content-Type'], 'application/json');
  assert.equal(lastOpts.at(-1).body, '{}');
});

test('an older Watchlist Sync on 8789 falls through to the standalone installer on 8790', async () => {
  serve({ 'http://192.168.1.10:8789/api/updates/status': { status: 404, data: { error: 'not found' } },
    'http://192.168.1.10:8790/api/status': { status: 200, data: STATUS },
    'http://192.168.1.10:8790/api/install': { status: 202, data: { started: true } } });
  await updates.installerStatus();
  assert.equal(updates.baseUrl(), 'http://192.168.1.10:8790');
  const r = await updates.startInstall('0.33.0');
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

test('update fetches refuse redirects', async () => {
  serve({ 'http://192.168.1.10:8789/api/updates/status': { status: 200, data: STATUS } });
  await updates.installerStatus();
  assert.equal(lastOpts[0].redirect, 'error');
});

test('auto mode never sends a password to a shared server', async () => {
  session.server = { uri: 'http://192.168.1.10:32400', owned: false };
  updates.setPassword('update-secret');
  watchlist.setPassword('companion-secret');
  serve({ 'http://192.168.1.10:8789/api/updates/status': { status: 200, data: STATUS } });
  await updates.installerStatus();
  assert.equal(lastOpts[0].headers.Authorization, undefined);
});

test('the Downloads password is reused only on the same origin', async () => {
  updates.setManualUrl('192.168.1.20:8789');
  watchlist.setManualUrl('192.168.1.10:8789');
  watchlist.setPassword('companion-secret');
  serve({
    'http://192.168.1.20:8789/api/updates/status': { status: 200, data: STATUS },
    'http://192.168.1.10:8789/api/updates/status': { status: 200, data: STATUS },
    'https://192.168.1.10:8789/api/updates/status': { status: 200, data: STATUS },
  });
  await updates.installerStatus();
  assert.equal(lastOpts[0].headers.Authorization, undefined);

  updates.setManualUrl('192.168.1.10:8789');
  await updates.installerStatus();
  assert.match(lastOpts.at(-1).headers.Authorization, /^Basic /);

  updates.setManualUrl('https://192.168.1.10:8789');
  await updates.installerStatus();
  assert.equal(lastOpts.at(-1).headers.Authorization, undefined);
});

test('an update password stays on the origin it was saved for', async () => {
  updates.setManualUrl('192.168.1.10:8789');
  updates.setPassword('update-secret');
  serve({
    'http://192.168.1.10:8789/api/updates/status': { status: 200, data: STATUS },
    'http://10.0.0.8:8789/api/updates/status': { status: 200, data: STATUS },
  });
  await updates.installerStatus();
  assert.match(lastOpts[0].headers.Authorization, /^Basic /);

  updates.setManualUrl('10.0.0.8:8789');
  assert.equal(updates.password(), '');
  await updates.installerStatus();
  assert.equal(lastOpts.at(-1).headers.Authorization, undefined);
});

test('auto mode does not send server A password after switching to server B', async () => {
  updates.setPassword('update-secret');
  serve({ 'http://192.168.1.10:8789/api/updates/status': { status: 200, data: STATUS } });
  await updates.installerStatus();
  assert.match(lastOpts[0].headers.Authorization, /^Basic /);

  session.server = { uri: 'http://10.0.0.8:32400', owned: true };
  serve({ 'http://10.0.0.8:8789/api/updates/status': { status: 200, data: STATUS } });
  await updates.installerStatus();
  assert.equal(lastOpts[0].headers.Authorization, undefined);
});

test('a legacy update password is dropped and asked for again', async () => {
  const { set } = await import('../app/js/util/store.js');
  updates.setMode('auto');
  set('upPassword', 'legacy-secret');
  set('upPasswordOrigin', undefined);
  assert.equal(updates.password(), '');
  assert.equal(updates.passwordNeeded(), true);
  serve({ 'http://192.168.1.10:8789/api/updates/status': { status: 401, data: {} } });
  await assert.rejects(updates.installerStatus(), /Enter the Orama Server password again/);
  assert.equal(lastOpts[0].headers.Authorization, undefined);
});

test('auto mode does not send an 8789 password to a legacy installer on 8790', async () => {
  updates.setPassword('update-secret');
  serve({
    'http://192.168.1.10:8789/api/updates/status': { status: 404, data: { error: 'not found' } },
    'http://192.168.1.10:8790/api/status': { status: 200, data: STATUS },
  });
  await updates.installerStatus();
  assert.equal(updates.baseUrl(), 'http://192.168.1.10:8790');
  const first = lastOpts.find((_, i) => calls[i].includes('192.168.1.10:8789'));
  const legacy = lastOpts.find((_, i) => calls[i].includes('192.168.1.10:8790'));
  assert.match(first.headers.Authorization, /^Basic /);
  assert.equal(legacy.headers.Authorization, undefined);
});

test('a manual legacy installer address keeps its own password', async () => {
  updates.setManualUrl('192.168.1.10:8790');
  updates.setPassword('legacy-secret');
  serve({ 'http://192.168.1.10:8790/api/status': { status: 200, data: STATUS } });
  await updates.installerStatus();
  assert.equal(updates.baseUrl(), 'http://192.168.1.10:8790');
  assert.match(lastOpts[0].headers.Authorization, /^Basic /);
});

test('startInstall rejects an older version and allows reinstalling the running one', async () => {
  serve({
    'http://192.168.1.10:8789/api/updates/status': { status: 200, data: STATUS },
    'http://192.168.1.10:8789/api/updates/install': { status: 202, data: { started: true } },
  });
  await updates.installerStatus();
  await assert.rejects(() => updates.startInstall('0.1.0'), /No newer version/);
  const again = await updates.startInstall(VERSION);
  assert.equal(again.started, true);
  assert.equal(updates.offerInstall(VERSION), true);
  assert.equal(updates.offerInstall('0.1.0'), false);
  assert.equal(updates.offerInstall('9.9.9'), true);
});
