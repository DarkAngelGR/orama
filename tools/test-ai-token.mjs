import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';

globalThis.window = {};
globalThis.localStorage = new Map();
localStorage.getItem = key => localStorage.get(key) ?? null;
localStorage.setItem = (key, value) => localStorage.set(key, value);
localStorage.removeItem = key => localStorage.delete(key);

const watchlist = await import('../app/js/plex/watchlist.js');
const { session, jellyfinPolicyRestricted, useJellyfin } = await import('../app/js/session.js');
const { discoverySections } = await import('../app/js/plex/recommendations.js');

const originalFetch = globalThis.fetch;
const originalNow = Date.now;

afterEach(() => {
  localStorage.clear();
  session.server = null;
  session.user = null;
  session.token = null;
  globalThis.fetch = originalFetch;
  Date.now = originalNow;
  watchlist.setManualUrl('');
  watchlist.setMode('auto');
  watchlist.setPassword('');
  watchlist.setShareJellyfin(false);
  session.accountToken = null;
});

function defaultJellyfinPolicy(extra = {}) {
  return Object.assign({
    EnableAllFolders: true,
    EnableAllChannels: true,
    EnableMediaPlayback: true,
    MaxParentalRating: null,
    BlockedTags: [],
    AllowedTags: [],
    BlockUnratedItems: [],
    AccessSchedules: [],
    BlockedMediaFolders: [],
    BlockedChannels: [],
  }, extra);
}

function json(data) {
  const body = JSON.stringify(data);
  return {
    ok: true,
    status: 200,
    json: async () => data,
    text: async () => body,
  };
}

const tick = () => new Promise(resolve => setImmediate(resolve));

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
    if (String(href).includes('/Users/Me')) return json({ Policy: defaultJellyfinPolicy() });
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

  calls.length = 0;
  set('wsUrl', 'https://nas.test:8789/api/tv/discover/relay');
  await watchlist.discover();
  await watchlist.aiSearch('something quiet for tonight');
  await watchlist.feedback({ type: 'movie', tmdb: 42 }, 'more');
  assert.ok(calls.length >= 3);
  calls.forEach(c => {
    assert.equal(tokenOf(c), undefined);
    assert.equal(new URL(c.href).origin, 'https://nas.test:8789');
  });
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
  assert.equal(untrusted.filter(c => c.href.includes('nas.test')).some(c => JSON.stringify(c).includes('jf-secret')), false);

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

test('Jellyfin BlockedTags without a max rating stay restricted', async () => {
  assert.equal(jellyfinPolicyRestricted({ Policy: { BlockedTags: ['horror'] } }), true);
  assert.equal(jellyfinPolicyRestricted({ Policy: { AllowedTags: ['family'] } }), true);
  assert.equal(jellyfinPolicyRestricted({ Policy: { BlockUnratedItems: ['Movie'] } }), true);
  assert.equal(jellyfinPolicyRestricted({ Policy: { AccessSchedules: [{ DayOfWeek: 'Sunday' }] } }), true);
  assert.equal(jellyfinPolicyRestricted({ Policy: { MaxParentalRating: 7 } }), true);
  assert.equal(jellyfinPolicyRestricted({ Policy: defaultJellyfinPolicy({ BlockedTags: ['horror'] }) }), true);
  assert.equal(jellyfinPolicyRestricted({ Policy: defaultJellyfinPolicy({ EnableAllFolders: false }) }), true);
  assert.equal(jellyfinPolicyRestricted({ Policy: defaultJellyfinPolicy({ BlockedMediaFolders: ['lib-1'] }) }), true);
  assert.equal(jellyfinPolicyRestricted({ Policy: defaultJellyfinPolicy({ EnableAllChannels: false }) }), true);
  assert.equal(jellyfinPolicyRestricted({ Policy: defaultJellyfinPolicy({ BlockedChannels: ['ch-1'] }) }), true);
  assert.equal(jellyfinPolicyRestricted({ Policy: defaultJellyfinPolicy({ EnableMediaPlayback: false }) }), true);
  assert.equal(jellyfinPolicyRestricted({ Policy: {} }), true);
  assert.equal(jellyfinPolicyRestricted({ Policy: defaultJellyfinPolicy() }), false);
  const absentRating = defaultJellyfinPolicy();
  delete absentRating.MaxParentalRating;
  assert.equal(jellyfinPolicyRestricted({ Policy: absentRating }), false);
  assert.equal(jellyfinPolicyRestricted({}), true);

  const calls = [];
  session.server = { kind: 'jellyfin', uri: 'http://jellyfin.test', token: 'jf-kid', id: 'jf' };
  session.user = { uuid: 'jf-kid', title: 'Kid', restricted: false };
  session.token = 'jf-kid';
  watchlist.setManualUrl('https://nas.test:8789');
  watchlist.setPassword('pw');
  globalThis.fetch = async (href, opts) => {
    calls.push({ href: String(href), headers: (opts && opts.headers) || {} });
    if (String(href).includes('/Users/Me')) return json({ Policy: defaultJellyfinPolicy({ BlockedTags: ['horror'] }) });
    return json({
      available: true,
      items: [{ kind: 'movie', title: 'Adult Film', tmdb: 9, status: 'none' }],
      sections: [{ id: 'recommended', title: 'For you', items: [{ kind: 'movie', title: 'Adult Film', tmdb: 9 }] }],
    });
  };
  assert.deepEqual(await watchlist.discover(), []);
  assert.deepEqual(await watchlist.aiSearch('something quiet for tonight'), []);
  await assert.rejects(() => watchlist.feedback({ type: 'movie', tmdb: 42 }, 'hide'), /stay off|403/);
  assert.equal(calls.some(c => c.href.includes('/Users/Me')), true);
  assert.equal(calls.filter(c => /\/api\/tv\/(discover|ai\/|feedback)/.test(c.href)).length, 0);
  assert.equal(calls.some(c => c.headers['X-Emby-Token'] || c.href.includes('/api/tv/watchlist/session')), false);
});

