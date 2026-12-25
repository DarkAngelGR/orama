import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';

// The screen tests drive their normal key handlers in Node without a TV or a
// browser. This DOM tracks focus, classes and text used by the assertions.
const noop = () => {};
class Element {
  children = [];
  style = {};
  dataset = {};
  className = '';
  text = '';
  classList = {
    contains: name => this.className.split(' ').includes(name),
    toggle: (name, on) => {
      const classes = new Set(this.className.split(' ').filter(Boolean));
      if (on ?? !classes.has(name)) classes.add(name);
      else classes.delete(name);
      this.className = [...classes].join(' ');
    },
    add: name => this.classList.toggle(name, true),
    remove: name => this.classList.toggle(name, false),
  };
  appendChild(el) { this.children.push(el); el.parent = this; return el; }
  insertBefore(el) { return this.appendChild(el); }
  remove() { this.parent.children = this.parent.children.filter(el => el !== this); }
  set textContent(text) { this.text = text; this.children = []; }
  get textContent() { return this.text + this.children.map(el => el.textContent).join(''); }
  set innerHTML(text) { this.textContent = ''; }
  setAttribute = noop;
  hasAttribute(name) { return this[name] !== undefined; }
  removeAttribute(name) { delete this[name]; }
  addEventListener = noop;
  getContext(kind) { return kind === '2d' ? { createImageData: () => ({ data: new Uint8Array(16) }), putImageData: noop } : null; }
  focus() { document.activeElement = this; }
  blur() { if (document.activeElement === this) document.activeElement = null; }
  querySelectorAll(selector) {
    return this.children.flatMap(el => [
      ...(selector.slice(1).split('.').every(name => el.classList.contains(name)) ? [el] : []),
      ...el.querySelectorAll(selector),
    ]);
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0]; }
}

globalThis.document = {
  documentElement: new Element(), body: new Element(), activeElement: null,
  createElement: () => new Element(), getElementById: () => null, querySelectorAll: () => [],
  addEventListener: noop, removeEventListener: noop,
};
globalThis.window = { addEventListener: noop, removeEventListener: noop };
globalThis.MutationObserver = class { observe = noop; disconnect = noop; };
globalThis.localStorage = new Map();
localStorage.getItem = key => localStorage.get(key) ?? null;
localStorage.setItem = (key, value) => localStorage.set(key, value);
localStorage.removeItem = key => localStorage.delete(key);

const { session } = await import('../app/js/session.js');
const { set } = await import('../app/js/util/store.js');
const notifications = await import('../app/js/plex/notifications.js');
const { setManualUrl } = await import('../app/js/plex/watchlist.js');
const { JellyfinServer } = await import('../app/js/plex/jellyfin.js');
const { Server } = await import('../app/js/plex/server.js');
const { SearchScreen } = await import('../app/js/screens/search.js');
const { HomeScreen } = await import('../app/js/screens/home.js');
const { HeroArt } = await import('../app/js/ui/backdrop.js');
const { TitleArt } = await import('../app/js/ui/title-art.js');
const { paletteImage } = await import('../app/js/ui/images.js');
const { LibraryScreen } = await import('../app/js/screens/library.js');
const { CatalogScreen } = await import('../app/js/screens/catalog.js');

const originalFetch = globalThis.fetch;
afterEach(() => {
  localStorage.clear();
  session.server = null;
  session.user = null;
  session.token = null;
  session.verified = true;
  globalThis.fetch = originalFetch;
});
const settle = () => new Promise(resolve => setImmediate(resolve));
const movie = (title, extra) => ({ ratingKey: title, type: 'movie', title, ...extra });
const hub = (hubIdentifier, title, ...items) => ({ hubIdentifier, title, Metadata: items });
const keys = (screen, ...actions) => actions.forEach(action => screen.onKey(action));
const focusedChoice = screen => screen.el.querySelector('.search-choice.focus')?.textContent;

function jellyfin() {
  session.server = new JellyfinServer({
    id: 'media', userId: 'viewer', uri: 'http://jellyfin.test', token: 'jf-secret',
  });
  session.user = { uuid: 'viewer' };
  return session.server;
}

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

function jellyfinMe(policy = {}) {
  return Response.json({ Id: 'viewer', Name: 'Viewer', Policy: defaultJellyfinPolicy(policy) });
}

test('a restricted Jellyfin profile does not load Coming up', async t => {
  setManualUrl('https://companion.test');
  notifications.pause(true);
  t.after(() => notifications.pause(false));
  const server = jellyfin();
  session.user = { uuid: 'viewer', restricted: true };
  session.token = 'jf-secret';
  server.sections = async () => [];
  server.hubs = async () => [];
  const hits = [];
  globalThis.fetch = async (url) => {
    hits.push(String(url));
    if (String(url).includes('/Users/Me')) {
      return Response.json({ Id: 'viewer', Policy: { EnableAllFolders: false } });
    }
    if (String(url).includes('/api/tv/upcoming')) {
      return Response.json({ items: [{ kind: 'movie', title: 'Secret Upcoming', tmdb: 1 }] });
    }
    return Response.json({ items: [], sections: [] });
  };
  const screen = HomeScreen();
  t.after(() => screen.destroy());
  for (let i = 0; i < 6; i++) await settle();
  assert.equal(hits.some(u => u.includes('/api/tv/upcoming')), false);
  assert.doesNotMatch(screen.el.textContent, /Secret Upcoming/);
});

test('Kids mode still hides Coming up for a restricted Jellyfin profile', async t => {
  set('kids', { on: true, level: 'pg', libraries: [] });
  setManualUrl('https://companion.test');
  notifications.pause(true);
  t.after(() => notifications.pause(false));
  const server = jellyfin();
  session.user = { uuid: 'viewer', restricted: true };
  session.token = 'jf-secret';
  server.sections = async () => [];
  server.hubs = async () => [];
  const hits = [];
  globalThis.fetch = async (url) => {
    hits.push(String(url));
    if (String(url).includes('/Users/Me')) {
      return Response.json({ Id: 'viewer', Policy: { EnableAllFolders: false } });
    }
    if (String(url).includes('/api/tv/upcoming')) {
      return Response.json({ items: [{ kind: 'movie', title: 'Secret Upcoming', tmdb: 1 }] });
    }
    return Response.json({ items: [], sections: [] });
  };
  const screen = HomeScreen();
  t.after(() => screen.destroy());
  for (let i = 0; i < 6; i++) await settle();
  assert.equal(hits.some(u => u.includes('/api/tv/upcoming')), false);
  assert.doesNotMatch(screen.el.textContent, /Secret Upcoming|Coming up/);
});

