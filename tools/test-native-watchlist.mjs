import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

globalThis.window = {};
globalThis.localStorage = new Map();
localStorage.getItem = key => localStorage.get(key) ?? null;
localStorage.setItem = (key, value) => localStorage.set(key, value);
localStorage.removeItem = key => localStorage.delete(key);

const { greek } = await import('../app/js/util/lang.js');
const greekSubs = await import('../app/js/plex/greek.js');
const watchlist = await import('../app/js/plex/watchlist.js');
const { session } = await import('../app/js/session.js');
const { jfRequest } = await import('../app/js/plex/jellyfin.js');
const { acquire, currentRequests } = await import('../app/js/plex/requests.js');

describe('native Jellyfin watchlist', { concurrency: 1 }, () => {
test('Jellyfin 12.4 Greek labels match ell and the sidecar display name', () => {
  assert.equal(greek('ell'), true);
  assert.equal(greek('Greek, Modern (1453-)'), true);
  assert.equal(greek('eng'), false);
  assert.equal(greek(''), false);
});

test('Greek availability is per version and stays unknown without stream metadata', () => {
  const item = {
    Media: [
      { container: 'mkv', Part: [{ Stream: [
        { streamType: 3, language: 'ell', forced: false },
      ] }] },
      { container: 'mkv', Part: [{ Stream: [
        { streamType: 3, language: 'Greek, Modern (1453-)', forced: true },
      ] }] },
      { container: 'mp4', Part: [{}] },
    ],
  };
  const versions = greekSubs.versionsFromItem(item);
  assert.deepEqual(versions.map(v => v.greek), ['full', 'forced', 'unknown']);
  assert.equal(greekSubs.summary(versions).includes('/'), false);
  assert.deepEqual(greekSubs.versionsFromItem({}).map(v => v.greek), ['unknown']);
});

test('Jellyfin never auto-discovers the companion and needs explicit trust', () => {
  session.server = { kind: 'jellyfin', uri: 'http://192.168.1.10:8096', token: 'jf-secret', id: 'srv', userId: 'ada' };
  watchlist.setMode('auto');
  watchlist.setManualUrl('');
  watchlist.setPassword('');
  watchlist.setShareJellyfin(false);
  assert.equal(watchlist.baseUrl(), '');
  assert.equal(watchlist.jellyfinTrusted(), false);
  watchlist.setManualUrl('192.168.1.20:8789');
  assert.equal(watchlist.baseUrl(), 'http://192.168.1.20:8789');
  assert.equal(watchlist.jellyfinTrusted(), false);
  watchlist.setPassword('pw');
  assert.equal(watchlist.jellyfinTrusted(), true);
  watchlist.setPassword('');
  watchlist.setShareJellyfin(true);
  assert.equal(watchlist.jellyfinTrusted(), true);
  watchlist.setShareJellyfin(false);
  watchlist.setManualUrl('');
  session.server = { uri: 'http://192.168.1.10:32400' };
  watchlist.setMode('auto');
  assert.equal(watchlist.baseUrl(), 'http://192.168.1.10:8789');
});

test('Jellyfin requests send Authorization MediaBrowser and refuse redirects', async () => {
  const calls = [];
  const saved = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    calls.push({ url, opts });
    return new Response('{}');
  };
  try {
    await jfRequest('http://jellyfin.test', '/Users/Me', { token: 'jf-secret' });
    assert.match(calls[0].opts.headers.Authorization, /^MediaBrowser /);
    assert.match(calls[0].opts.headers['X-Emby-Authorization'], /^MediaBrowser /);
    assert.equal(calls[0].opts.redirect, 'error');
    assert.equal(JSON.stringify(calls[0]).includes('jf-secret') && calls[0].url.includes('jf-secret'), false);
  } finally {
    globalThis.fetch = saved;
  }
});

test('native Jellyfin calls stay offline without trust and do not fall back after 403', async () => {
  session.server = { kind: 'jellyfin', uri: 'http://192.168.1.10:8096', token: 'jf-secret', id: 'srv', userId: 'ada',
    findPlayable: async () => ({ status: 'missing' }) };
  session.user = { uuid: 'ada', title: 'Ada' };
  watchlist.setManualUrl('127.0.0.1:8789');
  watchlist.setPassword('pw');
  const calls = [];
  const saved = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    calls.push({ url: String(url), opts });
    if (String(url).includes('/watchlist/request')) {
      return new Response(JSON.stringify({ error: 'This Jellyfin profile cannot request titles' }), { status: 403 });
    }
    if (String(url).includes('/lookup?')) {
      return new Response(JSON.stringify({ items: [{ kind: 'movie', title: 'Dune', tmdb: 841, status: 'none' }] }));
    }
    return new Response(JSON.stringify({ items: [] }));
  };
  try {
    await assert.rejects(() => acquire({ type: 'movie', title: 'Dune', tmdb: 841, ratingKey: 'movie:841' }), /cannot request|authorization/i);
    assert.equal(calls.some(c => c.url.endsWith('/api/tv/request')), false);
    assert.equal(calls.some(c => c.opts.headers && c.opts.headers['X-Emby-Token'] === 'jf-secret'), true);
    assert.equal(currentRequests().length, 0);
  } finally {
    globalThis.fetch = saved;
    watchlist.setManualUrl('');
    watchlist.setPassword('');
    session.server = null;
  }
});

test('an old companion 404 still uses the previous request route', async () => {
  session.server = { kind: 'jellyfin', uri: 'http://192.168.1.10:8096', token: 'jf-secret', id: 'srv', userId: 'ada',
    findPlayable: async () => ({ status: 'missing' }) };
  session.user = { uuid: 'ada', title: 'Ada' };
  watchlist.setManualUrl('127.0.0.1:8789');
  watchlist.setPassword('pw');
  const calls = [];
  const saved = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    calls.push(String(url));
    if (String(url).includes('/lookup?')) {
      return new Response(JSON.stringify({ items: [{ kind: 'movie', title: 'Dune', tmdb: 841, status: 'none' }] }));
    }
    if (String(url).includes('/watchlist/request')) return new Response(JSON.stringify({ error: 'not found' }), { status: 404 });
    if (String(url).endsWith('/api/tv/request')) return new Response(JSON.stringify({ status: 'added' }));
    return new Response('{}');
  };
  try {
    const result = await acquire({ type: 'movie', title: 'Dune', tmdb: 841, ratingKey: 'movie:841' });
    assert.equal(result.status, 'added');
    assert.equal(calls.some(u => u.endsWith('/api/tv/request')), true);
    assert.equal(currentRequests()[0].item.tmdb, 841);
  } finally {
    globalThis.fetch = saved;
    watchlist.setManualUrl('');
    watchlist.setPassword('');
    session.server = null;
  }
});

test('offline native list errors stay local and redirects are refused', async () => {
  session.server = { kind: 'jellyfin', uri: 'http://192.168.1.10:8096', token: 'jf-secret', id: 'srv', userId: 'ada' };
  watchlist.setManualUrl('127.0.0.1:8789');
  watchlist.setPassword('pw');
  const saved = globalThis.fetch;
  globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
  try {
    await assert.rejects(() => watchlist.nativeList(), /Can't reach Orama Server/);
  } finally {
    globalThis.fetch = saved;
    watchlist.setManualUrl('');
    watchlist.setPassword('');
    session.server = null;
  }
});
});
