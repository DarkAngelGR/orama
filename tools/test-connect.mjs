import assert from 'node:assert/strict';
import { test } from 'node:test';

globalThis.window = {};
globalThis.localStorage = new Map();
localStorage.getItem = key => localStorage.get(key) ?? null;
localStorage.setItem = (key, value) => localStorage.set(key, value);
localStorage.removeItem = key => localStorage.delete(key);

const { candidateUris, identityMatches, identityStatus, connect, confirmSavedServer } = await import('../app/js/plex/auth.js');

const conns = [
  { local: true, relay: false, address: '192.168.1.10', port: 32400, uri: 'https://192-168-1-10.abc.plex.direct:32400' },
  { local: false, relay: false, address: '203.0.113.5', port: 32400, uri: 'https://203-0-113-5.abc.plex.direct:32400' },
  { local: false, relay: true, address: '1.2.3.4', port: 8443, uri: 'https://relay.abc.plex.direct:8443' },
];

test('own server: LAN first, then remote, then relay', () => {
  assert.deepEqual(candidateUris({ owned: true, connections: conns }), [
    ['http://192.168.1.10:32400'],
    ['https://192-168-1-10.abc.plex.direct:32400'],
    ['https://203-0-113-5.abc.plex.direct:32400'],
    ['https://relay.abc.plex.direct:8443'],
  ]);
});

test('shared server on the same network still goes LAN first', () => {
  assert.equal(candidateUris({ owned: false, publicAddressMatches: true, connections: conns })[0][0], 'http://192.168.1.10:32400');
});

test("a friend's server tries its public address before its private ones", () => {
  assert.deepEqual(candidateUris({ owned: false, publicAddressMatches: false, connections: conns }), [
    ['https://203-0-113-5.abc.plex.direct:32400'],
    ['https://192-168-1-10.abc.plex.direct:32400'],
    ['https://relay.abc.plex.direct:8443'],
  ]);
});

test("a friend's server is never tried over plain HTTP on a private address", () => {
  const uris = candidateUris({ owned: false, publicAddressMatches: false, connections: conns }).flat();
  assert.equal(uris.some(u => u.startsWith('http://')), false);
});

test('XML-style "1"/"0" flags read the same as booleans', () => {
  const xml = conns.map(c => Object.assign({}, c, { local: c.local ? '1' : '0', relay: c.relay ? '1' : '0' }));
  assert.equal(candidateUris({ owned: '0', publicAddressMatches: '0', connections: xml })[0][0], 'https://203-0-113-5.abc.plex.direct:32400');
});

test('httpsRequired skips plain HTTP', () => {
  assert.equal(candidateUris({ owned: true, httpsRequired: true, connections: conns })[0][0], 'https://192-168-1-10.abc.plex.direct:32400');
});

test('only the expected server counts as reached', () => {
  const res = { clientIdentifier: 'abc' };
  assert.equal(identityMatches({ MediaContainer: { machineIdentifier: 'abc' } }, res), true);
  assert.equal(identityMatches({ machineIdentifier: 'abc' }, res), true);
  assert.equal(identityMatches({ MediaContainer: { machineIdentifier: 'zzz' } }, res), false);
  assert.equal(identityMatches({}, res), false);
  assert.equal(identityMatches({ MediaContainer: {} }, res), false);
  assert.equal(identityMatches({ MediaContainer: { machineIdentifier: 'zzz' } }, {}), false);
  assert.equal(identityStatus({}, res), 'missing');
  assert.equal(identityStatus({ MediaContainer: { machineIdentifier: 'zzz' } }, res), 'mismatch');
  assert.equal(identityStatus({ machineIdentifier: 'abc' }, res), 'match');
});

test('connect reports a missing identity separately from a mismatch', async () => {
  const saved = globalThis.fetch;
  const resource = {
    name: 'Home', clientIdentifier: 'abc', accessToken: 'secret-token', owned: true,
    connections: [{ local: true, relay: false, address: '192.168.1.10', port: 32400, uri: 'https://192-168-1-10.abc.plex.direct:32400' }],
  };
  try {
    globalThis.fetch = async () => new Response(JSON.stringify({ MediaContainer: {} }), {
      status: 200, headers: { 'Content-Type': 'application/json' },
    });
    await assert.rejects(() => connect(resource), /identity was missing/);
    globalThis.fetch = async () => new Response(JSON.stringify({ MediaContainer: { machineIdentifier: 'zzz' } }), {
      status: 200, headers: { 'Content-Type': 'application/json' },
    });
    await assert.rejects(() => connect(resource), /different server answered/);
  } finally {
    globalThis.fetch = saved;
  }
});