test('a cached Coming up row is cleared when Jellyfin Discover is denied', async t => {
  setManualUrl('https://companion.test');
  notifications.pause(true);
  const now = Date.now;
  let skew = 0;
  Date.now = () => now() + skew;
  t.after(() => { Date.now = now; notifications.pause(false); });
  const server = jellyfin();
  session.user = { uuid: 'viewer-upcoming' };
  session.token = 'jf-secret';
  server.sections = async () => [];
  server.hubs = async () => [];
  let restricted = false;
  globalThis.fetch = async (url) => {
    if (String(url).includes('/Users/Me')) {
      return restricted
        ? Response.json({ Id: 'viewer-upcoming', Policy: { EnableAllFolders: false } })
        : jellyfinMe();
    }
    if (String(url).includes('/api/tv/upcoming')) {
      return Response.json({ items: [{ kind: 'movie', title: 'Soon Film', tmdb: 1, air: '2026-12-25' }] });
    }
    return Response.json({ items: [], sections: [] });
  };
  const originalImage = globalThis.Image;
  globalThis.Image = class { };
  t.after(() => { globalThis.Image = originalImage; });
  const screen = HomeScreen();
  t.after(() => screen.destroy());
  const show = async () => { screen.onShow(); for (let i = 0; i < 8; i++) await settle(); };
  await show();
  assert.match(screen.el.textContent, /Coming up|Soon Film/);
  restricted = true;
  skew = 120000;
  screen.onHide();
  await show();
  const rowText = () => screen.el.querySelectorAll('.row').map(row => row.textContent).join('');
  assert.doesNotMatch(rowText(), /Soon Film|Coming up/);
});

test('empty Search focuses the field on entry', t => {
  session.server = { id: 'media' };
  session.user = { uuid: 'viewer' };
  const screen = SearchScreen();
  t.after(() => screen.destroy());
  screen.onShow();
  assert.equal(document.activeElement, screen.el.querySelector('.search-input'));
});

test('Search moves across Try and Recent searches by row and column', t => {
  session.server = { id: 'media' };
  session.user = { uuid: 'viewer' };
  set('searchHistory', { 'media:viewer:adult': ['First', 'Second', 'Third', 'Fourth'] });
  const screen = SearchScreen();
  t.after(() => screen.destroy());
  keys(screen, 'down', 'right');
  assert.equal(focusedChoice(screen), '80s horror');
  keys(screen, 'down');
  assert.equal(focusedChoice(screen), 'Second');
  keys(screen, 'down');
  assert.equal(focusedChoice(screen), 'Second');
  keys(screen, 'up');
  assert.equal(focusedChoice(screen), '80s horror');
  keys(screen, 'up');
  assert.equal(focusedChoice(screen), undefined);
  assert.ok(screen.el.querySelector('.ring.on'));
});

test('Kids smart Search filters before displaying results and chips, and Retry is reachable with partial results', async t => {
  set('kids', { on: true, level: 'pg', libraries: ['family', 'removed'] });
  const server = jellyfin();
  server.sections = async () => [{ key: 'family', type: 'movie' }, { key: 'adult', type: 'movie' }];
  server.genreNames = async () => [];
  let searches = 0;
  server.search = async () => {
    searches++;
    if (searches === 1) throw new Error('test server unavailable');
    return [];
  };
  let includeAllowed = true;
  const queried = [];
  server.req = async (path, { params }) => {
    queried.push([params.ParentId, params.MaxOfficialRating]);
    const raw = (Name, OfficialRating) => ({ Id: Name, Name, Type: 'Movie', OfficialRating });
    return { Items: params.ParentId === 'family' ? [raw('Unrated family'), raw('Adult in family', 'R')]
      .filter(item => includeAllowed || item.OfficialRating) : [raw('Rated adult', 'R'), raw('Unrated outside')] };
  };
  const screen = SearchScreen();
  t.after(() => screen.destroy());
  await settle();
  keys(screen, 'down', 'enter');
  await settle();
  assert.deepEqual(queried, [[undefined, 'PG'], ['family', undefined]]);
  assert.match(screen.el.textContent, /Unrated family/);
  assert.doesNotMatch(screen.el.textContent, /Rated adult|Unrated outside|Adult in family/);
  assert.ok(screen.el.querySelector('.search-chip'));
  assert.match(screen.el.textContent, /Some results couldn’t load/);
  keys(screen, 'down');
  assert.ok(screen.el.querySelector('.row.active'));
  keys(screen, 'down');
  assert.ok(screen.el.querySelector('.search-retry-btn.focus'));
  keys(screen, 'up');
  assert.ok(screen.el.querySelector('.row.active'));
  keys(screen, 'down');
  assert.ok(screen.el.querySelector('.search-retry-btn.focus'));
  includeAllowed = false;
  keys(screen, 'enter');
  await settle();
  assert.equal(searches, 2);
  assert.equal(screen.el.querySelector('.search-chip'), undefined);
  assert.match(screen.el.textContent, /Nothing found/);
});

test('Plex smart Search retains unrated matches only from marked sections', async t => {
  set('kids', { on: true, level: 'g', libraries: ['1'] });
  const server = new Server({ id: 'media' });
  session.server = server;
  server.sections = async () => [{ key: '1', type: 'movie' }, { key: '2', type: 'movie' }];
  server.genreNames = async () => [];
  const ratings = [];
  server.get = async (path, params) => {
    if (path === '/hubs/search') return { Hub: [] };
    ratings.push(params.contentRating);
    return { Metadata: path.includes('/1/') ? [movie('Unrated family'), movie('Rated adult', { contentRating: 'R' })]
      : [movie('Unrated outside'), movie('Rated child', { contentRating: 'G' })] };
  };
  const screen = SearchScreen();
  t.after(() => screen.destroy());
  await settle();
  keys(screen, 'down', 'enter');
  await settle();
  assert.deepEqual(ratings, [undefined, 'G,TV-Y,TV-G']);
  assert.match(screen.el.textContent, /Unrated family/);
  assert.match(screen.el.textContent, /Rated child/);
  assert.doesNotMatch(screen.el.textContent, /Unrated outside|Rated adult/);
});

