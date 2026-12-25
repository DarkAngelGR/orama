import assert from 'node:assert/strict';
import { test, beforeEach } from 'node:test';

globalThis.window = {};
globalThis.localStorage = new Map();
localStorage.getItem = key => localStorage.get(key) ?? null;
localStorage.setItem = (key, value) => localStorage.set(key, value);
localStorage.removeItem = key => localStorage.delete(key);

const { session, ownsServer, signOut, reconnect, useProfile, useServer } = await import('../app/js/session.js');
const store = await import('../app/js/util/store.js');
const dash = await import('../app/js/plex/mediadash.js');

let calls = [];

function serve(status, data) {
  calls = [];
  globalThis.fetch = async (url, opts = {}) => {
    calls.push({ url, method: opts.method || 'GET', headers: opts.headers || {}, body: opts.body, redirect: opts.redirect });
    if (status === 'down') throw new TypeError('Failed to fetch');
    return { status, ok: status >= 200 && status < 300, json: async () => data };
  };
}

function basic(pw) {
  return 'Basic ' + Buffer.from('orama:' + pw, 'utf8').toString('base64');
}

const GOOD = {
  product: 'mediadash', title: 'dagrhome', host: 'DXP4800Plus', level: 'bad', headline: 'Radarr is down',
  playing: 2,
  system: { cpu: 24, mem: 30, temp: 61, uptime_s: 2030400, disks: [{ name: 'Media · /volume1', free: 12094627905536 }] },
};

beforeEach(() => {
  session.token = 'owner-token';
  session.accountToken = 'owner-token';
  session.user = { uuid: 'owner', title: 'Alex' };
  session.server = { uri: 'http://192.168.1.10:32400', owned: true, id: 'srv' };
  store.set('mdPasswords', undefined);
  store.set('mdPassword', undefined);
  store.set('mdSeen', undefined);
  store.set('mdLevel', undefined);
  store.set('kids', undefined);
  store.set('server', undefined);
  dash.setManualUrl('');
  dash.setMode('auto');
  dash.setPassword('');
  dash.setPendingPassword('');
  dash.clearLockouts();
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
  assert.equal(dash.storedLevel(), '');
  dash.rememberLevel(data);
  assert.equal(dash.levelMark(), 'bad');
  assert.equal(dash.storedLevel(), 'bad');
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
  assert.equal(calls[0].headers.Authorization, basic('s3cret'));
  assert.equal(calls[0].redirect, 'error');
  assert.equal(calls[0].headers['X-Password'], undefined);
  assert.equal(calls[0].headers['Content-Type'], 'application/json');
  assert.deepEqual(JSON.parse(calls[0].body), { action: 'restart', id: 'radarr', force: true });

  serve(401, { error: 'password required', code: 'auth' });
  await assert.rejects(dash.act('update', 'radarr'), e => e.status === 401 && e.code === 'auth' && /Wrong or missing MediaDash password/.test(e.message));
  serve(429, { error: 'locked', code: 'lockout' });
  await assert.rejects(dash.act('update', 'radarr'), e => e.code === 'lockout' && e.message === 'Too many wrong passwords. Try again in a few minutes');
  dash.clearLockouts();
  serve(429, { error: 'Wait 30 seconds', code: 'cooldown' });
  await assert.rejects(dash.act('update', 'radarr'), e => e.code === 'cooldown' && e.message === 'Wait 30 seconds');
  serve(409, { error: 'Already updating', code: 'busy' });
  await assert.rejects(dash.act('update', 'radarr'), e => e.status === 409 && e.code === 'busy' && e.message === 'Already updating');
  serve(409, { error: 'Someone is watching', code: 'playing' });
  await assert.rejects(dash.act('restart', 'plex'), e => e.status === 409 && e.code === 'playing' && e.message === 'Someone is watching');
  serve(502, { error: 'Plex did not answer', code: 'upstream' });
  await assert.rejects(dash.act('restart', 'plex'), e => e.code === 'upstream' && e.message === 'Plex did not answer');
});

