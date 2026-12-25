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

test('Greek summary appends retry and readiness context from watch', () => {
  const missing = [{ label: 'Version 1', greek: 'none' }];
  const ready = [{ label: 'Version 1', greek: 'full' }];
  assert.equal(greekSubs.summary(missing), 'Version 1: No Greek');
  assert.equal(greekSubs.summary(missing, { status: 'searching', attempt: 1, max_attempts: 4 }),
    'Version 1: No Greek · Searching (1/4)');
  assert.equal(greekSubs.summary(missing, { status: 'searching', retry_scheduled: true }),
    'Version 1: No Greek · Retry scheduled');
  assert.equal(greekSubs.summary(missing, { status: 'unavailable' }),
    'Version 1: No Greek · Unavailable');
  assert.equal(greekSubs.summary(ready, { status: 'ready', matched_release: 'Dune.2021.1080p.BluRay' }),
    'Version 1: Greek · Dune.2021.1080p.BluRay');
  assert.equal(greekSubs.summary(ready, { status: 'ready' }), 'Version 1: Greek');
  assert.equal(greekSubs.watchAttempt({ retry: 2 }), 2);
  assert.equal(greekSubs.watchMax({ max_retries: 5 }), 5);
  assert.equal(greekSubs.watchAttempt(null), null);
  assert.equal(greekSubs.watchMax(null), null);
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

test('nativeRetrySubtitles posts Guid ids, keeps Season 0, and stays native', async () => {
  session.server = { kind: 'jellyfin', uri: 'http://192.168.1.10:8096', token: 'jf-secret', id: 'srv', userId: 'ada' };
  watchlist.setManualUrl('127.0.0.1:8789');
  watchlist.setPassword('');
  watchlist.setShareJellyfin(false);
  const calls = [];
  const saved = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    calls.push({ url: String(url), opts: opts || {} });
    return new Response(JSON.stringify({ ok: true }));
  };
  try {
    await assert.rejects(
      () => watchlist.nativeRetrySubtitles({ type: 'movie', Guid: [{ id: 'tmdb://841' }] }),
      /Trust Orama Server/,
    );
    assert.equal(calls.length, 0);
    watchlist.setPassword('pw');
    await watchlist.nativeRetrySubtitles({ type: 'movie', Guid: [{ id: 'tmdb://841' }], title: 'Dune', year: 2021 });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].opts.method, 'POST');
    assert.match(calls[0].url, /\/api\/tv\/watchlist\/subtitles\/retry$/);
    assert.equal(calls[0].opts.headers['X-Emby-Token'], 'jf-secret');
    const movie = JSON.parse(calls[0].opts.body);
    assert.equal(movie.kind, 'movie');
    assert.equal(String(movie.tmdb), '841');
    assert.equal(movie.title, 'Dune');
    assert.equal(movie.year, 2021);
    await watchlist.nativeRetrySubtitles(
      { type: 'show', Guid: [{ id: 'tvdb://121361' }], title: 'Show' },
      { parentIndex: 0, index: 1 },
    );
    const episode = JSON.parse(calls[1].opts.body);
    assert.equal(episode.kind, 'episode');
    assert.equal(String(episode.tvdb), '121361');
    assert.equal(episode.season, 0);
    assert.equal(episode.episode, 1);
    globalThis.fetch = async (url, opts) => {
      calls.push({ url: String(url), opts: opts || {} });
      if (String(url).includes('/subtitles/retry')) {
        return new Response(JSON.stringify({ error: 'This Jellyfin profile cannot retry subtitles' }), { status: 403 });
      }
      return new Response(JSON.stringify({ ok: true }));
    };
    await assert.rejects(
      () => watchlist.nativeRetrySubtitles({ type: 'movie', tmdb: 841 }),
      e => e && e.status === 403,
    );
    assert.equal(calls.filter(c => c.url.includes('/subtitles/retry')).length, 3);
    assert.equal(calls.some(c => /\/api\/tv\/subtitles/.test(c.url) && !c.url.includes('/watchlist/')), false);
    globalThis.fetch = async (url, opts) => {
      calls.push({ url: String(url), opts: opts || {} });
      if (String(url).includes('/subtitles/retry')) {
        return new Response(JSON.stringify({ error: 'not found' }), { status: 404 });
      }
      return new Response(JSON.stringify({ ok: true }));
    };
    await assert.rejects(
      () => watchlist.nativeRetrySubtitles({ type: 'movie', tmdb: 841 }),
      e => e && e.status === 404,
    );
    assert.equal(calls.filter(c => c.url.includes('/subtitles/retry')).length, 4);
    assert.equal(calls.some(c => c.url.includes('/api/tv/subtitles') && !c.url.includes('/watchlist/subtitles')), false);
  } finally {
    globalThis.fetch = saved;
    watchlist.setManualUrl('');
    watchlist.setPassword('');
    watchlist.setShareJellyfin(false);
    session.server = null;
  }
});