test('Kids Home shows the library and episode slate while excluding cached acquisition rows and calls', async t => {
  set('kids', { on: true, level: 'pg' });
  setManualUrl('companion.test');
  const calls = [];
  globalThis.fetch = async url => { calls.push(url); return Response.json({}); };
  notifications.pause(true);
  t.after(() => notifications.pause(false));
  const server = { id: 'media', image: () => '', sections: async () => [] };
  session.server = server;
  const sunny = movie('Sunny', { type: 'episode', grandparentTitle: 'Bright Days', contentRating: 'G', summary: 'Hidden plot', audienceRating: 9 });
  const hubs = [
    hub('flexplex.discover.top', 'Trending', movie('Rated catalog', { contentRating: 'G' })),
    hub('orama.requests', 'Requests', movie('Rated request', { contentRating: 'PG' })),
    hub('orama.worth-requesting', 'Worth requesting', movie('Rated pick', { contentRating: 'G' })),
    hub('flexplex.upcoming', 'Coming up', movie('Rated upcoming', { contentRating: 'G' })),
    hub('flexplex.downloads', 'Downloading', movie('Rated download', { contentRating: 'G' })),
    hub('home.continue', 'Continue Watching', sunny, movie('Sparse catalog', { catalog: true, contentRating: 'G' })),
  ];
  set('homeCache', { server: server.id, hubs });
  server.hubs = async () => hubs;
  const screen = HomeScreen();
  t.after(() => screen.destroy());
  const assertLibraryOnly = () => {
    assert.deepEqual(screen.el.querySelectorAll('.row-title').map(el => el.textContent), ['Continue Watching']);
    assert.equal(screen.el.querySelector('.home-title').textContent, 'Bright Days');
    assert.match(screen.el.querySelector('.home-meta').textContent, /Sunny/);
    assert.doesNotMatch(screen.el.querySelector('.home-meta').textContent, /\bG\b|★/);
    assert.doesNotMatch(screen.el.textContent, /Hidden plot|Sparse catalog/);
  };
  assertLibraryOnly();
  await settle();
  assertLibraryOnly();
  assert.deepEqual(calls.filter(url => !url.endsWith('/api/tv/log')), []);
});

test('Home shows Retry only once an empty load has settled', async t => {
  notifications.pause(true);
  t.after(() => notifications.pause(false));
  let resolveHubs;
  let loads = 0;
  session.server = { sections: async () => [], hubs: () => { loads++; return new Promise(r => { resolveHubs = r; }); } };
  const screen = HomeScreen();
  t.after(() => screen.destroy());
  const retry = screen.el.querySelector('.home-empty').querySelector('.btn');
  assert.match(screen.el.textContent, /Loading Home/);
  assert.ok(retry.classList.contains('hidden'));
  keys(screen, 'enter');
  assert.equal(loads, 1);
  resolveHubs([]);
  await settle();
  assert.ok(!retry.classList.contains('hidden'));
  keys(screen, 'enter');
  assert.equal(loads, 2);
  assert.ok(retry.classList.contains('hidden'));
  resolveHubs([]);
  await settle();
});

test('Home hero without crossfade clears previous art and drops superseded decodes', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const art = new HeroArt(new Element(), { mode: 'aperture', crossfade: false });
  t.after(() => art.clear());
  const decodes = [];
  art.imgs.forEach(img => {
    img.decode = () => new Promise(resolve => decodes.push({ src: img.src, resolve }));
  });
  const visible = () => art.imgs.filter(img => img.classList.contains('on')).map(img => img.src);
  const loaded = () => art.imgs.filter(img => img.hasAttribute('src')).map(img => img.src);

  art.set('/first');
  t.mock.timers.tick(250);
  decodes[0].resolve();
  await Promise.resolve();
  assert.deepEqual(visible(), ['/first']);

  art.set('/slow');
  assert.deepEqual(visible(), []);
  assert.deepEqual(loaded(), []);
  t.mock.timers.tick(250);
  art.set('/passed');
  art.set('/latest');
  t.mock.timers.tick(250);
  assert.deepEqual(decodes.map(job => job.src), ['/first', '/slow', '/latest']);
  assert.deepEqual(loaded(), ['/latest']);
  decodes[1].resolve();
  await Promise.resolve();
  assert.deepEqual(visible(), []);
  decodes[2].resolve();
  await Promise.resolve();
  assert.deepEqual(visible(), ['/latest']);
});

test('Home hero drops the previous art when the next one fails', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const art = new HeroArt(new Element(), { mode: 'aperture' });
  t.after(() => art.clear());
  art.imgs.forEach(img => {
    img.decode = () => img.src === '/missing' ? Promise.reject(new Error('404')) : Promise.resolve();
  });
  for (const url of ['/first', '/missing']) {
    art.set(url);
    t.mock.timers.tick(1000);
    await new Promise(setImmediate);
  }
  assert.deepEqual(art.imgs.filter(img => img.hasAttribute('src')), []);
});

function titleArtFixture(t) {
  const images = [];
  const originalImage = globalThis.Image;
  const originalCreate = document.createElement;
  globalThis.Image = class extends Element {
    naturalWidth = 64;
    naturalHeight = 96;
    constructor() { super(); images.push(this); }
  };
  let drawn;
  t.mock.method(document, 'createElement', tag => {
    if (tag !== 'canvas') return originalCreate(tag);
    return { getContext: () => ({
      drawImage: img => { drawn = img; },
      getImageData: () => {
        if (!drawn.pixels) throw new Error('Canvas is unreadable');
        return { data: drawn.pixels };
      },
    }) };
  });
  const el = new Element();
  const vars = new Map();
  el.style.setProperty = (name, value) => vars.set(name, value);
  el.style.removeProperty = name => vars.delete(name);
  const art = new TitleArt(el);
  t.after(() => { art.clear(); globalThis.Image = originalImage; });
  return { art, images, vars };
}