test('a POST counts only when the JSON says ok', async () => {
  dash.setPassword('s3cret');
  globalThis.fetch = async () => ({ status: 200, ok: true, json: async () => { throw new SyntaxError('not json'); } });
  await assert.rejects(dash.act('restart', 'radarr'), /MediaDash answered 200/);
  serve(200, { message: 'Restarting' });
  await assert.rejects(dash.act('restart', 'radarr'), /MediaDash answered 200/);
  serve(200, { ok: true, message: 'Restarting Radarr…' });
  assert.equal((await dash.act('restart', 'radarr')).ok, true);
  serve(200, { ok: true, message: 'Restart queued', queued: true });
  const queued = await dash.act('restart', 'radarr');
  assert.equal(queued.ok, true);
  assert.equal(queued.queued, true);
  assert.equal(queued.message, 'Restart queued');
});

test('a Greek password is HTTP Basic of the UTF-8 bytes', async () => {
  const pw = 'κωδικός';
  dash.setPassword(pw);
  serve(200, { ok: true, message: 'ok' });
  await dash.act('restart', 'radarr');
  assert.equal(calls[0].headers.Authorization, 'Basic b3JhbWE6zrrPic60zrnOus+Mz4I=');
  assert.equal(calls[0].headers.Authorization, basic(pw));
  assert.equal(calls[0].headers['X-Password'], undefined);
});

test('requests are refused unless the owner has Kids off and MediaDash on', async () => {
  serve(200, GOOD);
  session.server = { uri: 'http://192.168.1.10:32400', owned: false, id: 'srv' };
  assert.equal(dash.allowed(), false);
  await assert.rejects(dash.fetchServer(), /owner/);
  assert.equal(calls.length, 0);
  session.server = { uri: 'http://192.168.1.10:32400', owned: true, id: 'srv' };
  store.set('kids', { on: true });
  assert.equal(dash.allowed(), false);
  await assert.rejects(dash.act('restart', 'radarr'), /Kids mode/);
  assert.equal(calls.length, 0);
  store.set('kids', undefined);
  dash.setMode('off');
  assert.equal(dash.allowed(), false);
  await assert.rejects(dash.fetchServer(), /off/);
  assert.equal(calls.length, 0);
});

test('a saved password is only sent for the same owner and origin', async () => {
  dash.setPassword('s3cret');
  serve(200, { ok: true, message: 'ok' });
  await dash.act('restart', 'radarr');
  assert.equal(calls[0].headers.Authorization, basic('s3cret'));

  session.user = { uuid: 'other', title: 'Other' };
  serve(200, { ok: true, message: 'ok' });
  await dash.act('restart', 'radarr');
  assert.equal(calls[0].headers.Authorization, undefined);

  session.user = { uuid: 'owner', title: 'Alex' };
  dash.setManualUrl('http://10.0.0.9:8765');
  serve(200, { ok: true, message: 'ok' });
  await dash.act('restart', 'radarr');
  assert.equal(calls[0].url, 'http://10.0.0.9:8765/api/tv/action');
  assert.equal(calls[0].headers.Authorization, undefined);
});

test('sign-out clears every saved MediaDash password', () => {
  dash.setPassword('s3cret');
  session.user = { uuid: 'other', title: 'Other' };
  dash.setManualUrl('http://10.0.0.8:8765');
  dash.setPassword('other-secret');
  signOut();
  session.token = 'owner-token';
  session.user = { uuid: 'owner', title: 'Alex' };
  session.server = { uri: 'http://192.168.1.10:32400', owned: true, id: 'srv' };
  dash.setManualUrl('');
  dash.setMode('auto');
  assert.equal(dash.password(), '');
  session.user = { uuid: 'other', title: 'Other' };
  dash.setManualUrl('http://10.0.0.8:8765');
  assert.equal(dash.password(), '');
});

test('a typed password is stored only after success, and a 401 clears it', () => {
  assert.equal(dash.passwordToStore('secret', null), 'secret');
  assert.equal(dash.passwordToStore('', null), null);
  assert.equal(dash.passwordToStore('secret', { status: 401, code: 'auth' }), '');
  assert.equal(dash.passwordToStore('secret', { status: 429, code: 'lockout' }), null);
  assert.equal(dash.passwordToStore('secret', { status: 409, code: 'playing' }), null);
});

