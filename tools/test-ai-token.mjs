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
});

function json(data) {
  return {
    ok: true,
    status: 200,
    json: async () => data,
  };
}

async function capture(url) {
  const calls = [];
  session.server = { kind: 'plex', uri: 'http://192.168.1.10:32400', id: 'plex' };
  session.user = { uuid: 'viewer-1', title: 'Ada' };
  session.token = 'profile-secret';
  watchlist.setManualUrl(url);
  globalThis.fetch = async (href, opts) => {
    calls.push({ href, headers: opts.headers || {} });
    if (String(href).includes('/api/tv/ai/search')) return json({ available: true, items: [] });
    if (String(href).includes('/api/tv/discover')) return json({ sections: [] });
    if (String(href).includes('/api/tv/ai/stats')) return json({ by_source: {}, feedback: {} });
    if (String(href).includes('/api/tv?') || String(href).endsWith('/api/tv')) {
      return json({ product: 'watchlist-sync' });
    }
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