test('Title art bounds server and TMDB poster requests and reuses a sampled title palette', t => {
  const server = jellyfin();
  server.uri = 'http://example.test';
  const path = '/Items/show/Images/Primary?tag=v1';
  const tmdb = 'https://image.tmdb.org/t/p/original/poster.jpg';
  assert.equal(paletteImage(server, path), 'http://example.test' + path + '&maxWidth=64&maxHeight=96&quality=75');
  assert.equal(paletteImage(server, tmdb), 'https://image.tmdb.org/t/p/w92/poster.jpg');
  assert.equal(paletteImage(server, 'https://unknown.test/poster.jpg'), '');

  const { art, images, vars } = titleArtFixture(t);
  const item = { type: 'episode', thumb: '/still', grandparentThumb: path, UltraBlurColors: { topLeft: '#0000ff' } };
  art.set(server, item);
  assert.equal(vars.get('--title-matte'), '12, 12, 32');
  assert.equal(images[0].src, paletteImage(server, path));
  assert.equal(images[0].crossOrigin, 'anonymous');
  // A small saturated part of an otherwise dark poster can still tint the page.
  images[0].pixels = [0, 0, 0, 255, 255, 0, 0, 255, 255, 255, 255, 255];
  images[0].onload();
  assert.equal(vars.get('--title-matte'), '28, 12, 16');
  assert.equal(vars.get('--title-surface'), 'rgb(55, 26, 32)');
  assert.equal(vars.get('--title-control'), 'rgb(80, 39, 46)');
  art.clear();
  art.set(server, item);
  const otherPage = new TitleArt(art.el);
  t.after(() => otherPage.clear());
  otherPage.set(server, item);
  assert.equal(images.length, 1);
});

test('Title art drops hidden or superseded samples and keeps safe colors after failures', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { art, images, vars } = titleArtFixture(t);
  const server = { image: path => '/scaled' + path };
  const red = { thumb: '/red', UltraBlurColors: { bottomRight: 'ff0000' } };
  const blue = { thumb: '/blue', UltraBlurColors: { topRight: '0000ff' } };
  art.set(server, red);
  const lateRed = images[0].onload;
  art.clear();
  assert.equal(images[0].src, undefined);
  art.set(server, blue);
  lateRed();
  assert.equal(vars.get('--title-matte'), '12, 12, 32');

  const lateBlue = images[1].onload;
  art.set(server, red);
  lateBlue();
  assert.equal(vars.get('--title-matte'), '28, 12, 16');
  images[2].onload(); // Canvas read fails.
  assert.equal(vars.get('--title-matte'), '28, 12, 16');

  art.set(server, blue);
  t.mock.timers.tick(2500); // A hung image request times out.
  assert.equal(images[3].src, undefined);
  assert.equal(vars.get('--title-matte'), '12, 12, 32');
  art.set(server, { UltraBlurColors: { topLeft: 'bad-image' } });
  assert.equal(vars.size, 0);
});

test('Library Jump keeps safe Jellyfin offsets for accents and disjoint # and letter runs', async t => {
  const server = jellyfin();
  const names = ['2 Bees', 'Apple', 'Zulu', 'Éclair', '東京', 'Étoile'];
  server.req = async (path, { params }) => {
    assert.equal(params.SortBy, 'SortName');
    return { TotalRecordCount: names.length, Items: names.map(Name => ({ Id: Name, Type: 'Movie', Name, SortName: Name })) };
  };
  const screen = LibraryScreen({ key: 'family', title: 'Movies', type: 'movie' });
  t.after(() => screen.destroy());
  await settle();
  assert.ok(!screen.el.querySelector('.lib-jump').classList.contains('hidden'));
  keys(screen, 'up', 'right', 'right', 'right', 'right', 'right', 'enter');
  const picker = screen.el.querySelector('.letter-picker');
  assert.deepEqual(picker.querySelectorAll('.letter-cell').map(el => el.textContent), ['#', 'A', 'Z', 'E']);
  const focus = screen.el.querySelector('.lib-focus');
  keys(screen, 'right', 'right', 'right', 'enter');
  assert.match(focus.textContent, /Éclair$/);
  keys(screen, 'pagedown');
  assert.match(focus.textContent, /東京$/);
  assert.equal(screen.el.querySelector('.lib-letters').querySelector('.on').textContent, '#');
  keys(screen, 'pagedown');
  assert.match(focus.textContent, /Étoile$/);
});

test('Catalog Check again retries a failed availability inspection', async t => {
  setManualUrl('companion.test');
  const server = jellyfin();
  let checks = 0;
  server.findPlayable = () => {
    checks++;
    if (checks === 1) throw new Error('test availability error');
    return Promise.resolve({ status: 'missing' });
  };
  globalThis.fetch = async url => Response.json(url.includes('/lookup?')
    ? { items: [{ tmdb: 42, kind: 'movie', title: 'Sunny', status: 'none' }] } : { items: [] });
  const screen = CatalogScreen(movie('Sunny', { arr: true, tmdb: 42, arrStatus: 'none' }));
  t.after(() => screen.destroy());
  await settle();
  const action = () => screen.el.querySelector('.catalog-actions').querySelector('.focus').textContent;
  assert.equal(action(), 'Check again');
  assert.equal(screen.el.querySelector('.catalog-availability').textContent, 'Availability unavailable');
  keys(screen, 'enter', 'enter');
  assert.equal(action(), 'Checking availability…');
  await settle();
  assert.equal(checks, 2);
  assert.equal(action(), 'Request');
});

test('taste feedback keeps focus on Your taste so the next OK cannot request', async t => {
  setManualUrl('companion.test');
  const server = jellyfin();
  session.user = { uuid: 'viewer', restricted: false };
  session.token = 'jf-secret';
  server.findPlayable = async () => ({ status: 'missing' });
  const requested = [];
  globalThis.fetch = async (url, opts) => {
    const href = String(url);
    if (href.includes('/Users/Me')) return jellyfinMe();
    if (href.includes('/lookup?')) {
      return Response.json({ items: [{ tmdb: 42, kind: 'movie', title: 'Sunny', status: 'none' }] });
    }
    if (href.includes('/api/tv/feedback')) return Response.json({ ok: true });
    if (href.includes('/api/tv/request') || href.includes('/watchlist/request')) {
      requested.push(href);
      return Response.json({ status: 'added' });
    }
    if (href.endsWith('/api/tv') || href.includes('/api/tv?')) return Response.json({ product: 'watchlist-sync' });
    return Response.json({ items: [], ok: true });
  };
  const screen = CatalogScreen(movie('Sunny', { arr: true, tmdb: 42, arrStatus: 'none' }));
  t.after(() => screen.destroy());
  await settle();
  const action = () => screen.el.querySelector('.catalog-actions').querySelector('.focus').textContent;
  assert.equal(action(), 'Request');
  while (action() !== 'Your taste') keys(screen, 'right');
  assert.equal(action(), 'Your taste');
  keys(screen, 'enter');
  await settle();
  assert.ok(screen.el.querySelector('.choice-picker') && !screen.el.querySelector('.choice-picker').classList.contains('hidden'));
  keys(screen, 'enter');
  await settle();
  assert.equal(action(), 'Your taste');
  keys(screen, 'enter');
  await settle();
  assert.equal(requested.length, 0);
  assert.equal(action(), 'Your taste');
});