test('unknown times are not the epoch and are left out of notices', () => {
  const now = 1_000_000;
  assert.equal(dash.ago(null, now), '');
  assert.equal(dash.ago(undefined, now), '');
  assert.equal(dash.etaLabel(null), '');
  assert.equal(dash.etaLabel(undefined), '');
  assert.equal(dash.etaLabel(0), '0s left');
  assert.equal(dash.ago(now - 120, now), '2m ago');
  const data = { problems: [
    { id: 'radarr', name: 'Radarr', status: 'down', since: null },
    { id: 'sonarr', name: 'Sonarr', status: 'error', since: now - 800 },
  ] };
  assert.equal(dash.pendingProblem(data, now).id, 'sonarr');
});

test('homeNotice does not mark an outage seen', async () => {
  const since = Math.floor(Date.now() / 1000) - 700;
  serve(200, Object.assign({}, GOOD, { problems: [{ id: 'radarr', name: 'Radarr', status: 'down', since }] }));
  const hit = await dash.homeNotice();
  assert.equal(hit.text, 'Radarr is down. Open Server to see what is affected.');
  assert.equal(dash.pendingProblem({ problems: [{ id: 'radarr', name: 'Radarr', status: 'down', since }] }).id, 'radarr');
  dash.rememberProblem(hit.problem);
  assert.equal(dash.pendingProblem({ problems: [{ id: 'radarr', name: 'Radarr', status: 'down', since }] }), null);
});

test('a home poll is stale after hide, a profile change, or Kids mode', () => {
  const started = { gen: 1, account: 'a', kids: false };
  const now = { gen: 1, account: 'a', kids: false, visible: true, allowed: true };
  assert.equal(dash.pollCurrent(started, now), true);
  assert.equal(dash.pollCurrent(started, Object.assign({}, now, { gen: 2 })), false);
  assert.equal(dash.pollCurrent(started, Object.assign({}, now, { account: 'b' })), false);
  assert.equal(dash.pollCurrent(started, Object.assign({}, now, { kids: true })), false);
  assert.equal(dash.pollCurrent(started, Object.assign({}, now, { visible: false })), false);
  assert.equal(dash.pollCurrent(started, Object.assign({}, now, { allowed: false })), false);
});

test('slow actions get a longer deadline', () => {
  assert.equal(dash.actionTimeout('test_indexers'), 60000);
  assert.equal(dash.actionTimeout('check_updates'), 30000);
  assert.equal(dash.actionTimeout('restart'), 8000);
});

test('the deadline still applies while the body is read', async () => {
  const realTimeout = globalThis.setTimeout;
  globalThis.setTimeout = (fn, ms) => realTimeout(fn, Math.min(Number(ms) || 0, 30));
  let signal;
  globalThis.fetch = (url, opts) => {
    signal = opts.signal;
    return Promise.resolve({
      status: 200,
      ok: true,
      json: () => new Promise((resolve, reject) => {
        const fail = () => {
          const err = new Error('aborted');
          err.name = 'AbortError';
          reject(err);
        };
        if (signal.aborted) fail();
        else signal.addEventListener('abort', fail);
      }),
    });
  };
  try {
    const pending = dash.fetchServer();
    const guard = new Promise((_, reject) => realTimeout(() => reject(new Error('deadline did not abort the body')), 500));
    await Promise.race([
      assert.rejects(pending, /Can't reach MediaDash/),
      guard,
    ]);
    assert.equal(signal.aborted, true);
  } finally {
    globalThis.setTimeout = realTimeout;
  }
});

function resourceResponse(owned) {
  return {
    ok: true,
    status: 200,
    text: async () => JSON.stringify([{ name: 'Home', provides: 'server', clientIdentifier: 'srv', owned }]),
  };
}

test('ownership is cached only for the profile that asked', async () => {
  globalThis.fetch = async () => resourceResponse(true);
  const server = { id: 'srv', uri: 'http://192.168.1.10:32400' };
  session.server = server;
  store.set('server', { id: 'srv', uri: 'http://192.168.1.10:32400', name: 'Home' });
  assert.equal(await ownsServer(), true);
  assert.equal(server.owned, true);
  assert.equal(store.get('server').owned, true);
});

test('a late ownership lookup is dropped when the profile or server changed', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  globalThis.fetch = async () => { await gate; return resourceResponse(true); };
  const first = { id: 'srv', uri: 'http://192.168.1.10:32400' };
  session.server = first;
  store.set('server', { id: 'srv', uri: 'http://192.168.1.10:32400' });
  const pending = ownsServer();
  session.token = 'other-token';
  release();
  assert.equal(await pending, null);
  assert.equal(first.owned, undefined);
  assert.equal(store.get('server').owned, undefined);

  let release2;
  const gate2 = new Promise(resolve => { release2 = resolve; });
  globalThis.fetch = async () => { await gate2; return resourceResponse(true); };
  session.token = 'owner-token';
  const started = { id: 'srv', uri: 'http://192.168.1.10:32400' };
  session.server = started;
  store.set('server', { id: 'srv', uri: 'http://192.168.1.10:32400' });
  const pending2 = ownsServer();
  session.server = { id: 'srv', uri: 'http://192.168.1.10:32400' };
  release2();
  assert.equal(await pending2, null);
  assert.equal(started.owned, undefined);
  assert.notEqual(session.server.owned, true);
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
  assert.equal(dash.problemNotice(first), 'Radarr is down. Open Server to see what is affected.');
  dash.rememberProblem(first);
  assert.equal(dash.problemNotice(dash.pendingProblem(data, now)), 'Bazarr has an error. Open Server to see what is affected.');
});

