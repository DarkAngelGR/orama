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
const { session, signOut } = await import('../app/js/session.js');
const { jfRequest, toPlex } = await import('../app/js/plex/jellyfin.js');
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
    calls.push({ url: String(url), opts });
    if (String(url).includes('/lookup?')) {
      return new Response(JSON.stringify({ items: [{ kind: 'movie', title: 'Dune', tmdb: 841, status: 'none' }] }));
    }
    if (String(url).includes('/watchlist/status')) return new Response(JSON.stringify({ error: 'not found' }), { status: 404 });
    if (String(url).includes('/watchlist/request')) return new Response(JSON.stringify({ error: 'not found' }), { status: 404 });
    if (String(url).endsWith('/api/tv/request')) return new Response(JSON.stringify({ status: 'added' }));
    return new Response('{}');
  };
  try {
    const result = await acquire({ type: 'movie', title: 'Dune', tmdb: 841, ratingKey: 'movie:841' });
    assert.equal(result.status, 'added');
    assert.equal(calls.some(c => c.url.endsWith('/api/tv/request')), true);
    assert.equal(calls.some(c => c.opts && c.opts.headers && c.opts.headers['X-Emby-Token']), false);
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

test('multi-version mediaOf does not copy primary streams onto a source without MediaStreams', () => {
  const item = toPlex({
    Id: 'movie1', Name: 'Movie', Type: 'Movie',
    MediaStreams: [
      { Type: 'Subtitle', Index: 2, Codec: 'subrip', Language: 'ell', DisplayTitle: 'Greek', IsTextSubtitleStream: true },
    ],
    MediaSources: [
      { Id: 'primary', Container: 'mkv', MediaStreams: [
        { Type: 'Subtitle', Index: 2, Codec: 'subrip', Language: 'ell', DisplayTitle: 'Greek', IsTextSubtitleStream: true },
      ] },
      { Id: 'secondary', Container: 'mp4' },
    ],
  });
  assert.equal(item.Media.length, 2);
  assert.equal(item.Media[0].Part[0].Stream.some(s => s.language === 'ell' || s.languageCode === 'ell'), true);
  assert.equal((item.Media[1].Part[0].Stream || []).length, 0);
  const versions = greekSubs.versionsFromItem(item);
  assert.deepEqual(versions.map(v => v.greek), ['full', 'unknown']);
});

test('single-version mediaOf still falls back to item MediaStreams', () => {
  const item = toPlex({
    Id: 'movie1', Name: 'Movie', Type: 'Movie',
    MediaStreams: [
      { Type: 'Subtitle', Index: 2, Codec: 'subrip', Language: 'ell', DisplayTitle: 'Greek', IsTextSubtitleStream: true },
    ],
    MediaSources: [{ Id: 'only', Container: 'mkv' }],
  });
  assert.equal(item.Media[0].Part[0].Stream.some(s => s.language === 'ell' || s.languageCode === 'ell'), true);
});

test('nativeSubtitles reads Guid ids and keeps Season 0', async () => {
  session.server = { kind: 'jellyfin', uri: 'http://192.168.1.10:8096', token: 'jf-secret', id: 'srv', userId: 'ada' };
  watchlist.setManualUrl('127.0.0.1:8789');
  watchlist.setPassword('pw');
  const calls = [];
  const saved = globalThis.fetch;
  globalThis.fetch = async (url) => {
    calls.push(String(url));
    return new Response(JSON.stringify({ versions: [] }));
  };
  try {
    await watchlist.nativeSubtitles({ type: 'movie', Guid: [{ id: 'tmdb://841' }] });
    assert.match(calls[0], /kind=movie/);
    assert.match(calls[0], /tmdb=841/);
    await watchlist.nativeSubtitles(
      { type: 'show', Guid: [{ id: 'tvdb://121361' }] },
      { parentIndex: 0, index: 1 },
    );
    assert.match(calls[1], /kind=episode/);
    assert.match(calls[1], /tvdb=121361/);
    assert.match(calls[1], /season=0/);
    assert.match(calls[1], /episode=1/);
  } finally {
    globalThis.fetch = saved;
    watchlist.setManualUrl('');
    watchlist.setPassword('');
    session.server = null;
  }
});

test('changing the companion address clears saved trust and password', () => {
  watchlist.setManualUrl('192.168.1.20:8789');
  watchlist.setPassword('old-secret');
  watchlist.setShareJellyfin(true);
  watchlist.setManualUrl('192.168.1.20:8789');
  assert.equal(watchlist.password(), 'old-secret');
  assert.equal(watchlist.shareJellyfin(), true);
  watchlist.setManualUrl('10.0.0.8:8789');
  assert.equal(watchlist.manualUrl(), 'http://10.0.0.8:8789');
  assert.equal(watchlist.password(), '');
  assert.equal(watchlist.shareJellyfin(), false);
  watchlist.setManualUrl('');
});

test('signOut clears the Jellyfin companion share flag', () => {
  watchlist.setShareJellyfin(true);
  assert.equal(watchlist.shareJellyfin(), true);
  signOut();
  assert.equal(watchlist.shareJellyfin(), false);
});

test('nativeStatus 404 old-companion fallback does not send X-Emby-Token', async () => {
  session.server = { kind: 'jellyfin', uri: 'http://192.168.1.10:8096', token: 'jf-secret', id: 'srv', userId: 'ada',
    findPlayable: async () => ({ status: 'missing' }) };
  session.user = { uuid: 'ada', title: 'Ada' };
  watchlist.setManualUrl('127.0.0.1:8789');
  watchlist.setPassword('pw');
  const calls = [];
  const saved = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    calls.push({ url: String(url), headers: (opts && opts.headers) || {} });
    if (String(url).includes('/lookup?')) {
      return new Response(JSON.stringify({ items: [{ kind: 'movie', title: 'Dune', tmdb: 841, status: 'none' }] }));
    }
    if (String(url).includes('/watchlist/status')) return new Response(JSON.stringify({ error: 'not found' }), { status: 404 });
    if (String(url).endsWith('/api/tv/request')) return new Response(JSON.stringify({ status: 'added' }));
    return new Response('{}');
  };
  try {
    await assert.rejects(() => watchlist.nativeStatus(), e => e && e.status === 404);
    const result = await acquire({ type: 'movie', title: 'Dune', tmdb: 841, ratingKey: 'movie:841' });
    assert.equal(result.status, 'added');
    assert.equal(calls.some(c => c.url.includes('/watchlist/status')), true);
    assert.equal(calls.some(c => c.url.endsWith('/api/tv/request')), true);
    assert.equal(calls.some(c => c.headers['X-Emby-Token']), false);
  } finally {
    globalThis.fetch = saved;
    watchlist.setManualUrl('');
    watchlist.setPassword('');
    session.server = null;
  }
});