test('Jellyfin AI restriction uses the signed-in server Policy, not the companion', async () => {
  const calls = [];
  session.server = { kind: 'jellyfin', uri: 'http://jellyfin.test', token: 'jf-secret', id: 'jf' };
  session.user = { uuid: 'jf-viewer', title: 'Ada', restricted: false };
  session.token = 'jf-secret';
  watchlist.setManualUrl('http://nas.test:8789');
  watchlist.setPassword('pw');
  globalThis.fetch = async (href, opts) => {
    calls.push({ href: String(href), headers: (opts && opts.headers) || {} });
    if (String(href).includes('/Users/Me')) return json({ Policy: defaultJellyfinPolicy() });
    if (String(href).includes('/api/tv/watchlist/session')) {
      return { ok: false, status: 503, json: async () => ({ error: 'JELLYFIN_URL missing' }) };
    }
    if (String(href).includes('/api/tv/discover')) return json({ sections: [] });
    if (String(href).includes('/api/tv/ai/search')) return json({ available: true, items: [] });
    return json({ ok: true });
  };
  await watchlist.discover();
  await watchlist.aiSearch('something quiet for tonight');
  await watchlist.aiStats();
  await watchlist.aiEvent('served', 'recommended', 2);
  const jellyfinCalls = calls.filter(c => c.href.includes('/Users/Me'));
  assert.equal(jellyfinCalls.length, 1);
  assert.equal(calls.some(c => c.href.includes('/api/tv/watchlist/session')), false);
  assert.equal(calls.some(c => c.headers['X-Emby-Token']), false);
  assert.equal(calls.some(c => JSON.stringify(c).includes('jf-secret') && c.href.includes('nas.test')), false);
  assert.ok(calls.some(c => c.href.includes('/api/tv/discover')));
});

test('concurrent AI actions share one plex.tv home users lookup', async () => {
  const calls = [];
  let release;
  session.server = { kind: 'plex', uri: 'http://192.168.1.10:32400', id: 'plex' };
  session.user = { uuid: 'viewer-1', title: 'Ada' };
  session.token = 'profile-secret';
  session.accountToken = 'account-secret';
  watchlist.setManualUrl('https://nas.test:8789');
  globalThis.fetch = async (href, opts) => {
    calls.push(String(href));
    if (String(href).includes('/home/users')) {
      await new Promise(resolve => { release = resolve; });
      return json({ users: [{ uuid: 'viewer-1', restricted: false, managed: false }] });
    }
    if (String(href).includes('/api/tv/ai/search')) return json({ available: true, items: [] });
    if (String(href).includes('/api/tv/discover')) return json({ sections: [] });
    if (String(href).includes('/api/tv/ai/stats')) return json({ by_source: {}, feedback: {} });
    return json({ ok: true });
  };
  const pending = Promise.all([
    watchlist.discover(),
    watchlist.aiSearch('something quiet for tonight'),
    watchlist.aiStats(),
    watchlist.aiEvent('open', 'recommended'),
  ]);
  for (let i = 0; i < 10 && typeof release !== 'function'; i++) await tick();
  assert.equal(typeof release, 'function');
  release();
  await pending;
  assert.equal(calls.filter(href => href.includes('/home/users')).length, 1);

  calls.length = 0;
  session.user = { uuid: 'viewer-2', title: 'Bea' };
  session.token = 'profile-2';
  session.accountToken = 'account-2';
  globalThis.fetch = async href => {
    calls.push(String(href));
    if (String(href).includes('/home/users')) throw new Error('plex.tv down');
    return json({ sections: [], available: true, items: [], ok: true });
  };
  assert.deepEqual(await watchlist.discover(), []);
  assert.deepEqual(await watchlist.aiSearch('something quiet for tonight'), []);
  assert.equal(calls.filter(href => href.includes('/home/users')).length, 1);
});