test('a lockout lasts five minutes on that MediaDash origin only', async () => {
  const origin = 'http://192.168.1.10:8765';
  dash.noteLockout(origin, 1_000_000);
  assert.equal(dash.locked(origin, 1_000_000 + 1000), true);
  assert.equal(dash.locked('http://10.0.0.9:8765', 1_000_000 + 1000), false);
  assert.equal(dash.locked(origin, 1_000_000 + 5 * 60 * 1000), false);

  dash.clearLockouts();
  dash.setPassword('s3cret');
  serve(429, { error: 'locked', code: 'lockout' });
  await assert.rejects(dash.act('restart', 'radarr'), e => e.code === 'lockout');
  serve(200, { ok: true, message: 'ok' });
  await assert.rejects(dash.act('restart', 'radarr'), e => e.code === 'lockout' && e.status === 429);
  assert.equal(calls.length, 0);
  dash.setManualUrl('http://10.0.0.9:8765');
  serve(200, { ok: true, message: 'ok' });
  assert.equal((await dash.act('restart', 'radarr')).ok, true);
});

test('a settings password stays in memory until an action with it succeeds', () => {
  dash.setPendingPassword('typed');
  assert.equal(dash.password(), '');
  assert.equal(dash.pendingPassword(), 'typed');
  assert.equal(dash.credential(), 'typed');
  dash.settlePassword('typed', { status: 409, code: 'playing' });
  assert.equal(dash.password(), '');
  assert.equal(dash.pendingPassword(), 'typed');
  dash.settlePassword('typed', null);
  assert.equal(dash.password(), 'typed');
  assert.equal(dash.pendingPassword(), '');
  // A mistyped replacement is rejected on its own: the working saved one stays.
  dash.setPendingPassword('next');
  dash.settlePassword('next', { status: 401, code: 'auth' });
  assert.equal(dash.password(), 'typed');
  assert.equal(dash.pendingPassword(), '');
  // The saved one itself being rejected does clear it.
  dash.settlePassword('typed', { status: 401, code: 'auth' });
  assert.equal(dash.password(), '');

  dash.setPassword('saved');
  session.user = { uuid: 'other', title: 'Other' };
  dash.setManualUrl('http://10.0.0.9:8765');
  dash.setPassword('other-saved');
  session.user = { uuid: 'owner', title: 'Alex' };
  dash.setManualUrl('');
  dash.setMode('auto');
  dash.forgetPassword();
  assert.equal(dash.password(), '');
  session.user = { uuid: 'other', title: 'Other' };
  dash.setManualUrl('http://10.0.0.9:8765');
  assert.equal(dash.password(), 'other-saved');
});