test('restricted profiles do not see unfiltered AI Search results', async t => {
  setManualUrl('companion.test');
  const server = jellyfin();
  session.user = { uuid: 'kid', restricted: true };
  session.token = 'jf-kid';
  server.search = async () => [];
  server.genreNames = async () => [];
  server.req = async () => ({ Items: [] });
  const aiCalls = [];
  globalThis.fetch = async url => {
    const href = String(url);
    if (href.includes('/Users/Me')) return jellyfinMe({ MaxParentalRating: 10 });
    if (href.includes('/api/tv/ai/search')) {
      aiCalls.push(href);
      return Response.json({
        available: true,
        items: [{ kind: 'movie', title: 'Adult Film', tmdb: 9, status: 'none' }],
      });
    }
    return Response.json({ items: [], available: false });
  };
  const screen = SearchScreen();
  t.after(() => screen.destroy());
  await settle();
  keys(screen, 'down', 'right', 'right', 'enter');
  await settle();
  await settle();
  assert.equal(aiCalls.length, 0);
  assert.doesNotMatch(screen.el.textContent, /Adult Film|AI picks/);
});

test('AI Search refreshes after Hide from recommendations and Back', async t => {
  setManualUrl('companion.test');
  const server = jellyfin();
  session.user = { uuid: 'viewer', restricted: false };
  session.token = 'jf-secret';
  server.search = async () => [];
  server.genreNames = async () => [];
  server.req = async () => ({ Items: [] });
  let hidden = false;
  globalThis.fetch = async url => {
    const href = String(url);
    if (href.includes('/Users/Me')) return jellyfinMe();
    if (href.includes('/api/tv/ai/search')) {
      return Response.json({
        available: true,
        items: hidden ? [] : [{ kind: 'movie', title: 'Hidden Film', tmdb: 77, status: 'none' }],
      });
    }
    if (href.includes('/api/tv/feedback')) {
      hidden = true;
      return Response.json({ ok: true });
    }
    return Response.json({ items: [], ok: true });
  };
  const screen = SearchScreen();
  t.after(() => screen.destroy());
  await settle();
  keys(screen, 'down', 'right', 'right', 'enter');
  await settle();
  await settle();
  assert.match(screen.el.textContent, /Hidden Film/);
  const { feedback } = await import('../app/js/plex/watchlist.js');
  await feedback({ type: 'movie', tmdb: 77, title: 'Hidden Film' }, 'hide');
  screen.onShow();
  await settle();
  await settle();
  assert.doesNotMatch(screen.el.textContent, /Hidden Film/);
});

test('Back during Hide refreshes AI Search when the save finishes', async t => {
  setManualUrl('companion.test');
  const server = jellyfin();
  session.user = { uuid: 'viewer', restricted: false };
  session.token = 'jf-secret';
  server.search = async () => [];
  server.genreNames = async () => [];
  server.req = async () => ({ Items: [] });
  let hidden = false;
  let releaseHide;
  globalThis.fetch = async url => {
    const href = String(url);
    if (href.includes('/Users/Me')) return jellyfinMe();
    if (href.includes('/api/tv/ai/search')) {
      return Response.json({
        available: true,
        items: hidden ? [] : [{ kind: 'movie', title: 'Hidden Film', tmdb: 77, status: 'none' }],
      });
    }
    if (href.includes('/api/tv/feedback')) {
      await new Promise(resolve => { releaseHide = resolve; });
      hidden = true;
      return Response.json({ ok: true });
    }
    return Response.json({ items: [], ok: true });
  };
  const screen = SearchScreen();
  t.after(() => screen.destroy());
  screen.el.querySelector('.search-input').value = 'something quiet for tonight';
  screen.onShow();
  await settle();
  keys(screen, 'down', 'right', 'right', 'enter');
  await settle();
  await settle();
  assert.match(screen.el.textContent, /Hidden Film/);
  const { feedback } = await import('../app/js/plex/watchlist.js');
  const saving = feedback({ type: 'movie', tmdb: 77, title: 'Hidden Film' }, 'hide');
  await settle();
  screen.onHide();
  screen.onShow();
  await settle();
  await settle();
  assert.match(screen.el.textContent, /Hidden Film/);
  assert.equal(typeof releaseHide, 'function');
  releaseHide();
  await saving;
  await settle();
  await settle();
  assert.doesNotMatch(screen.el.textContent, /Hidden Film/);
});