test('a saved companion password stays on the origin it was saved for', () => {
  watchlist.setManualUrl('192.168.1.20:8789');
  watchlist.setPassword('old-secret');
  assert.equal(watchlist.password(), 'old-secret');
  watchlist.setMode('auto');
  session.server = { uri: 'http://10.0.0.8:32400' };
  assert.equal(watchlist.password(), '');
  watchlist.setManualUrl('192.168.1.20:8789');
  watchlist.setPassword('old-secret');
  assert.equal(watchlist.password(), 'old-secret');
  watchlist.setManualUrl('');
  watchlist.setPassword('');
});

test('an existing saved password is bound to the current companion address', async () => {
  const { set } = await import('../app/js/util/store.js');
  watchlist.setManualUrl('192.168.1.20:8789');
  set('wsPassword', 'legacy-secret');
  set('wsPasswordOrigin', undefined);
  assert.equal(watchlist.password(), 'legacy-secret');
  watchlist.setMode('auto');
  session.server = { uri: 'http://10.0.0.8:32400' };
  assert.equal(watchlist.password(), '');
  watchlist.setManualUrl('');
  watchlist.setPassword('');
});

test('a legacy companion password does not bind to a friend server', async () => {
  const { set } = await import('../app/js/util/store.js');
  watchlist.setManualUrl('');
  watchlist.setMode('auto');
  session.server = { uri: 'http://192.168.1.10:32400', owned: false };
  set('wsPassword', 'legacy-secret');
  set('wsPasswordOrigin', undefined);
  assert.equal(watchlist.password(), '');
  session.server = { uri: 'http://192.168.1.10:32400', owned: true };
  assert.equal(watchlist.password(), 'legacy-secret');
  watchlist.setPassword('');
});

