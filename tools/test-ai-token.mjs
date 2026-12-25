import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';

globalThis.window = {};
globalThis.localStorage = new Map();
localStorage.getItem = key => localStorage.get(key) ?? null;
localStorage.setItem = (key, value) => localStorage.set(key, value);
localStorage.removeItem = key => localStorage.delete(key);

const watchlist = await import('../app/js/plex/watchlist.js');
const { session } = await import('../app/js/session.js');

const originalFetch = globalThis.fetch;

afterEach(() => {
  localStorage.clear();
  session.server = null;
  session.user = null;
  session.token = null;
  globalThis.fetch = originalFetch;
  watchlist.setManualUrl('');
  watchlist.setMode('auto');
  watchlist.setPassword('');
  watchlist.setShareJellyfin(false);
  session.accountToken = null;
});

function json(data) {
  return {
    ok: true,
    status: 200,
    json: async () => data,
  };
}

async function capture(url, extra = {}) {
  const calls = [];
  session.server = extra.server || { kind: 'plex', uri: 'http://192.168.1.10:32400', id: 'plex' };
  session.user = extra.user || { uuid: 'viewer-1', title: 'Ada', restricted: false, managed: false };
  session.token = extra.token || 'profile-secret';
  session.accountToken = extra.accountToken || session.token;
  watchlist.setManualUrl(url);
  if (extra.password) watchlist.setPassword(extra.password);
  if (extra.shareJellyfin != null) watchlist.setShareJellyfin(extra.shareJellyfin);
  globalThis.fetch = async (href, opts) => {
    calls.push({ href, headers: opts.headers || {} });
    if (String(href).includes('/api/tv/ai/search')) return json({ available: true, items: [] });
    if (String(href).includes('/api/tv/discover')) return json({ sections: [] });
    if (String(href).includes('/api/tv/ai/stats')) return json({ by_source: {}, feedback: {} });
    if (String(href).includes('/api/tv?') || String(href).endsWith('/api/tv')) {
      return json({ product: 'watchlist-sync' });
    }
    if (String(href).includes('/api/tv/watchlist/session')) return json({ ok: true });
    return json({ ok: true });
  };
  await watchlist.discover();
  await watchlist.aiSearch('something quiet for tonight');
  await watchlist.feedback({ type: 'movie', tmdb: 42 }, 'more');
  await watchlist.aiStats();
  await watchlist.aiEvent('open', 'recommended');
  await watchlist.info();
  return calls;
}

function tokenOf(call) {
  return call.headers['X-Orama-Profile-Token'];
}

test('profile token is sent only over https and only to AI discovery paths', async () => {
  const httpsCalls = await capture('https://nas.test:8789');
  const ai = httpsCalls.filter(c => /\/api\/tv\/(discover|ai\/|feedback)/.test(c.href));
  const other = httpsCalls.filter(c => !/\/api\/tv\/(discover|ai\/|feedback)/.test(c.href));
  assert.ok(ai.length >= 5);
  ai.forEach(c => assert.equal(tokenOf(c), 'profile-secret'));
  other.forEach(c => assert.equal(tokenOf(c), undefined));

  const httpCalls = await capture('http://nas.test:8789');
  httpCalls.forEach(c => assert.equal(tokenOf(c), undefined));
  assert.equal(httpCalls.some(c => JSON.stringify(c).includes('profile-secret')), false);
});

test('profile token allowlist uses the final parsed URL, not the appended path', async () => {
  const { set } = await import('../app/js/util/store.js');
  const calls = [];
  session.server = { kind: 'plex', uri: 'http://192.168.1.10:32400', id: 'plex' };
  session.user = { uuid: 'viewer-1', title: 'Ada', restricted: false, managed: false };
  session.token = 'profile-secret';
  session.accountToken = 'profile-secret';
  set('wsMode', 'manual');
  set('wsUrl', 'https://nas.test:8789/api/tv?next=');
  globalThis.fetch = async (href, opts) => {
    calls.push({ href: String(href), headers: opts.headers || {}, redirect: opts.redirect });
    if (String(href).includes('/api/tv/discover') || String(href).includes('/discover')) {
      return json({ sections: [{ id: 'recommended', title: 'For you', items: [] }] });
    }
    return json({ ok: true, available: true, items: [] });
  };
  await watchlist.discover();
  await watchlist.aiSearch('something quiet for tonight');
  await watchlist.feedback({ type: 'movie', tmdb: 42 }, 'more');
  assert.ok(calls.length >= 3);
  calls.forEach(c => {
    assert.equal(tokenOf(c), undefined);
    assert.equal(c.redirect, 'error');
    const parsed = new URL(c.href);
    assert.equal(parsed.pathname, '/api/tv');
  });

  calls.length = 0;
  set('wsUrl', 'https://nas.test:8789/gateway');
  await watchlist.discover();
  assert.equal(calls.length, 1);
  assert.equal(tokenOf(calls[0]), undefined);
  assert.equal(new URL(calls[0].href).pathname, '/gateway/api/tv/discover');
  assert.equal(calls[0].redirect, 'error');
});