test('delayed Hide keeps Search focus on a remaining result', async t => {
  setManualUrl('companion.test');
  const server = jellyfin();
  session.user = { uuid: 'viewer', restricted: false };
  session.token = 'jf-secret';
  server.search = async () => [];
  server.genreNames = async () => [];
  server.req = async () => ({ Items: [] });
  let hidden = false;
  let releaseHide;
  globalThis.fetch = async url => {
    const href = String(url);
    if (href.includes('/Users/Me')) return jellyfinMe();
    if (href.includes('/api/tv/ai/search')) {
      return Response.json({
        available: true,
        items: hidden
          ? [{ kind: 'movie', title: 'Keep Film', tmdb: 78, status: 'none' }]
          : [
            { kind: 'movie', title: 'Hidden Film', tmdb: 77, status: 'none' },
            { kind: 'movie', title: 'Keep Film', tmdb: 78, status: 'none' },
          ],
      });
    }
    if (href.includes('/api/tv/feedback')) {
      await new Promise(resolve => { releaseHide = resolve; });
      hidden = true;
      return Response.json({ ok: true });
    }
    return Response.json({ items: [], ok: true });
  };
  const screen = SearchScreen();
  t.after(() => screen.destroy());
  screen.el.querySelector('.search-input').value = 'Best sci-fi shows';
  screen.onShow();
  await settle();
  keys(screen, 'down', 'right', 'right', 'enter');
  await settle();
  await settle();
  await settle();
  assert.match(screen.el.textContent, /Hidden Film/);
  assert.match(screen.el.textContent, /Keep Film/);
  keys(screen, 'down', 'right');
  assert.ok(screen.el.querySelector('.row.active'));
  assert.match(screen.el.querySelector('.tile.hot').textContent, /Keep Film/);
  const input = screen.el.querySelector('.search-input');
  const searchRing = () => screen.el.querySelector('.search-bar').querySelector('.ring.on');
  const { feedback } = await import('../app/js/plex/watchlist.js');
  const saving = feedback({ type: 'movie', tmdb: 77, title: 'Hidden Film' }, 'hide');
  await settle();
  screen.onHide();
  screen.onShow();
  assert.match(screen.el.textContent, /Keep Film/);
  assert.equal(typeof releaseHide, 'function');
  releaseHide();
  await saving;
  await settle();
  await settle();
  await settle();
  assert.doesNotMatch(screen.el.textContent, /Hidden Film/);
  assert.match(screen.el.textContent, /Keep Film/);
  assert.ok(screen.el.querySelector('.row.active'));
  assert.match(screen.el.querySelector('.tile.hot').textContent, /Keep Film/);
  assert.notEqual(document.activeElement, input);
  assert.equal(searchRing(), undefined);
});

test('late Discover served counts are dropped after a profile switch', async t => {
  setManualUrl('companion.test');
  notifications.pause(true);
  t.after(() => notifications.pause(false));
  session.server = {
    id: 'media', image: () => '', sections: async () => [], hubs: async () => [],
  };
  session.user = { uuid: 'viewer-a', restricted: false, managed: false };
  session.token = 'token-a';
  session.accountToken = 'token-a';
  let release;
  const events = [];
  globalThis.fetch = async (url, opts) => {
    const href = String(url);
    if (href.includes('/api/tv/discover')) {
      await new Promise(resolve => { release = resolve; });
      return Response.json({
        sections: [{ id: 'recommended', title: 'Recommended', items: [
          { kind: 'movie', title: 'Old Pick', tmdb: 5, status: 'none' },
        ] }],
      });
    }
    if (href.includes('/api/tv/ai/event')) {
      events.push({ href, body: opts && opts.body, token: opts && opts.headers && opts.headers['X-Orama-Profile-Token'] });
      return Response.json({ ok: true });
    }
    return Response.json({ items: [], sections: [] });
  };
  const screen = HomeScreen();
  t.after(() => screen.destroy());
  await settle();
  assert.equal(typeof release, 'function');
  screen.destroy();
  session.user = { uuid: 'viewer-b', restricted: false, managed: false };
  session.token = 'token-b';
  release();
  await settle();
  await settle();
  assert.equal(events.length, 0);
  assert.doesNotMatch(screen.el.textContent, /Old Pick/);
});

test('switching A to B to A does not reuse the first Discover request', async t => {
  setManualUrl('https://companion.test');
  notifications.pause(true);
  t.after(() => notifications.pause(false));
  session.server = {
    id: 'media', image: () => '', sections: async () => [], hubs: async () => [],
  };
  session.user = { uuid: 'viewer-a', restricted: false, managed: false };
  session.token = 'token-a1';
  session.accountToken = 'token-a1';
  const pending = [];
  const events = [];
  let discoverCalls = 0;
  globalThis.fetch = async (url, opts) => {
    const href = String(url);
    if (href.includes('/api/tv/discover')) {
      discoverCalls++;
      const n = discoverCalls;
      await new Promise(resolve => { pending[n] = resolve; });
      return Response.json({
        sections: [{ id: 'recommended', title: 'Recommended', items: [
          { kind: 'movie', title: n === 1 ? 'Old Pick' : 'New Pick', tmdb: n, status: 'none' },
        ] }],
      });
    }
    if (href.includes('/api/tv/ai/event')) {
      events.push({
        token: opts && opts.headers && opts.headers['X-Orama-Profile-Token'],
        body: opts && opts.body,
      });
      return Response.json({ ok: true });
    }
    return Response.json({ items: [], sections: [] });
  };
  const first = HomeScreen();
  t.after(() => first.destroy());
  await settle();
  assert.equal(discoverCalls, 1);
  first.destroy();
  session.user = { uuid: 'viewer-b', restricted: false, managed: false };
  session.token = 'token-b';
  session.accountToken = 'token-b';
  const second = HomeScreen();
  t.after(() => second.destroy());
  await settle();
  second.destroy();
  session.user = { uuid: 'viewer-a', restricted: false, managed: false };
  session.token = 'token-a2';
  session.accountToken = 'token-a2';
  const third = HomeScreen();
  t.after(() => third.destroy());
  await settle();
  assert.ok(discoverCalls >= 2);
  pending[1]();
  await settle();
  await settle();
  assert.equal(events.length, 0);
  assert.doesNotMatch(third.el.textContent, /Old Pick/);
  const latest = discoverCalls;
  if (pending[latest]) pending[latest]();
  await settle();
  await settle();
  assert.ok(events.length > 0);
  events.forEach(event => assert.equal(event.token, 'token-a2'));
  assert.match(third.el.textContent, /New Pick/);
});

test('unrestricted Jellyfin Discover still loads when the companion has no Jellyfin URL', async t => {
  setManualUrl('https://companion.test');
  notifications.pause(true);
  t.after(() => notifications.pause(false));
  const server = jellyfin();
  session.user = { uuid: 'viewer', restricted: false };
  session.token = 'jf-secret';
  server.image = () => '';
  server.sections = async () => [];
  server.hubs = async () => [];
  const calls = [];
  globalThis.fetch = async url => {
    const href = String(url);
    calls.push(href);
    if (href.includes('/Users/Me')) return jellyfinMe();
    if (href.includes('/api/tv/watchlist/session')) {
      return new Response(JSON.stringify({ error: 'JELLYFIN_URL missing' }), { status: 503 });
    }
    if (href.includes('/api/tv/discover')) {
      return Response.json({
        sections: [{ id: 'recommended', title: 'Recommended', items: [
          { kind: 'movie', title: 'Open Pick', tmdb: 5, status: 'none' },
        ] }],
      });
    }
    return Response.json({ items: [], sections: [], ok: true });
  };
  const screen = HomeScreen();
  t.after(() => screen.destroy());
  await settle();
  await settle();
  await settle();
  assert.equal(calls.filter(url => url.includes('/api/tv/watchlist/session')).length, 0);
  assert.equal(calls.filter(url => url.includes('/Users/Me')).length, 1);
  assert.equal(calls.some(url => url.includes('jf-secret')), false);
  assert.match(screen.el.textContent, /Open Pick/);
});