test('Discover pending work is dropped when the profile token changes', async () => {
  const discoverTokens = [];
  let release;
  session.server = { kind: 'plex', uri: 'http://192.168.1.10:32400', id: 'plex' };
  session.user = { uuid: 'viewer-a', title: 'Ada', restricted: false, managed: false };
  session.token = 'token-a1';
  session.accountToken = 'token-a1';
  watchlist.setManualUrl('https://nas.test:8789');
  globalThis.fetch = async (href, opts) => {
    if (String(href).includes('/api/tv/discover')) {
      discoverTokens.push((opts.headers || {})['X-Orama-Profile-Token']);
      if (discoverTokens.length === 1) await new Promise(resolve => { release = resolve; });
      return json({ sections: [{ id: 'recommended', title: 'For you', items: [] }] });
    }
    return json({ ok: true, sections: [] });
  };
  const first = discoverySections();
  for (let i = 0; i < 10 && typeof release !== 'function'; i++) await tick();
  session.user = { uuid: 'viewer-b', title: 'Bea', restricted: false, managed: false };
  session.token = 'token-b';
  const second = discoverySections();
  session.user = { uuid: 'viewer-a', title: 'Ada', restricted: false, managed: false };
  session.token = 'token-a2';
  const third = discoverySections();
  assert.equal(typeof release, 'function');
  release();
  const firstResult = await first;
  await second;
  await third;
  assert.deepEqual(firstResult, []);
  assert.ok(discoverTokens.length >= 2);
  assert.equal(discoverTokens[0], 'token-a1');
  assert.equal(discoverTokens[discoverTokens.length - 1], 'token-a2');
});

test('Jellyfin library limits hide unfiltered Discover', async () => {
  const calls = [];
  session.server = { kind: 'jellyfin', uri: 'http://jellyfin.test', token: 'jf-lib', id: 'jf' };
  session.user = { uuid: 'jf-lib', title: 'Lib', restricted: false };
  session.token = 'jf-lib';
  watchlist.setManualUrl('https://nas.test:8789');
  watchlist.setPassword('pw');
  globalThis.fetch = async (href, opts) => {
    calls.push({ href: String(href), headers: (opts && opts.headers) || {} });
    if (String(href).includes('/Users/Me')) {
      return json({ Policy: defaultJellyfinPolicy({ EnableAllFolders: false, EnabledFolders: ['movies'] }) });
    }
    return json({
      sections: [{ id: 'recommended', title: 'For you', items: [{ kind: 'movie', title: 'Adult Film', tmdb: 9 }] }],
    });
  };
  assert.deepEqual(await watchlist.discover(), []);
  assert.equal(calls.some(c => c.href.includes('/Users/Me')), true);
  assert.equal(calls.filter(c => c.href.includes('/api/tv/discover')).length, 0);
});