test('a late bad level from origin A does not replace a good level from origin B', () => {
  dash.rememberLevel({ level: 'ok' }, 'http://10.0.0.2:8765');
  const started = { gen: 1, account: 'owner', kids: false, origin: 'http://10.0.0.1:8765' };
  const nowB = { gen: 1, account: 'owner', kids: false, origin: 'http://10.0.0.2:8765', visible: true, allowed: true };
  assert.equal(dash.acceptLevel({ level: 'bad' }, started, nowB), false);
  assert.equal(dash.storedLevel('http://10.0.0.2:8765'), 'ok');
  assert.equal(dash.levelMark('http://10.0.0.2:8765'), '');
  const nowA = Object.assign({}, nowB, { origin: 'http://10.0.0.1:8765' });
  assert.equal(dash.acceptLevel({ level: 'bad' }, started, nowA), true);
  assert.equal(dash.levelMark('http://10.0.0.1:8765'), 'bad');
  assert.equal(dash.storedLevel('http://10.0.0.2:8765'), 'ok');
  assert.equal(dash.pollDue('http://10.0.0.2:8765', 1000, 5000), true);
  dash.notePolled('http://10.0.0.2:8765', 4500);
  assert.equal(dash.pollDue('http://10.0.0.2:8765', 1000, 5000), false);
  assert.equal(dash.pollDue('http://10.0.0.1:8765', 1000, 5000), true);
});

test('ownership is not looked up while MediaDash is off', async () => {
  dash.setMode('off');
  session.server = { id: 'srv', uri: 'http://192.168.1.10:32400' };
  let called = false;
  globalThis.fetch = async () => { called = true; return { ok: true, status: 200, text: async () => '[]' }; };
  assert.equal(await dash.ensureShown(), false);
  assert.equal(called, false);
  assert.equal(session.server.owned, undefined);
});

test('concurrent ownership checks share one lookup', async () => {
  let fetches = 0;
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  globalThis.fetch = async () => {
    fetches += 1;
    await gate;
    return {
      ok: true, status: 200,
      text: async () => JSON.stringify([{ name: 'Home', provides: 'server', clientIdentifier: 'srv', owned: true }]),
    };
  };
  const server = { id: 'srv', uri: 'http://192.168.1.10:32400' };
  session.server = server;
  store.set('server', { id: 'srv', uri: 'http://192.168.1.10:32400' });
  const first = ownsServer();
  const second = ownsServer();
  assert.equal(fetches, 1);
  release();
  assert.equal(await first, true);
  assert.equal(await second, true);
  assert.equal(fetches, 1);
  assert.equal(server.owned, true);
});

function plexResource(owned, token) {
  return {
    name: 'Home', provides: 'server', clientIdentifier: 'srv', owned, accessToken: token,
    connections: [{ uri: 'http://192.168.1.10:32400', address: '192.168.1.10', port: 32400, local: true }],
  };
}

test('an owner reconnect resolving after a switch to a managed profile leaves owned false', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  globalThis.fetch = async (url) => {
    await gate;
    const u = String(url);
    if (u.indexOf('/resources') >= 0) {
      return { ok: true, status: 200, text: async () => JSON.stringify([plexResource(true, 'owner-access')]) };
    }
    return { ok: true, status: 200, text: async () => JSON.stringify({ MediaContainer: { machineIdentifier: 'srv' } }) };
  };
  session.token = 'owner-token';
  session.user = { uuid: 'owner', title: 'Alex' };
  session.server = { id: 'srv', uri: 'http://192.168.1.10:32400', name: 'Home', token: 'owner-access', owned: true };
  store.set('server', { id: 'srv', uri: 'http://192.168.1.10:32400', name: 'Home', token: 'owner-access', owned: true });
  const pending = reconnect();
  useProfile('managed-token', { title: 'Sam', uuid: 'managed' });
  useServer(plexResource(false, 'managed-access'), 'http://192.168.1.10:32400');
  release();
  assert.equal(await pending, null);
  assert.equal(session.token, 'managed-token');
  assert.equal(session.server.owned, false);
  assert.equal(store.get('server').owned, false);
  assert.equal(store.get('server').token, 'managed-access');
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
