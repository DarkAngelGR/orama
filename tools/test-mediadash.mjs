import assert from 'node:assert/strict';
import { test, beforeEach } from 'node:test';

globalThis.window = {};
globalThis.localStorage = new Map();
localStorage.getItem = key => localStorage.get(key) ?? null;
localStorage.setItem = (key, value) => localStorage.set(key, value);
localStorage.removeItem = key => localStorage.delete(key);

const { session } = await import('../app/js/session.js');
const store = await import('../app/js/util/store.js');
const dash = await import('../app/js/plex/mediadash.js');

let calls = [];

function serve(status, data) {
  calls = [];
  globalThis.fetch = async (url, opts = {}) => {
    calls.push({ url, method: opts.method || 'GET', headers: opts.headers || {}, body: opts.body });
    if (status === 'down') throw new TypeError('Failed to fetch');
    return { status, ok: status >= 200 && status < 300, json: async () => data };
  };
}

const GOOD = {
  product: 'mediadash', title: 'dagrhome', host: 'DXP4800Plus', level: 'bad', headline: 'Radarr is down',
  playing: 2,
  system: { cpu: 24, mem: 30, temp: 61, uptime_s: 2030400, disks: [{ name: 'Media · /volume1', free: 12094627905536 }] },
};

beforeEach(() => {
  session.server = { uri: 'http://192.168.1.10:32400', owned: true };
  dash.setManualUrl('');
  dash.setMode('auto');
  dash.setPassword('');
  store.set('mdSeen', undefined);
  store.set('mdLevel', undefined);
  store.set('kids', undefined);
});

test('auto uses the Plex LAN host on port 8765; manual gains a port; off tries nothing', () => {
  assert.deepEqual(dash.candidates(), ['http://192.168.1.10:8765']);
  assert.equal(dash.baseUrl(), 'http://192.168.1.10:8765');
  dash.setManualUrl('10.0.0.8');
  assert.deepEqual(dash.candidates(), ['http://10.0.0.8:8765']);
  dash.setManualUrl('http://10.0.0.8:9000/');
  assert.equal(dash.baseUrl(), 'http://10.0.0.8:9000');
  dash.setMode('off');
  assert.deepEqual(dash.candidates(), []);
  assert.equal(dash.baseUrl(), '');
});

test('a reply that is not MediaDash is rejected', async () => {
  serve(200, { product: 'nginx' });
  await assert.rejects(dash.fetchServer(), /isn't MediaDash/);
  serve(200, GOOD);
  const data = await dash.fetchServer();
  assert.equal(data.title, 'dagrhome');
  assert.equal(dash.levelMark(), 'bad');
});

test('the host is named when MediaDash cannot be reached', async () => {
  serve('down');
  await assert.rejects(dash.fetchServer(), /Can't reach MediaDash at 192\.168\.1\.10:8765/);
});

test('actions send the password header and map 401, 429 and the server error', async () => {
  dash.setPassword('s3cret');
  serve(200, { ok: true, message: 'Restarting Radarr…' });
  const r = await dash.act('restart', 'radarr', { force: true });
  assert.equal(r.message, 'Restarting Radarr…');
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].url, 'http://192.168.1.10:8765/api/tv/action');
  assert.equal(calls[0].headers['X-Password'], 's3cret');
  assert.deepEqual(JSON.parse(calls[0].body), { action: 'restart', id: 'radarr', force: true });

  serve(401, { error: 'password required' });
  await assert.rejects(dash.act('update', 'radarr'), e => e.status === 401 && /Wrong or missing MediaDash password/.test(e.message));
  serve(429, { error: 'locked' });
  await assert.rejects(dash.act('update', 'radarr'), /Too many wrong passwords, try again in a few minutes/);
  serve(409, { error: 'Already updating' });
  await assert.rejects(dash.act('update', 'radarr'), e => e.status === 409 && e.message === 'Already updating');
});

test('the system line and a down service older than 10 minutes', () => {
  assert.equal(dash.systemLine(GOOD), 'CPU 24%  ·  Memory 30%  ·  61°  ·  11 TB free  ·  up 23d 12h  ·  2 playing');
  const now = 1_000_000;
  const data = { problems: [
    { id: 'radarr', name: 'Radarr', status: 'down', since: now - 700 },
    { id: 'bazarr', name: 'Bazarr', status: 'error', since: now - 800 },
    { id: 'sonarr', name: 'Sonarr', status: 'warn', since: now - 900 },
    { id: 'fresh', name: 'Fresh', status: 'down', since: now - 30 },
  ] };
  const first = dash.pendingProblem(data, now);
  assert.equal(dash.problemNotice(first), 'Radarr is down · Server');
  dash.rememberProblem(first);
  assert.equal(dash.problemNotice(dash.pendingProblem(data, now)), 'Bazarr has an error · Server');
});

test('home stays quiet for kids, when it is off, and when nothing answers', async () => {
  store.set('kids', { on: true });
  serve(200, GOOD);
  assert.equal(await dash.homeNotice(), '');
  assert.equal(calls.length, 0);
  store.set('kids', undefined);
  dash.setMode('off');
  assert.equal(await dash.homeNotice(), '');
  assert.equal(calls.length, 0);
  dash.setMode('auto');
  serve('down');
  assert.equal(await dash.homeNotice(), '');
});