test('restricted Home profiles skip personalised Discover', async t => {
  setManualUrl('companion.test');
  notifications.pause(true);
  t.after(() => notifications.pause(false));
  session.server = {
    id: 'media', image: () => '', sections: async () => [], hubs: async () => [],
  };
  session.user = { uuid: 'kid', restricted: true, managed: false };
  session.token = 'kid-token';
  session.accountToken = 'owner-token';
  const calls = [];
  globalThis.fetch = async url => {
    calls.push(String(url));
    return Response.json({
      sections: [{ id: 'recommended', title: 'Recommended', items: [
        { kind: 'movie', title: 'Adult Film', tmdb: 9, status: 'none' },
      ] }],
    });
  };
  const screen = HomeScreen();
  t.after(() => screen.destroy());
  await settle();
  await settle();
  assert.equal(calls.filter(url => url.includes('/api/tv/discover')).length, 0);
  assert.doesNotMatch(screen.el.textContent, /Adult Film|Recommended/);
});

test('cached Discover picks disappear once a Jellyfin parental limit is added', async t => {
  setManualUrl('companion.test');
  notifications.pause(true);
  const now = Date.now;
  let skew = 0;
  Date.now = () => now() + skew;
  t.after(() => { Date.now = now; notifications.pause(false); });
  const server = jellyfin();
  server.hubs = async () => [];
  server.sections = async () => [];
  session.user = { uuid: 'viewer-cached', restricted: false };
  session.token = 'jf-cached';
  let limit = {};
  globalThis.fetch = async url => {
    const href = String(url);
    if (href.includes('/Users/Me')) return jellyfinMe(limit);
    if (href.includes('/api/tv/discover')) {
      return Response.json({ sections: [{ id: 'recommended', title: 'Recommended',
        items: [{ kind: 'movie', title: 'Cached Pick', tmdb: 9, status: 'none' }] }] });
    }
    return Response.json({ items: [], ok: true });
  };
  const originalImage = globalThis.Image;
  globalThis.Image = class { };
  t.after(() => { globalThis.Image = originalImage; });
  const screen = HomeScreen();
  t.after(() => screen.destroy());
  const show = async () => { screen.onShow(); for (let i = 0; i < 6; i++) await settle(); };
  await show();
  const rowText = () => screen.el.querySelectorAll('.row').map(row => row.textContent).join('');
  assert.match(rowText(), /Cached Pick/);
  limit = { MaxParentalRating: 10 };
  skew = 61000;
  screen.onHide();
  await show();
  assert.doesNotMatch(rowText(), /Cached Pick/);
});

test('a Hide finishing while the next query is being typed does not cancel it', async t => {
  setManualUrl('companion.test');
  const server = jellyfin();
  session.user = { uuid: 'viewer-typing', restricted: false };
  session.token = 'jf-typing';
  const searched = [];
  server.search = async q => { searched.push(q); return []; };
  server.genreNames = async () => [];
  server.req = async () => ({ Items: [] });
  globalThis.fetch = async url => {
    const href = String(url);
    if (href.includes('/Users/Me')) return jellyfinMe();
    return Response.json({ available: true, items: [], ok: true });
  };
  // The fake DOM drops listeners; keep the input's so typing can be replayed.
  const create = document.createElement;
  let typed;
  t.mock.method(document, 'createElement', tag => {
    const el = create(tag);
    if (tag === 'input') el.addEventListener = (type, fn) => { if (type === 'input') typed = fn; };
    return el;
  });
  const screen = SearchScreen();
  t.after(() => screen.destroy());
  const input = screen.el.querySelector('.search-input');
  input.value = 'Best sci-fi shows';
  screen.onShow();
  await settle();
  keys(screen, 'down', 'right', 'right', 'enter');
  for (let i = 0; i < 4; i++) await settle();
  input.value = 'alien';
  typed();
  const { feedback } = await import('../app/js/plex/watchlist.js');
  await feedback({ type: 'movie', tmdb: 1, title: 'x' }, 'hide');
  await new Promise(resolve => setTimeout(resolve, 450));
  assert.ok(searched.includes('alien'));
});

test('cached Discover picks disappear once a Jellyfin parental limit is added, even after the cache expired', async t => {
  setManualUrl('companion.test');
  notifications.pause(true);
  const now = Date.now;
  let skew = 0;
  Date.now = () => now() + skew;
  t.after(() => { Date.now = now; notifications.pause(false); });
  const server = jellyfin();
  server.hubs = async () => [];
  server.sections = async () => [];
  session.user = { uuid: 'viewer-expired', restricted: false };
  session.token = 'jf-cached';
  let limit = {};
  globalThis.fetch = async url => {
    const href = String(url);
    if (href.includes('/Users/Me')) return jellyfinMe(limit);
    if (href.includes('/api/tv/discover')) {
      return Response.json({ sections: [{ id: 'recommended', title: 'Recommended',
        items: [{ kind: 'movie', title: 'Cached Pick', tmdb: 9, status: 'none' }] }] });
    }
    return Response.json({ items: [], ok: true });
  };
  const originalImage = globalThis.Image;
  globalThis.Image = class { };
  t.after(() => { globalThis.Image = originalImage; });
  const screen = HomeScreen();
  t.after(() => screen.destroy());
  const show = async () => { screen.onShow(); for (let i = 0; i < 6; i++) await settle(); };
  await show();
  const rowText = () => screen.el.querySelectorAll('.row').map(row => row.textContent).join('');
  assert.match(rowText(), /Cached Pick/);
  limit = { MaxParentalRating: 10 };
  skew = 4 * 3600000;
  server.hubs = async () => { throw new Error('offline'); };
  screen.onHide();
  await show();
  assert.doesNotMatch(rowText(), /Cached Pick/);
});