test('a saved Plex server is confirmed without sending the token', async () => {
  const calls = [];
  const saved = globalThis.fetch;
  globalThis.fetch = async (url, opts = {}) => {
    calls.push({ url: String(url), headers: opts.headers || {} });
    return new Response(JSON.stringify({ machineIdentifier: 'abc' }), {
      status: 200, headers: { 'Content-Type': 'application/json' },
    });
  };
  try {
    await confirmSavedServer({ uri: 'http://192.168.1.10:32400', id: 'abc', token: 'secret-token' });
    assert.equal(calls.length, 1);
    assert.match(calls[0].url, /\/identity$/);
    assert.equal(calls[0].headers['X-Plex-Token'], undefined);
    assert.equal(JSON.stringify(calls[0]).includes('secret-token'), false);
    globalThis.fetch = async () => new Response(JSON.stringify({ machineIdentifier: 'zzz' }), {
      status: 200, headers: { 'Content-Type': 'application/json' },
    });
    await assert.rejects(
      () => confirmSavedServer({ uri: 'http://192.168.1.10:32400', id: 'abc', token: 'secret-token' }),
      e => e.identity === 'mismatch',
    );
  } finally {
    globalThis.fetch = saved;
  }
});

test('an unverified Plex server never sends the token on requests or URLs', async () => {
  const { Server } = await import('../app/js/plex/server.js');
  const calls = [];
  const saved = globalThis.fetch;
  globalThis.fetch = async (url, opts = {}) => {
    calls.push({ url: String(url), headers: opts.headers || {} });
    return new Response(JSON.stringify({ MediaContainer: {} }), {
      status: 200, headers: { 'Content-Type': 'application/json' },
    });
  };
  try {
    const server = new Server({
      uri: 'http://192.168.1.10:32400', token: 'secret-token', id: 'abc', name: 'Home',
    });
    server.verified = false;
    await assert.rejects(() => server.get('/hubs'), /not verified/);
    await assert.rejects(() => Promise.resolve().then(() => server.scrobble('1')), /not verified/);
    await assert.rejects(() => Promise.resolve().then(() => server.unscrobble('1')), /not verified/);
    await assert.rejects(() => Promise.resolve().then(() => server.removeFromContinueWatching('1')), /not verified/);
    await assert.rejects(() => Promise.resolve().then(() => server.deleteItem('1')), /not verified/);
    await server.timeline({ ratingKey: '1' });
    assert.equal(await server.previewThumbs({ id: '9', indexes: 'sd' }), null);
    assert.equal(server.image('/library/metadata/1/thumb', 100, 150), '');
    assert.equal(server.url('/library/parts/1/file.mkv'), '');
    assert.equal(server.transcodeUrl({ ratingKey: '1' }, { session: 's' }), '');
    assert.deepEqual(server.embeddedTextUrls({ ratingKey: '1' }, { id: '2' }), ['', '']);
    assert.equal(server.notificationsUrl(), '');
    assert.equal(calls.length, 0);

    server.verified = true;
    await server.get('/hubs');
    await server.scrobble('1');
    assert.equal(calls.some(c => c.headers['X-Plex-Token'] === 'secret-token'), true);
    assert.match(server.image('/library/metadata/1/thumb', 100, 150), /X-Plex-Token=secret-token/);
    assert.match(server.notificationsUrl(), /X-Plex-Token=secret-token/);
  } finally {
    globalThis.fetch = saved;
  }
});

test('identity is probed without the Plex token', async () => {
  const calls = [];
  const saved = globalThis.fetch;
  globalThis.fetch = async (url, opts = {}) => {
    calls.push({ url: String(url), headers: opts.headers || {}, redirect: opts.redirect });
    return new Response(JSON.stringify({ MediaContainer: { machineIdentifier: 'abc' } }), {
      status: 200, headers: { 'Content-Type': 'application/json' },
    });
  };
  try {
    const uri = await connect({
      name: 'Home', clientIdentifier: 'abc', accessToken: 'secret-token', owned: true,
      connections: [{ local: true, relay: false, address: '192.168.1.10', port: 32400, uri: 'https://192-168-1-10.abc.plex.direct:32400' }],
    });
    assert.equal(uri, 'http://192.168.1.10:32400');
    assert.ok(calls.length >= 1);
    calls.forEach(c => {
      assert.equal(c.headers['X-Plex-Token'], undefined);
      assert.equal(JSON.stringify(c).includes('secret-token'), false);
      assert.equal(c.redirect, 'error');
    });
  } finally {
    globalThis.fetch = saved;
  }
});