test('Jellyfin Policy answers expire so a later parental limit is picked up', async () => {
  let now = 1_000_000;
  Date.now = () => now;
  let parental = null;
  const calls = [];
  session.server = { kind: 'jellyfin', uri: 'http://jellyfin.test', token: 'jf-secret', id: 'jf' };
  session.user = { uuid: 'jf-viewer', title: 'Ada', restricted: false };
  session.token = 'jf-secret';
  watchlist.setManualUrl('https://nas.test:8789');
  watchlist.setPassword('pw');
  globalThis.fetch = async href => {
    calls.push(String(href));
    if (String(href).includes('/Users/Me')) {
      return json({ Policy: defaultJellyfinPolicy({ MaxParentalRating: parental }) });
    }
    if (String(href).includes('/api/tv/discover')) {
      return json({ sections: [{ id: 'recommended', title: 'For you', items: [
        { kind: 'movie', title: 'Open Pick', tmdb: 5, status: 'none' },
      ] }] });
    }
    return json({ ok: true });
  };
  assert.equal((await watchlist.discover())[0].items[0].title, 'Open Pick');
  assert.equal(calls.filter(href => href.includes('/Users/Me')).length, 1);
  assert.equal(calls.filter(href => href.includes('/api/tv/discover')).length, 1);
  parental = 7;
  now += 30000;
  assert.equal((await watchlist.discover())[0].items[0].title, 'Open Pick');
  assert.equal(calls.filter(href => href.includes('/Users/Me')).length, 1);
  now += 31000;
  assert.deepEqual(await watchlist.discover(), []);
  assert.equal(calls.filter(href => href.includes('/Users/Me')).length, 2);
  assert.equal(calls.filter(href => href.includes('/api/tv/discover')).length, 2);
});

test('switching A to restricted B to A does not reuse A Discover when the token is restored', async () => {
  const discoverTokens = [];
  let release;
  watchlist.setManualUrl('https://nas.test:8789');
  watchlist.setPassword('pw');
  globalThis.fetch = async (href, opts) => {
    if (String(href).includes('/Users/Me')) {
      const restricted = session.token === 'jf-b';
      return json({
        Id: restricted ? 'viewer-b' : 'viewer-a',
        Policy: restricted ? defaultJellyfinPolicy({ MaxParentalRating: 7 }) : defaultJellyfinPolicy(),
      });
    }
    if (String(href).includes('/api/tv/discover')) {
      discoverTokens.push((opts.headers || {})['X-Orama-Profile-Token']);
      if (discoverTokens.length === 1) await new Promise(resolve => { release = resolve; });
      return json({ sections: [{ id: 'recommended', title: 'For you', items: [
        { kind: 'movie', title: discoverTokens.length === 1 ? 'Old Pick' : 'New Pick', tmdb: discoverTokens.length },
      ] }] });
    }
    return json({ ok: true, sections: [] });
  };
  useJellyfin('http://jellyfin.test', { ServerName: 'JF', Id: 'jf' }, {
    AccessToken: 'jf-a', ServerId: 'jf',
    User: { Id: 'viewer-a', Name: 'Ada', Policy: defaultJellyfinPolicy() },
  });
  const first = discoverySections();
  for (let i = 0; i < 20 && typeof release !== 'function'; i++) await tick();
  assert.equal(typeof release, 'function');
  useJellyfin('http://jellyfin.test', { ServerName: 'JF', Id: 'jf' }, {
    AccessToken: 'jf-b', ServerId: 'jf',
    User: { Id: 'viewer-b', Name: 'Kid', Policy: defaultJellyfinPolicy({ MaxParentalRating: 7 }) },
  });
  release();
  assert.deepEqual(await first, []);
  useJellyfin('http://jellyfin.test', { ServerName: 'JF', Id: 'jf' }, {
    AccessToken: 'jf-a', ServerId: 'jf',
    User: { Id: 'viewer-a', Name: 'Ada', Policy: defaultJellyfinPolicy() },
  });
  const third = await discoverySections();
  assert.ok(discoverTokens.length >= 2);
  assert.equal(discoverTokens[0], 'jf-a');
  assert.equal(discoverTokens[discoverTokens.length - 1], 'jf-a');
  assert.equal(third[0].items[0].title, 'New Pick');
});

test('a successful home users reply that omits the saved profile stays closed briefly', async () => {
  const calls = [];
  session.server = { kind: 'plex', uri: 'http://192.168.1.10:32400', id: 'plex' };
  session.user = { uuid: 'viewer-missing', title: 'Ada' };
  session.token = 'profile-secret';
  session.accountToken = 'account-secret';
  watchlist.setManualUrl('https://nas.test:8789');
  globalThis.fetch = async href => {
    calls.push(String(href));
    if (String(href).includes('/home/users')) return json({ users: [{ uuid: 'someone-else', restricted: false }] });
    return json({ sections: [], available: true, items: [], ok: true });
  };
  assert.deepEqual(await watchlist.discover(), []);
  assert.deepEqual(await watchlist.aiSearch('something quiet for tonight'), []);
  assert.equal(calls.filter(href => href.includes('/home/users')).length, 1);
  assert.equal(calls.filter(href => href.includes('/api/tv/')).length, 0);
});