test('a legacy companion password is cleared when Automatic becomes the first manual address', async () => {
  const { set } = await import('../app/js/util/store.js');
  watchlist.setManualUrl('');
  watchlist.setMode('auto');
  session.server = { uri: 'http://192.168.1.10:32400', owned: true };
  set('wsPassword', 'legacy-secret');
  set('wsPasswordOrigin', undefined);
  assert.equal(watchlist.password(), 'legacy-secret');
  set('wsPassword', 'legacy-secret');
  set('wsPasswordOrigin', undefined);
  watchlist.setManualUrl('192.168.1.10:8789');
  assert.equal(watchlist.password(), '');
  watchlist.setManualUrl('');
  watchlist.setPassword('');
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

test('native follows stay trusted, send the Jellyfin token, and do not fall back after 403', async () => {
  session.server = { kind: 'jellyfin', uri: 'http://192.168.1.10:8096', token: 'jf-secret', id: 'srv', userId: 'ada' };
  watchlist.setManualUrl('127.0.0.1:8789');
  watchlist.setPassword('');
  watchlist.setShareJellyfin(false);
  const calls = [];
  const saved = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    calls.push({ url: String(url), opts: opts || {} });
    return new Response(JSON.stringify({ ok: true, items: [] }));
  };
  try {
    await assert.rejects(() => watchlist.nativeFollows(), /Trust Orama Server/);
    await assert.rejects(() => watchlist.nativeFollowPerson({ name: 'Ana Ferreira', person_id: 55 }), /Trust Orama Server/);
    await assert.rejects(() => watchlist.nativeUnfollowPerson({ person_id: 55 }), /Trust Orama Server/);
    assert.equal(calls.length, 0);
    watchlist.setPassword('pw');
    const listed = await watchlist.nativeFollows();
    assert.deepEqual(listed, []);
    assert.match(calls[0].url, /\/api\/tv\/watchlist\/follows$/);
    assert.equal(calls[0].opts.headers['X-Emby-Token'], 'jf-secret');
    await watchlist.nativeFollowPerson({ name: 'Ana Ferreira', person_id: 55, title: 'Local Film', year: 2018 });
    assert.equal(calls[1].opts.method, 'POST');
    assert.match(calls[1].url, /\/api\/tv\/watchlist\/follows$/);
    assert.equal(calls[1].opts.headers['X-Emby-Token'], 'jf-secret');
    const follow = JSON.parse(calls[1].opts.body);
    assert.equal(follow.person_id, 55);
    assert.equal(follow.name, 'Ana Ferreira');
    assert.equal(follow.title, 'Local Film');
    await watchlist.nativeUnfollowPerson({ person_id: 55 });
    assert.equal(calls[2].opts.method, 'POST');
    assert.match(calls[2].url, /\/api\/tv\/watchlist\/follows\/remove$/);
    assert.equal(JSON.parse(calls[2].opts.body).person_id, 55);
    globalThis.fetch = async (url, opts) => {
      calls.push({ url: String(url), opts: opts || {} });
      if (String(url).includes('/watchlist/follows')) {
        return new Response(JSON.stringify({ error: 'This Jellyfin profile cannot follow people' }), { status: 403 });
      }
      return new Response(JSON.stringify({ items: [] }));
    };
    await assert.rejects(() => watchlist.nativeFollows(), e => e && e.status === 403);
    await assert.rejects(() => watchlist.nativeFollowPerson({ name: 'Ana Ferreira' }), e => e && e.status === 403);
    await assert.rejects(() => watchlist.nativeUnfollowPerson({ name: 'Ana Ferreira' }), e => e && e.status === 403);
    assert.equal(calls.filter(c => c.url.includes('/watchlist/follows')).length, 6);
    assert.equal(calls.some(c => /\/api\/tv\/person/.test(c.url) && !c.url.includes('/person/shared')), false);
    globalThis.fetch = async (url, opts) => {
      calls.push({ url: String(url), opts: opts || {} });
      if (String(url).includes('/watchlist/follows')) {
        return new Response(JSON.stringify({ error: 'not found' }), { status: 404 });
      }
      return new Response(JSON.stringify({ items: [] }));
    };
    await assert.rejects(() => watchlist.nativeFollows(), e => e && e.status === 404);
    assert.equal(calls.filter(c => c.url.includes('/watchlist/follows')).length, 7);
  } finally {
    globalThis.fetch = saved;
    watchlist.setManualUrl('');
    watchlist.setPassword('');
    watchlist.setShareJellyfin(false);
    session.server = null;
  }
});

test('sharedCredits formats the query and treats 404 as a missing companion route', async () => {
  session.server = { kind: 'jellyfin', uri: 'http://192.168.1.10:8096', token: 'jf-secret', id: 'srv', userId: 'ada' };
  watchlist.setManualUrl('127.0.0.1:8789');
  watchlist.setPassword('pw');
  const calls = [];
  const saved = globalThis.fetch;
  globalThis.fetch = async (url) => {
    calls.push(String(url));
    return new Response(JSON.stringify({
      ok: true,
      people: [{ name: 'Ana Ferreira', tmdb: 55 }, { name: 'Luis Ortega', tmdb: 66 }],
      shared: [{ kind: 'movie', title: 'Together', tmdb: 90, year: 2020 }],
    }));
  };
  try {
    const data = await watchlist.sharedCredits(
      { tmdb: 55, q: 'Ana Ferreira', title: 'Local Film', year: 2018 },
      { name: 'Luis Ortega', title: 'Other Film', year: 2019 },
    );
    assert.equal(data.shared[0].title, 'Together');
    assert.match(calls[0], /\/api\/tv\/person\/shared\?/);
    assert.match(calls[0], /tmdb_a=55/);
    assert.match(calls[0], /q_a=Ana%20Ferreira/);
    assert.match(calls[0], /title_a=Local%20Film/);
    assert.match(calls[0], /year_a=2018/);
    assert.match(calls[0], /q_b=Luis%20Ortega/);
    assert.match(calls[0], /title_b=Other%20Film/);
    assert.match(calls[0], /year_b=2019/);
    assert.equal(calls[0].includes('X-Emby-Token'), false);
    globalThis.fetch = async (url) => {
      calls.push(String(url));
      return new Response(JSON.stringify({ error: 'not found' }), { status: 404 });
    };
    assert.equal(await watchlist.sharedCredits({ q: 'Ana' }, { q: 'Luis' }), null);
  } finally {
    globalThis.fetch = saved;
    watchlist.setManualUrl('');
    watchlist.setPassword('');
    session.server = null;
  }
});

test('upcoming can ask for the expanded calendar and still loads the default episode list', async () => {
  session.server = { kind: 'jellyfin', uri: 'http://192.168.1.10:8096', token: 'jf-secret', id: 'srv', userId: 'ada' };
  watchlist.setManualUrl('127.0.0.1:8789');
  watchlist.setPassword('pw');
  const calls = [];
  const saved = globalThis.fetch;
  globalThis.fetch = async (url) => {
    calls.push(String(url));
    return new Response(JSON.stringify({ items: [{ kind: 'movie', title: 'Dune', tmdb: 841, release_type: 'digital' }] }));
  };
  try {
    const all = await watchlist.upcoming(14, { includeAll: true });
    assert.equal(all.items[0].title, 'Dune');
    assert.match(calls[0], /\/api\/tv\/upcoming\?days=14&include=all$/);
    await watchlist.upcoming(7);
    assert.match(calls[1], /\/api\/tv\/upcoming\?days=7$/);
    assert.equal(calls[1].includes('include=all'), false);
    globalThis.fetch = async () => new Response(JSON.stringify({ error: 'not found' }), { status: 404 });
    assert.equal(await watchlist.upcoming(14, { includeAll: true }), null);
  } finally {
    globalThis.fetch = saved;
    watchlist.setManualUrl('');
    watchlist.setPassword('');
    session.server = null;
  }
});

test('household companion calls stay trusted, encode queries, and do not fall back', async () => {
  session.server = { kind: 'jellyfin', uri: 'http://192.168.1.10:8096', token: 'jf-secret', id: 'srv', userId: 'ada' };
  watchlist.setManualUrl('127.0.0.1:8789');
  watchlist.setPassword('');
  watchlist.setShareJellyfin(false);
  const calls = [];
  const saved = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    calls.push({ url: String(url), opts: opts || {} });
    return new Response(JSON.stringify({
      ok: true, me: { profile: 'srv:ada', name: 'Ada', shared: false },
      profiles: [], items: [], matches: [],
    }));
  };
  try {
    await assert.rejects(() => watchlist.nativeHouseholdProfiles(), /Trust Orama Server/);
    await assert.rejects(() => watchlist.nativeHouseholdShare(true), /Trust Orama Server/);
    await assert.rejects(() => watchlist.nativeHouseholdList('movie'), /Trust Orama Server/);
    await assert.rejects(() => watchlist.nativeMovieNight({ kind: 'movie' }), /Trust Orama Server/);
    assert.equal(calls.length, 0);
    watchlist.setPassword('pw');
    const profiles = await watchlist.nativeHouseholdProfiles();
    assert.equal(profiles.me.name, 'Ada');
    assert.match(calls[0].url, /\/api\/tv\/household\/profiles$/);
    assert.equal(calls[0].opts.headers['X-Emby-Token'], 'jf-secret');
    await watchlist.nativeHouseholdShare(true);
    assert.equal(calls[1].opts.method, 'POST');
    assert.match(calls[1].url, /\/api\/tv\/household\/sharing$/);
    assert.deepEqual(JSON.parse(calls[1].opts.body), { shared: true });
    await watchlist.nativeHouseholdShare(0);
    assert.deepEqual(JSON.parse(calls[2].opts.body), { shared: false });
    await watchlist.nativeHouseholdList();
    assert.match(calls[3].url, /\/api\/tv\/household\/list$/);
    await watchlist.nativeHouseholdList('show');
    assert.match(calls[4].url, /\/api\/tv\/household\/list\?kind=show$/);
    await watchlist.nativeMovieNight();
    assert.match(calls[5].url, /\/api\/tv\/household\/movie-night$/);
    await watchlist.nativeMovieNight({
      profiles: ['srv:ada', 'srv:maria id'],
      kind: 'movie',
      playable: true,
    });
    assert.match(calls[6].url, /\/api\/tv\/household\/movie-night\?/);
    assert.match(calls[6].url, /profiles=srv%3Aada,srv%3Amaria%20id/);
    assert.match(calls[6].url, /kind=movie/);
    assert.match(calls[6].url, /playable=1/);
    globalThis.fetch = async (url, opts) => {
      calls.push({ url: String(url), opts: opts || {} });
      if (String(url).includes('/household/')) {
        return new Response(JSON.stringify({ error: 'This Jellyfin profile cannot use household lists' }), { status: 403 });
      }
      return new Response(JSON.stringify({ items: [] }));
    };
    await assert.rejects(() => watchlist.nativeHouseholdProfiles(), e => e && e.status === 403);
    await assert.rejects(() => watchlist.nativeHouseholdShare(true), e => e && e.status === 403);
    await assert.rejects(() => watchlist.nativeHouseholdList('all'), e => e && e.status === 403);
    await assert.rejects(() => watchlist.nativeMovieNight({ playable: 1 }), e => e && e.status === 403);
    assert.equal(calls.filter(c => c.url.includes('/household/')).length, 11);
    assert.equal(calls.some(c => /\/api\/tv\/watchlist$/.test(c.url) && c.opts && c.opts.method === 'POST'), false);
    globalThis.fetch = async (url, opts) => {
      calls.push({ url: String(url), opts: opts || {} });
      if (String(url).includes('/household/')) {
        return new Response(JSON.stringify({ error: 'not found' }), { status: 404 });
      }
      return new Response(JSON.stringify({ items: [] }));
    };
    await assert.rejects(() => watchlist.nativeHouseholdProfiles(), e => e && e.status === 404);
    await assert.rejects(() => watchlist.nativeMovieNight({ kind: 'all', playable: 0 }), e => e && e.status === 404);
    assert.equal(calls.filter(c => c.url.includes('/household/')).length, 13);
    globalThis.fetch = async (url, opts) => {
      calls.push({ url: String(url), opts: opts || {} });
      if (String(url).includes('/household/')) {
        return new Response(JSON.stringify({ error: 'Jellyfin session required' }), { status: 401 });
      }
      return new Response(JSON.stringify({ items: [] }));
    };
    await assert.rejects(() => watchlist.nativeHouseholdList(), e => e && e.status === 401);
    const { set } = await import('../app/js/util/store.js');
    set('kids', { on: true, level: 'pg', libraries: [] });
    const beforeKids = calls.length;
    await assert.rejects(() => watchlist.nativeHouseholdProfiles(), /Kids mode/);
    await assert.rejects(() => watchlist.nativeHouseholdShare(true), /Kids mode/);
    await assert.rejects(() => watchlist.nativeMovieNight(), /Kids mode/);
    assert.equal(calls.length, beforeKids);
    set('kids', undefined);
  } finally {
    globalThis.fetch = saved;
    watchlist.setManualUrl('');
    watchlist.setPassword('');
    watchlist.setShareJellyfin(false);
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

test('Jellyfin searchAgain and autoFetch send the token on the trusted path', async () => {
  session.server = { kind: 'jellyfin', uri: 'http://192.168.1.10:8096', token: 'jf-secret', id: 'srv', userId: 'ada' };
  session.user = { uuid: 'ada', title: 'Ada' };
  watchlist.setManualUrl('127.0.0.1:8789');
  watchlist.setPassword('pw');
  const calls = [];
  const saved = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    calls.push({ url: String(url), opts });
    return new Response(JSON.stringify({ status: 'searching' }));
  };
  try {
    await watchlist.searchAgain({ type: 'movie', tmdb: 841 });
    await watchlist.autoFetch({ tmdb: 841 }, 'trig-1');
    await watchlist.autoFetchStatus({ tmdb: 841 }, 'trig-1');
    assert.equal(calls.length, 3);
    calls.forEach(c => {
      assert.equal(c.opts.headers['X-Emby-Token'], 'jf-secret');
    });
    watchlist.setPassword('');
    watchlist.setShareJellyfin(false);
    await assert.rejects(() => watchlist.searchAgain({ type: 'movie', tmdb: 841 }), /Trust Orama Server/);
  } finally {
    globalThis.fetch = saved;
    watchlist.setManualUrl('');
    watchlist.setPassword('');
    watchlist.setShareJellyfin(false);
    session.server = null;
  }
});
});