test('searchAgain is blocked when the Jellyfin profile is forbidden', async () => {
  session.server = { kind: 'jellyfin', uri: 'http://192.168.1.10:8096', token: 'jf-secret', id: 'srv', userId: 'ada',
    findPlayable: async () => ({ status: 'missing' }) };
  session.user = { uuid: 'ada', title: 'Ada' };
  watchlist.setManualUrl('127.0.0.1:8789');
  watchlist.setPassword('pw');
  const calls = [];
  const saved = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    calls.push({ url: String(url), opts });
    if (String(url).includes('/lookup?')) {
      return new Response(JSON.stringify({ items: [{ kind: 'movie', title: 'Dune', tmdb: 841, status: 'requested' }] }));
    }
    if (String(url).includes('/watchlist/status')) return new Response(JSON.stringify({ ok: true }));
    if (String(url).includes('/watchlist/session')) {
      return new Response(JSON.stringify({ error: 'This Jellyfin profile cannot request titles' }), { status: 403 });
    }
    if (String(url).includes('/search-again')) return new Response(JSON.stringify({ status: 'searching' }));
    return new Response('{}');
  };
  try {
    await assert.rejects(
      () => acquire({ type: 'movie', title: 'Dune', tmdb: 841, ratingKey: 'movie:841' }, { search: true }),
      /cannot request|authorization/i,
    );
    assert.equal(calls.some(c => c.url.includes('/watchlist/session')), true);
    assert.equal(calls.some(c => c.url.includes('/search-again')), false);
    assert.equal(calls.some(c => c.opts && c.opts.headers && c.opts.headers['X-Emby-Token'] === 'jf-secret'), true);
  } finally {
    globalThis.fetch = saved;
    watchlist.setManualUrl('');
    watchlist.setPassword('');
    session.server = null;
  }
});
});