test('hiding the only AI result updates the status and keeps Retry usable', async t => {
  setManualUrl('companion.test');
  const server = jellyfin();
  session.user = { uuid: 'viewer-only', restricted: false };
  session.token = 'jf-only';
  let broken = false;
  server.search = async () => { if (broken) throw new Error('test server unavailable'); return []; };
  server.genreNames = async () => [];
  server.req = async () => ({ Items: [] });
  let hidden = false;
  globalThis.fetch = async url => {
    const href = String(url);
    if (href.includes('/Users/Me')) return jellyfinMe();
    if (href.includes('/api/tv/feedback')) hidden = true;
    if (href.includes('/api/tv/ai/search')) {
      return Response.json({ available: true, items: hidden ? [] : [{ kind: 'movie', title: 'Only Film', tmdb: 77, status: 'none' }] });
    }
    return Response.json({ items: [], ok: true });
  };
  const { feedback } = await import('../app/js/plex/watchlist.js');
  for (const fails of [false, true]) {
    broken = fails;
    hidden = false;
    const screen = SearchScreen();
    t.after(() => screen.destroy());
    screen.el.querySelector('.search-input').value = 'Best sci-fi shows';
    screen.onShow();
    await settle();
    keys(screen, 'down', 'right', 'right', 'enter');
    for (let i = 0; i < 4; i++) await settle();
    assert.match(screen.el.textContent, /Only Film/);
    await feedback({ type: 'movie', tmdb: 77, title: 'Only Film' }, 'hide');
    for (let i = 0; i < 4; i++) await settle();
    assert.doesNotMatch(screen.el.textContent, /Only Film/);
    assert.match(screen.el.textContent, fails ? /Search failed/ : /Nothing found/);
    keys(screen, 'down', 'enter');
    for (let i = 0; i < 4; i++) await settle();
  }
});

test('Home never sends the Plex token to an unverified address, and recovers after the real server returns', async t => {
  notifications.pause(true);
  t.after(() => notifications.pause(false));
  const server = new Server({
    uri: 'http://192.168.1.10:32400', token: 'secret-token', id: 'abc', name: 'Home',
  });
  session.server = server;
  session.token = 'secret-token';
  session.user = { title: 'Owner' };
  session.verified = false;
  server.verified = false;
  set('homeCache', {
    server: 'abc',
    sections: [],
    hubs: [hub('continueWatching', 'Continue Watching', movie('42', { title: 'Cached Film', thumb: '/library/metadata/42/thumb' }))],
  });
  const calls = [];
  let identity = 'zzz';
  let online = true;
  globalThis.fetch = async (url, opts = {}) => {
    calls.push({ url: String(url), headers: opts.headers || {} });
    if (!online) throw new TypeError('Failed to fetch');
    if (String(url).includes('/identity')) {
      return Response.json({ machineIdentifier: identity });
    }
    return Response.json({ MediaContainer: { Directory: [], Hub: [] } });
  };
  const mediaToken = () => calls.some(c => String(c.url).startsWith('http://192.168.1.10:32400')
    && ((c.headers && c.headers['X-Plex-Token'] === 'secret-token')
      || String(c.url).includes('secret-token') || String(c.url).includes('X-Plex-Token')));

  const screen = HomeScreen();
  t.after(() => screen.destroy());
  for (let i = 0; i < 6; i++) await settle();
  assert.match(screen.el.textContent, /Cached Film/);
  assert.equal(mediaToken(), false);
  assert.equal(calls.some(c => /\/hubs|\/library\/sections/.test(c.url)), false);
  await assert.rejects(() => Promise.resolve().then(() => server.scrobble('42')), /not verified/);
  assert.equal(mediaToken(), false);

  identity = 'abc';
  online = false;
  calls.length = 0;
  keys(screen, 'enter');
  for (let i = 0; i < 6; i++) await settle();
  assert.equal(mediaToken(), false);
  assert.match(screen.el.textContent, /Cached Film/);

  online = true;
  identity = 'abc';
  calls.length = 0;
  keys(screen, 'enter');
  for (let i = 0; i < 8; i++) await settle();
  assert.equal(calls.some(c => /\/identity$/.test(c.url.split('?')[0]) && !c.headers['X-Plex-Token']), true);
  assert.equal(mediaToken(), true);
});

test('Home retries tokenless verification with backoff after Plex returns', async t => {
  notifications.pause(true);
  t.after(() => notifications.pause(false));
  const server = new Server({
    uri: 'http://192.168.1.10:32400', token: 'secret-token', id: 'abc', name: 'Home',
  });
  session.server = server;
  session.token = 'secret-token';
  session.user = { title: 'Owner' };
  session.verified = false;
  server.verified = false;
  set('homeCache', {
    server: 'abc',
    sections: [],
    hubs: [hub('movie.recentlyadded', 'Recently Added', movie('7', { title: 'Cached Again' }))],
  });
  const calls = [];
  let online = false;
  globalThis.fetch = async (url, opts = {}) => {
    calls.push({ url: String(url), headers: opts.headers || {} });
    if (!online) throw new TypeError('Failed to fetch');
    if (String(url).includes('/identity')) return Response.json({ machineIdentifier: 'abc' });
    return Response.json({ MediaContainer: { Directory: [], Hub: [] } });
  };
  const screen = HomeScreen();
  t.after(() => screen.destroy());
  for (let i = 0; i < 6; i++) await settle();
  assert.match(screen.el.textContent, /Cached Again/);
  const mediaToken = () => calls.some(c => String(c.url).startsWith('http://192.168.1.10:32400')
    && ((c.headers && c.headers['X-Plex-Token'] === 'secret-token')
      || String(c.url).includes('secret-token') || String(c.url).includes('X-Plex-Token')));
  assert.equal(mediaToken(), false);

  online = true;
  await new Promise(resolve => setTimeout(resolve, 1200));
  for (let i = 0; i < 8; i++) await settle();
  assert.equal(calls.some(c => /\/identity$/.test(c.url.split('?')[0]) && !c.headers['X-Plex-Token']), true);
  assert.equal(mediaToken(), true);
});