test('Jellyfin AI calls honour Share Jellyfin session and the companion password', async () => {
  watchlist.setPassword('');
  watchlist.setShareJellyfin(false);
  const untrusted = await capture('https://nas.test:8789', {
    server: { kind: 'jellyfin', uri: 'http://192.168.1.10:8096', token: 'jf-secret', id: 'jf' },
    user: { uuid: 'jf-viewer', title: 'Ada', restricted: false },
    token: 'jf-secret',
  });
  const ai = untrusted.filter(c => /\/api\/tv\/(discover|ai\/|feedback)/.test(new URL(c.href).pathname));
  assert.ok(ai.length >= 5);
  ai.forEach(c => assert.equal(tokenOf(c), undefined));
  assert.equal(untrusted.some(c => JSON.stringify(c).includes('jf-secret')), false);

  watchlist.setShareJellyfin(true);
  const shared = await capture('https://nas.test:8789', {
    server: { kind: 'jellyfin', uri: 'http://192.168.1.10:8096', token: 'jf-secret', id: 'jf' },
    user: { uuid: 'jf-viewer', title: 'Ada', restricted: false },
    token: 'jf-secret',
    shareJellyfin: true,
  });
  shared.filter(c => /\/api\/tv\/(discover|ai\/|feedback)/.test(new URL(c.href).pathname))
    .forEach(c => assert.equal(tokenOf(c), 'jf-secret'));
});

test('restricted Plex and Jellyfin profiles get no AI search, Discover, or feedback', async () => {
  const calls = [];
  session.server = { kind: 'plex', uri: 'http://192.168.1.10:32400', id: 'plex' };
  session.user = { uuid: 'kid', title: 'Kid', restricted: true, managed: false };
  session.token = 'kid-secret';
  session.accountToken = 'owner-secret';
  watchlist.setManualUrl('https://nas.test:8789');
  globalThis.fetch = async (href, opts) => {
    calls.push({ href: String(href), headers: (opts && opts.headers) || {} });
    return json({
      available: true,
      items: [{ kind: 'movie', title: 'Adult Film', tmdb: 9, status: 'none' }],
      sections: [{ id: 'recommended', title: 'For you', items: [{ kind: 'movie', title: 'Adult Film', tmdb: 9 }] }],
    });
  };
  assert.deepEqual(await watchlist.discover(), []);
  assert.deepEqual(await watchlist.aiSearch('something quiet for tonight'), []);
  await assert.rejects(() => watchlist.feedback({ type: 'movie', tmdb: 42 }, 'more'), /stay off|403/);
  await watchlist.aiEvent('served', 'recommended', 3);
  assert.equal(calls.length, 0);

  calls.length = 0;
  session.server = { kind: 'jellyfin', uri: 'http://192.168.1.10:8096', token: 'jf-kid', id: 'jf' };
  session.user = { uuid: 'jf-kid', title: 'Kid', restricted: true };
  session.token = 'jf-kid';
  watchlist.setPassword('pw');
  assert.deepEqual(await watchlist.discover(), []);
  assert.deepEqual(await watchlist.aiSearch('something quiet for tonight'), []);
  await assert.rejects(() => watchlist.feedback({ type: 'movie', tmdb: 42 }, 'hide'), /stay off|403/);
  assert.equal(calls.filter(c => /\/api\/tv\/(discover|ai\/|feedback)/.test(c.href)).length, 0);
});
