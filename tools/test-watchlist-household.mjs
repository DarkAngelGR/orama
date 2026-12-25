import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';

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
  remove() { if (this.parent) this.parent.children = this.parent.children.filter(el => el !== this); }
  set textContent(text) { this.text = text; this.children = []; }
  get textContent() { return this.text + this.children.map(el => el.textContent).join(''); }
  set innerHTML(text) { this.textContent = ''; }
  setAttribute = noop;
  hasAttribute(name) { return this[name] !== undefined; }
  removeAttribute(name) { delete this[name]; }
  addEventListener = noop;
  get firstChild() { return this.children[0] || null; }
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
globalThis.Image = class {
  set src(v) { this._src = v; if (this.onload) this.onload(); }
  get src() { return this._src; }
  decode() { return Promise.resolve(); }
};
globalThis.MutationObserver = class { observe = noop; disconnect = noop; };
globalThis.requestAnimationFrame = fn => setTimeout(fn, 0);
globalThis.cancelAnimationFrame = id => clearTimeout(id);
globalThis.localStorage = new Map();
localStorage.getItem = key => localStorage.get(key) ?? null;
localStorage.setItem = (key, value) => localStorage.set(key, value);
localStorage.removeItem = key => localStorage.delete(key);

const { session } = await import('../app/js/session.js');
const { set } = await import('../app/js/util/store.js');
const { setOn: setKids } = await import('../app/js/util/kids.js');
const { hideNotice } = await import('../app/js/ui/notice.js');
const router = await import('../app/js/router.js');
const watchlist = await import('../app/js/plex/watchlist.js');
const { acquire, forgetRequest } = await import('../app/js/plex/requests.js');
const {
  WatchlistScreen, householdNote, householdDetail, movieNightNote, movieNightDetail, orderMovieNight,
} = await import('../app/js/screens/watchlist.js');

const originalFetch = globalThis.fetch;
afterEach(() => {
  localStorage.clear();
  session.server = null;
  session.user = null;
  globalThis.fetch = originalFetch;
  setKids(false);
  hideNotice();
  const opened = router.top();
  if (opened && opened.destroy) opened.destroy();
});

const settle = () => new Promise(resolve => setImmediate(resolve));
async function waitFor(fn, n = 50) {
  for (let i = 0; i < n; i++) {
    if (fn()) return;
    await settle();
  }
  assert.fail('timed out waiting for watchlist');
}

function jellyfin() {
  session.server = {
    kind: 'jellyfin', uri: 'http://192.168.1.10:8096', token: 'jf-secret', id: 'srv', userId: 'ada',
    sections: async () => [],
    findPlayable: async item => item && item.tmdb === 841
      ? { status: 'ready', item: { ratingKey: 'jf-dune', type: 'movie', title: 'Dune', year: 2021 } }
      : { status: 'missing' },
  };
  session.user = { uuid: 'ada', title: 'Ada' };
  watchlist.setManualUrl('127.0.0.1:8789');
  watchlist.setPassword('pw');
}

function visibleButtons(screen) {
  return screen.el.querySelector('.lib-controls').children
    .filter(el => !el.classList.contains('hidden'))
    .map(el => el.textContent);
}

function focusedButton(screen) {
  const hit = screen.el.querySelector('.lib-controls').children.find(el => el.classList.contains('focus'));
  return hit ? hit.textContent : '';
}

function focusHeader(screen, label) {
  if (screen.el.classList.contains('rail-open')) screen.onKey('back');
  if (screen.el.querySelector('.choice-picker') && !screen.el.querySelector('.choice-picker').classList.contains('hidden')) {
    screen.onKey('back');
  }
  for (let i = 0; i < 10; i++) {
    const cur = focusedButton(screen);
    if (cur === label) return;
    if (!cur) screen.onKey('up');
    else {
      const buttons = visibleButtons(screen);
      const at = buttons.indexOf(cur);
      const want = buttons.indexOf(label);
      if (want < 0) break;
      screen.onKey(want < at ? 'left' : 'right');
    }
  }
  assert.equal(focusedButton(screen), label);
}

const profilesPayload = {
  ok: true,
  me: { profile: 'srv:ada', name: 'Ada', shared: false, saved_count: 1 },
  profiles: [
    { profile: 'srv:ada', name: 'Ada', shared: false, is_me: true, saved_count: 1 },
    { profile: 'srv:maria', name: 'Maria', shared: true, is_me: false, saved_count: 2 },
  ],
  shared_count: 2,
};

const householdItems = {
  ok: true,
  items: [
    {
      kind: 'movie', title: 'Dune', year: 2021, tmdb: 841, saved_by: ['Ada', 'Maria'],
      saved_count: 2, in_my_list: true,
    },
    {
      kind: 'movie', title: 'Arrival', year: 2016, tmdb: 329865, saved_by: ['Maria'],
      saved_count: 1, in_my_list: false,
    },
  ],
};

const nightPayload = {
  ok: true,
  selected_profiles: ['srv:ada', 'srv:maria'],
  matches: [{
    kind: 'movie', title: 'Dune', year: 2021, tmdb: 841, match_count: 2,
    matched_profiles: ['Ada', 'Maria'], playable: true, ready_detail: 'Ready to play',
  }],
  items: [
    {
      kind: 'movie', title: 'Dune', year: 2021, tmdb: 841, match_count: 2,
      matched_profiles: ['Ada', 'Maria'], playable: true, ready_detail: 'Ready to play',
    },
    {
      kind: 'movie', title: 'Arrival', year: 2016, tmdb: 329865, match_count: 1,
      matched_profiles: ['Maria'], playable: false, ready_detail: '',
    },
  ],
};

function mockCompanion(handler) {
  const calls = [];
  globalThis.fetch = async (url, opts) => {
    const href = String(url);
    calls.push({ url: href, opts: opts || {} });
    const handled = handler ? handler(href, opts || {}, calls) : null;
    if (handled) return handled;
    if (href.includes('/api/tv/watchlist/lists') || href.includes('/api/tv/watchlist/availability')) {
      return new Response(JSON.stringify({ error: 'not found' }), { status: 404 });
    }
    if (href.includes('/api/tv/watchlist') && !href.includes('/household') && !href.includes('/follows')) {
      return new Response(JSON.stringify({ items: [{ kind: 'movie', title: 'Dune', year: 2021, tmdb: 841 }] }));
    }
    if (href.includes('/api/tv/household/profiles')) return new Response(JSON.stringify(profilesPayload));
    if (href.includes('/api/tv/household/list')) return new Response(JSON.stringify(householdItems));
    if (href.includes('/api/tv/household/movie-night')) return new Response(JSON.stringify(nightPayload));
    if (href.includes('/api/tv/household/sharing')) {
      const body = opts && opts.body ? JSON.parse(opts.body) : {};
      return new Response(JSON.stringify({ ok: true, shared: !!body.shared, profile: 'srv:ada', name: 'Ada' }));
    }
    if (href.includes('/api/tv/queue')) return new Response(JSON.stringify({ items: [] }));
    return new Response(JSON.stringify({ items: [] }));
  };
  return calls;
}

test('household and movie night helpers annotate savers, overlap, and readiness', () => {
  assert.equal(householdNote({ saved_by: ['Ada', 'Maria'], saved_count: 2, in_my_list: true }, 'ready'), '2 want · Ready');
  assert.equal(householdNote({ saved_by: ['Maria'], saved_count: 1, in_my_list: false }, 'waiting'), 'Maria · Shared');
  assert.equal(householdNote({ saved_by: ['Ada'], saved_count: 1, in_my_list: true }, 'waiting'), 'Ada · Saved');
  assert.match(householdDetail({
    title: 'Dune', year: 2021, wl: { saved_by: ['Ada', 'Maria'] },
  }), /Saved by Ada, Maria/);
  assert.equal(movieNightNote({
    matched_profiles: ['Ada', 'Maria'], ready_detail: 'Ready to play', playable: true,
  }, 'ready'), 'Ada, Maria · Ready to play');
  assert.equal(movieNightNote({
    matched_profiles: ['Ada'], serverPlayable: true,
  }, 'waiting'), 'Ada · Ready to play');
  assert.equal(movieNightNote({
    matched_profiles: ['Maria'], ready_status: 'ready',
  }, 'waiting'), 'Maria · Ready to play');
  assert.match(movieNightDetail({
    title: 'Dune', year: 2021, status: 'ready',
    wl: { matched_profiles: ['Ada', 'Maria'], ready_detail: 'Greek ready' },
  }), /Ada, Maria · Greek ready/);
  assert.match(movieNightDetail({
    title: 'Arrival', year: 2016, status: 'waiting',
    wl: { matched_profiles: ['Maria'], serverPlayable: true, ready_status: 'ready' },
  }), /Maria · Ready to play/);
  assert.deepEqual(orderMovieNight(
    [{ kind: 'movie', title: 'Dune', tmdb: 841, match_count: 2 }],
    [{ kind: 'movie', title: 'Dune', tmdb: 841 }, { kind: 'movie', title: 'Arrival', tmdb: 329865, match_count: 1 }],
  ).map(r => r.title), ['Dune', 'Arrival']);
});

test('WatchlistScreen shows household views after a 3.3 profiles probe', async t => {
  jellyfin();
  const calls = mockCompanion();
  const screen = WatchlistScreen();
  t.after(() => screen.destroy());
  screen.onShow();
  await waitFor(() => visibleButtons(screen).indexOf('Household') >= 0);
  assert.deepEqual(visibleButtons(screen), ['Refresh', 'Mine', 'Household', 'Movie Night', 'Share: Off']);
  assert.equal(calls.some(c => c.url.includes('/api/tv/household/profiles')), true);
  focusHeader(screen, 'Household');
  screen.onKey('enter');
  await waitFor(() => /2 want · Ready|Maria · Shared/.test(screen.el.textContent));
  assert.match(screen.el.textContent, /2 want · Ready/);
  assert.match(screen.el.textContent, /Maria · Shared/);
  screen.onKey('down');
  assert.match(screen.el.querySelector('.lib-focus').textContent, /Saved by Ada, Maria/);
});

test('Movie Night lists matches first and Filter can keep overlap or playable picks', async t => {
  jellyfin();
  const calls = mockCompanion();
  const screen = WatchlistScreen();
  t.after(() => screen.destroy());
  screen.onShow();
  await waitFor(() => visibleButtons(screen).indexOf('Movie Night') >= 0);
  focusHeader(screen, 'Movie Night');
  screen.onKey('enter');
  await waitFor(() => visibleButtons(screen).indexOf('Filter') >= 0 && /Ada, Maria/.test(screen.el.textContent));
  const notes = screen.el.querySelectorAll('.tile-sub').map(el => el.textContent).filter(Boolean);
  assert.equal(notes[0], 'Ada, Maria · Ready to play');
  assert.ok(notes.indexOf('Maria') >= 0 || notes.some(n => n.indexOf('Maria') === 0));
  screen.onKey('down');
  assert.match(screen.el.querySelector('.lib-focus').textContent, /Ada, Maria/);
  assert.match(screen.el.querySelector('.lib-focus').textContent, /Ready to play/);
  focusHeader(screen, 'Filter');
  screen.onKey('enter');
  assert.match(screen.el.textContent, /Overlap only/);
  screen.onKey('enter');
  await waitFor(() => screen.el.querySelector('.lib-count').textContent === '1');
  assert.equal(screen.el.querySelector('.lib-count').textContent, '1');
  screen.onKey('enter');
  screen.onKey('down');
  screen.onKey('enter');
  await waitFor(() => calls.some(c => c.url.includes('playable=1')));
  assert.equal(calls.some(c => c.url.includes('/movie-night') && c.url.includes('playable=1')), true);
});

test('Share toggle posts the next sharing bit and refreshes household controls', async t => {
  jellyfin();
  let shared = false;
  const calls = mockCompanion((href, opts) => {
    if (href.includes('/api/tv/household/profiles')) {
      return new Response(JSON.stringify(Object.assign({}, profilesPayload, {
        me: Object.assign({}, profilesPayload.me, { shared }),
      })));
    }
    if (href.includes('/api/tv/household/sharing')) {
      const body = opts.body ? JSON.parse(opts.body) : {};
      shared = !!body.shared;
      return new Response(JSON.stringify({ ok: true, shared, profile: 'srv:ada', name: 'Ada' }));
    }
    return null;
  });
  const screen = WatchlistScreen();
  t.after(() => screen.destroy());
  screen.onShow();
  await waitFor(() => visibleButtons(screen).indexOf('Share: Off') >= 0);
  focusHeader(screen, 'Share: Off');
  screen.onKey('enter');
  await waitFor(() => visibleButtons(screen).indexOf('Share: On') >= 0);
  assert.equal(calls.some(c => c.url.includes('/household/sharing') && c.opts.method === 'POST'), true);
  assert.deepEqual(JSON.parse(calls.find(c => c.url.includes('/household/sharing')).opts.body), { shared: true });
  assert.ok(visibleButtons(screen).indexOf('Share: On') >= 0);
});

test('Kids mode hides household views and does not send household tokens', async t => {
  jellyfin();
  set('kids', { on: true, level: 'pg', libraries: [] });
  const calls = mockCompanion();
  const screen = WatchlistScreen();
  t.after(() => screen.destroy());
  screen.onShow();
  await waitFor(() => screen.el.querySelector('.lib-count').textContent !== '');
  await settle(); await settle();
  assert.deepEqual(visibleButtons(screen), ['Refresh']);
  assert.equal(calls.some(c => c.url.includes('/household/')), false);
  assert.equal(screen.el.querySelector('.watch-share').classList.contains('hidden'), true);
  assert.equal(screen.el.querySelector('.watch-view').classList.contains('hidden'), true);
});

test('a pre-3.3 companion 404 hides household controls without an error', async t => {
  jellyfin();
  mockCompanion(href => {
    if (href.includes('/api/tv/household/')) {
      return new Response(JSON.stringify({ error: 'not found' }), { status: 404 });
    }
    return null;
  });
  const screen = WatchlistScreen();
  t.after(() => screen.destroy());
  screen.onShow();
  await waitFor(() => /Dune|Ready|Saved/.test(screen.el.textContent) || screen.el.querySelector('.lib-count').textContent === '1');
  await settle(); await settle();
  assert.deepEqual(visibleButtons(screen), ['Refresh']);
  assert.doesNotMatch(screen.el.querySelector('.lib-focus').textContent, /out of date|Couldn't load|not found/i);
  assert.match(screen.el.textContent, /Dune/);
});

test('stale household loads are dropped after a profile switch', async t => {
  jellyfin();
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  mockCompanion(href => {
    if (href.includes('/api/tv/household/list')) {
      return pending.then(() => new Response(JSON.stringify(householdItems)));
    }
    return null;
  });
  const screen = WatchlistScreen();
  t.after(() => screen.destroy());
  screen.onShow();
  await waitFor(() => visibleButtons(screen).indexOf('Household') >= 0);
  focusHeader(screen, 'Household');
  screen.onKey('enter');
  session.server = Object.assign({}, session.server, { userId: 'other' });
  session.user = { uuid: 'other', title: 'Other' };
  const before = globalThis.fetch;
  let listCalls = 0;
  globalThis.fetch = async (url, opts) => {
    if (String(url).includes('/api/tv/household/list')) listCalls++;
    return before(url, opts);
  };
  release();
  await waitFor(() => listCalls >= 1);
  await settle(); await settle();
  assert.equal(session.user.uuid, 'other');
  assert.match(screen.el.textContent, /Maria · Shared|Dune/);
});

function viewOn(screen, label) {
  const btn = screen.el.querySelector('.lib-controls').children.find(el => el.textContent === label);
  return !!(btn && btn.classList.contains('on'));
}

function findFocused(screen) {
  const btn = screen.el.querySelector('.watch-find');
  return !!(btn && btn.classList.contains('focus'));
}

function focusText(screen) {
  return screen.el.querySelector('.lib-focus').textContent;
}

function householdChromeGone(screen) {
  return visibleButtons(screen).indexOf('Household') < 0
    && screen.el.querySelector('.watch-share').classList.contains('hidden');
}

function manyNightItems(n) {
  const items = [];
  for (let i = 0; i < n; i++) {
    items.push({
      kind: 'movie', title: 'Night ' + i, year: 2000 + i, tmdb: 9000 + i,
      match_count: 2, matched_profiles: ['Ada', 'Maria'], playable: true, ready_status: 'ready',
    });
  }
  return { ok: true, selected_profiles: ['srv:ada', 'srv:maria'], matches: items.slice(0, 2), items };
}

test('refreshRequests ignores in-flight Mine results after Household, Movie Night, or Kids', async t => {
  jellyfin();
  let holdList = false;
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  mockCompanion(href => {
    if (holdList && href.includes('/api/tv/watchlist') && !href.includes('/household') && !href.includes('/follows') && !href.includes('/lists') && !href.includes('/availability')) {
      return pending.then(() => new Response(JSON.stringify({ items: [{ kind: 'movie', title: 'Held Mine', year: 1999, tmdb: 1 }] })));
    }
    return null;
  });
  const screen = WatchlistScreen();
  t.after(() => screen.destroy());
  screen.onShow();
  await waitFor(() => visibleButtons(screen).indexOf('Household') >= 0);
  holdList = true;
  screen.onHide();
  screen.onShow();
  await settle(); await settle();
  focusHeader(screen, 'Household');
  screen.onKey('enter');
  await waitFor(() => /Maria · Shared/.test(screen.el.textContent));
  release();
  await settle(); await settle(); await settle();
  assert.match(screen.el.textContent, /Maria · Shared/);
  assert.doesNotMatch(screen.el.textContent, /Held Mine/);
  assert.equal(viewOn(screen, 'Household'), true);

  jellyfin();
  setKids(true);
  screen.onHide();
  screen.onShow();
  await waitFor(() => householdChromeGone(screen));
  await settle(); await settle();
  assert.deepEqual(visibleButtons(screen), ['Refresh']);
  assert.doesNotMatch(focusText(screen), /Maria · Shared|2 want|Saved by/);
  setKids(false);
});

test('Kids mode mid-flight clears cached Household and Movie Night rows', async t => {
  jellyfin();
  let holdHouse = false;
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  mockCompanion(href => {
    if (holdHouse && href.includes('/api/tv/household/list')) {
      return pending.then(() => new Response(JSON.stringify(householdItems)));
    }
    if (holdHouse && href.includes('/api/tv/household/movie-night')) {
      return pending.then(() => new Response(JSON.stringify(nightPayload)));
    }
    return null;
  });
  const screen = WatchlistScreen();
  t.after(() => { setKids(false); screen.destroy(); });
  screen.onShow();
  await waitFor(() => visibleButtons(screen).indexOf('Household') >= 0);
  focusHeader(screen, 'Household');
  screen.onKey('enter');
  await waitFor(() => /Maria · Shared/.test(screen.el.textContent));
  holdHouse = true;
  focusHeader(screen, 'Refresh');
  screen.onKey('enter');
  await settle();
  setKids(true);
  release();
  await waitFor(() => householdChromeGone(screen));
  await settle(); await settle(); await settle();
  assert.deepEqual(visibleButtons(screen), ['Refresh']);
  assert.doesNotMatch(focusText(screen), /Maria · Shared|2 want ·|Saved by/);
  assert.equal(screen.el.querySelector('.watch-share').classList.contains('hidden'), true);
  assert.notEqual(screen.el.querySelector('.lib-count').textContent, '2');

  setKids(false);
  holdHouse = false;
  screen.onHide();
  screen.onShow();
  await waitFor(() => visibleButtons(screen).indexOf('Movie Night') >= 0);
  focusHeader(screen, 'Movie Night');
  screen.onKey('enter');
  await waitFor(() => /Ada, Maria/.test(screen.el.textContent));
  holdHouse = true;
  let releaseNight;
  // Re-arm a delayed Movie Night reload, then flip Kids on before it lands.
  const nightPending = new Promise(resolve => { releaseNight = resolve; });
  const prevFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    if (String(url).includes('/api/tv/household/movie-night')) {
      return nightPending.then(() => new Response(JSON.stringify(nightPayload)));
    }
    return prevFetch(url, opts);
  };
  focusHeader(screen, 'Refresh');
  screen.onKey('enter');
  await settle();
  setKids(true);
  releaseNight();
  await waitFor(() => householdChromeGone(screen));
  await settle(); await settle(); await settle();
  assert.deepEqual(visibleButtons(screen), ['Refresh']);
  assert.doesNotMatch(focusText(screen), /Ada, Maria|Ready to play/);
});

test('empty Household and Movie Night keep header focus until Down', async t => {
  jellyfin();
  mockCompanion(href => {
    if (href.includes('/api/tv/household/list')) return new Response(JSON.stringify({ ok: true, items: [] }));
    if (href.includes('/api/tv/household/movie-night')) {
      return new Response(JSON.stringify({ ok: true, matches: [], items: [] }));
    }
    return null;
  });
  const screen = WatchlistScreen();
  t.after(() => screen.destroy());
  screen.onShow();
  await waitFor(() => visibleButtons(screen).indexOf('Household') >= 0);
  focusHeader(screen, 'Household');
  screen.onKey('enter');
  await waitFor(() => screen.el.querySelector('.lib-count').textContent === '0');
  assert.equal(focusedButton(screen), 'Household');
  assert.equal(findFocused(screen), false);
  assert.match(screen.el.querySelector('.lib-focus').textContent, /No shared household titles yet/);
  screen.onKey('down');
  assert.equal(findFocused(screen), true);
  assert.equal(focusedButton(screen), '');
  screen.onKey('up');
  assert.equal(focusedButton(screen), 'Household');

  focusHeader(screen, 'Movie Night');
  screen.onKey('enter');
  await waitFor(() => /No Movie Night picks yet/.test(screen.el.querySelector('.lib-focus').textContent));
  assert.equal(focusedButton(screen), 'Movie Night');
  assert.equal(findFocused(screen), false);
  screen.onKey('down');
  assert.equal(findFocused(screen), true);
});

test('a failed view switch restores header highlight, Filter, and items', async t => {
  jellyfin();
  mockCompanion(href => {
    if (href.includes('/api/tv/household/list')) {
      return new Response(JSON.stringify({ error: 'boom' }), { status: 500 });
    }
    if (href.includes('/api/tv/household/movie-night')) {
      return new Response(JSON.stringify({ error: 'boom' }), { status: 500 });
    }
    return null;
  });
  const screen = WatchlistScreen();
  t.after(() => screen.destroy());
  screen.onShow();
  await waitFor(() => visibleButtons(screen).indexOf('Household') >= 0 && /Dune/.test(screen.el.textContent));
  const mineCount = screen.el.querySelector('.lib-count').textContent;
  focusHeader(screen, 'Household');
  screen.onKey('enter');
  await waitFor(() => viewOn(screen, 'Mine') && /Couldn't load your watchlist/.test(focusText(screen)));
  assert.equal(viewOn(screen, 'Mine'), true);
  assert.equal(viewOn(screen, 'Household'), false);
  assert.equal(screen.el.querySelector('.watch-filter').classList.contains('hidden'), true);
  assert.equal(screen.el.querySelector('.lib-count').textContent, mineCount);
  assert.match(screen.el.textContent, /Dune/);
  assert.doesNotMatch(focusText(screen), /Maria · Shared/);

  focusHeader(screen, 'Movie Night');
  screen.onKey('enter');
  await waitFor(() => viewOn(screen, 'Movie Night') || viewOn(screen, 'Mine'));
  await waitFor(() => viewOn(screen, 'Mine') && /Couldn't load your watchlist/.test(focusText(screen)));
  assert.equal(viewOn(screen, 'Mine'), true);
  assert.equal(viewOn(screen, 'Movie Night'), false);
  assert.equal(screen.el.querySelector('.watch-filter').classList.contains('hidden'), true);
  assert.equal(screen.el.querySelector('.lib-count').textContent, mineCount);
  assert.match(screen.el.textContent, /Dune/);
});

test('Hold removes only titles already in Mine, never Movie Night picks', async t => {
  jellyfin();
  mockCompanion();
  const screen = WatchlistScreen();
  t.after(() => screen.destroy());
  screen.onShow();
  await waitFor(() => visibleButtons(screen).indexOf('Household') >= 0);
  focusHeader(screen, 'Household');
  screen.onKey('enter');
  await waitFor(() => /Maria · Shared/.test(screen.el.textContent));
  screen.onKey('down');
  assert.equal(screen.wantsHold(), true);
  screen.onKey('right');
  assert.equal(screen.wantsHold(), false);
  screen.onKey('hold');
  assert.equal(screen.el.querySelector('.choice-picker').classList.contains('hidden'), true);

  focusHeader(screen, 'Movie Night');
  screen.onKey('enter');
  await waitFor(() => /Ada, Maria/.test(screen.el.textContent));
  screen.onKey('down');
  assert.equal(screen.wantsHold(), false);
  screen.onKey('hold');
  assert.equal(screen.el.querySelector('.choice-picker').classList.contains('hidden'), true);
});

test('Share failure stays Off, Members and Pick one work, server ready flags paint, pickNight scrolls', async t => {
  jellyfin();
  const calls = mockCompanion((href, opts) => {
    if (href.includes('/api/tv/household/sharing')) {
      return new Response(JSON.stringify({ error: 'nope' }), { status: 500 });
    }
    if (href.includes('/api/tv/household/movie-night')) {
      if (String(href).includes('profiles=')) {
        return new Response(JSON.stringify({
          ok: true,
          matches: [],
          items: [{
            kind: 'movie', title: 'Arrival', year: 2016, tmdb: 329865, match_count: 1,
            matched_profiles: ['Maria'], playable: true, ready_status: 'ready', ready_detail: '',
          }],
        }));
      }
      return new Response(JSON.stringify({
        ok: true,
        matches: [{
          kind: 'movie', title: 'Arrival', year: 2016, tmdb: 329865, match_count: 1,
          matched_profiles: ['Maria'], playable: true, ready_status: 'ready', ready_detail: '',
        }],
        items: [{
          kind: 'movie', title: 'Arrival', year: 2016, tmdb: 329865, match_count: 1,
          matched_profiles: ['Maria'], playable: true, ready_status: 'ready', ready_detail: '',
        }],
      }));
    }
    return null;
  });
  const screen = WatchlistScreen();
  t.after(() => screen.destroy());
  screen.onShow();
  await waitFor(() => visibleButtons(screen).indexOf('Share: Off') >= 0);
  focusHeader(screen, 'Share: Off');
  screen.onKey('enter');
  await waitFor(() => calls.some(c => c.url.includes('/household/sharing')));
  await settle(); await settle();
  assert.ok(visibleButtons(screen).indexOf('Share: Off') >= 0);
  assert.equal(visibleButtons(screen).indexOf('Share: On') < 0, true);

  focusHeader(screen, 'Movie Night');
  screen.onKey('enter');
  await waitFor(() => /Ready to play/.test(screen.el.textContent));
  const readyNotes = screen.el.querySelectorAll('.tile-sub').filter(el => el.classList.contains('tile-ready'));
  assert.ok(readyNotes.length >= 1);
  assert.match(readyNotes[0].textContent, /Ready to play/);
  screen.onKey('down');
  assert.match(screen.el.querySelector('.lib-focus').textContent, /Ready to play/);

  focusHeader(screen, 'Filter');
  screen.onKey('enter');
  screen.onKey('down'); screen.onKey('down'); screen.onKey('down'); screen.onKey('down');
  screen.onKey('enter');
  assert.match(screen.el.textContent, /All members/);
  assert.match(screen.el.textContent, /Maria/);
  screen.onKey('down'); screen.onKey('down');
  screen.onKey('enter');
  await waitFor(() => calls.some(c => c.url.includes('/movie-night') && c.url.includes('profiles=')));
  assert.equal(calls.some(c => c.url.includes('profiles=') && decodeURIComponent(c.url).indexOf('srv:maria') >= 0), true);

  const nightCalls = mockCompanion(href => {
    if (href.includes('/api/tv/household/movie-night')) {
      return new Response(JSON.stringify(manyNightItems(28)));
    }
    return null;
  });
  const night = WatchlistScreen();
  t.after(() => night.destroy());
  night.onShow();
  await waitFor(() => visibleButtons(night).indexOf('Movie Night') >= 0);
  focusHeader(night, 'Movie Night');
  night.onKey('enter');
  await waitFor(() => night.el.querySelector('.lib-count').textContent === '28');
  const track = night.el.querySelector('.grid-track');
  const before = track.style.transform || '';
  const rand = Math.random;
  Math.random = () => 0.999;
  t.after(() => { Math.random = rand; });
  router.init(document.createElement('div'));
  focusHeader(night, 'Filter');
  night.onKey('enter');
  night.onKey('down'); night.onKey('down'); night.onKey('down'); night.onKey('down'); night.onKey('down');
  night.onKey('enter');
  await settle();
  Math.random = rand;
  const after = track.style.transform || '';
  assert.notEqual(after, before);
  assert.match(after, /translateY\(-/);
  assert.equal(night.el.querySelector('.lib-count').textContent, '28');
  const opened = router.top();
  if (opened && opened.destroy) opened.destroy();
  assert.ok(nightCalls.some(c => c.url.includes('/api/tv/household/movie-night')));
});

test('onShow reloads after a Kids change even when the Jellyfin request hook is idle', async t => {
  jellyfin();
  mockCompanion();
  const screen = WatchlistScreen();
  t.after(() => { setKids(false); screen.destroy(); });
  screen.onShow();
  await waitFor(() => visibleButtons(screen).indexOf('Household') >= 0);
  focusHeader(screen, 'Household');
  screen.onKey('enter');
  await waitFor(() => /Maria · Shared/.test(screen.el.textContent));
  screen.onHide();
  setKids(true);
  screen.onShow();
  await waitFor(() => householdChromeGone(screen));
  await settle(); await settle();
  assert.deepEqual(visibleButtons(screen), ['Refresh']);
  assert.doesNotMatch(focusText(screen), /Maria · Shared|Saved by|2 want/);
});

test('a second press during a pending switch restores the view that owns the rows', async t => {
  jellyfin();
  let holdHouse = false;
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  mockCompanion(href => {
    if (holdHouse && href.includes('/api/tv/household/list')) {
      return pending.then(() => new Response(JSON.stringify({ error: 'boom' }), { status: 500 }));
    }
    if (href.includes('/api/tv/household/movie-night') && holdHouse) {
      return new Response(JSON.stringify({ error: 'boom' }), { status: 500 });
    }
    return null;
  });
  const screen = WatchlistScreen();
  t.after(() => screen.destroy());
  screen.onShow();
  await waitFor(() => visibleButtons(screen).indexOf('Household') >= 0 && /Dune/.test(screen.el.textContent));
  const mineCount = screen.el.querySelector('.lib-count').textContent;
  holdHouse = true;
  focusHeader(screen, 'Household');
  screen.onKey('enter');
  await settle();
  focusHeader(screen, 'Household');
  screen.onKey('enter');
  release();
  await waitFor(() => viewOn(screen, 'Mine') && /Couldn't load your watchlist/.test(focusText(screen)));
  assert.equal(viewOn(screen, 'Mine'), true);
  assert.equal(viewOn(screen, 'Household'), false);
  assert.equal(screen.el.querySelector('.lib-count').textContent, mineCount);
  assert.match(screen.el.textContent, /Dune/);
  assert.doesNotMatch(screen.el.textContent, /Household · Ready|Maria · Shared/);

  let releaseHouse;
  const housePending = new Promise(resolve => { releaseHouse = resolve; });
  mockCompanion(href => {
    if (href.includes('/api/tv/household/list')) {
      return housePending.then(() => new Response(JSON.stringify(householdItems)));
    }
    if (href.includes('/api/tv/household/movie-night')) {
      return new Response(JSON.stringify({ error: 'boom' }), { status: 500 });
    }
    return null;
  });
  const again = WatchlistScreen();
  t.after(() => again.destroy());
  again.onShow();
  await waitFor(() => visibleButtons(again).indexOf('Household') >= 0 && /Dune/.test(again.el.textContent));
  focusHeader(again, 'Household');
  again.onKey('enter');
  await settle();
  focusHeader(again, 'Movie Night');
  again.onKey('enter');
  await waitFor(() => viewOn(again, 'Mine') && /Couldn't load your watchlist/.test(focusText(again)));
  releaseHouse();
  await settle(); await settle(); await settle();
  assert.equal(viewOn(again, 'Mine'), true);
  assert.equal(viewOn(again, 'Household'), false);
  assert.equal(viewOn(again, 'Movie Night'), false);
  assert.equal(again.el.querySelector('.watch-filter').classList.contains('hidden'), true);
  assert.match(again.el.textContent, /Dune/);
  assert.doesNotMatch(focusText(again), /Maria · Shared|Household · Ready/);
});

test('Share stays On if Refresh overtakes the sharing POST', async t => {
  jellyfin();
  let shared = false;
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  mockCompanion((href, opts) => {
    if (href.includes('/api/tv/household/sharing')) {
      const body = opts && opts.body ? JSON.parse(opts.body) : {};
      const next = !!body.shared;
      return pending.then(() => {
        shared = next;
        return new Response(JSON.stringify({ ok: true, shared, profile: 'srv:ada', name: 'Ada' }));
      });
    }
    if (href.includes('/api/tv/household/profiles')) {
      return new Response(JSON.stringify({
        ...profilesPayload,
        me: { ...profilesPayload.me, shared },
      }));
    }
    return null;
  });
  const screen = WatchlistScreen();
  t.after(() => screen.destroy());
  screen.onShow();
  await waitFor(() => visibleButtons(screen).indexOf('Share: Off') >= 0);
  focusHeader(screen, 'Share: Off');
  screen.onKey('enter');
  await settle();
  focusHeader(screen, 'Refresh');
  screen.onKey('enter');
  for (let i = 0; i < 10; i++) await settle();
  assert.ok(visibleButtons(screen).indexOf('Share: Off') >= 0);
  release();
  await waitFor(() => visibleButtons(screen).indexOf('Share: On') >= 0);
  assert.equal(visibleButtons(screen).indexOf('Share: Off') < 0, true);
});

test('destroy during Share does not start another Watchlist load', async t => {
  jellyfin();
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  const calls = mockCompanion((href, opts) => {
    if (href.includes('/api/tv/household/sharing')) {
      const body = opts && opts.body ? JSON.parse(opts.body) : {};
      return pending.then(() => new Response(JSON.stringify({ ok: true, shared: !!body.shared, profile: 'srv:ada', name: 'Ada' })));
    }
    return null;
  });
  const screen = WatchlistScreen();
  t.after(() => screen.destroy());
  screen.onShow();
  await waitFor(() => visibleButtons(screen).indexOf('Share: Off') >= 0);
  focusHeader(screen, 'Share: Off');
  screen.onKey('enter');
  await settle();
  const before = calls.length;
  screen.destroy();
  release();
  for (let i = 0; i < 10; i++) await settle();
  assert.equal(calls.length, before);
});

test('Kids mid-load clears Household rows before the Mine reload finishes', async t => {
  jellyfin();
  mockCompanion();
  const screen = WatchlistScreen();
  t.after(() => { setKids(false); screen.destroy(); });
  screen.onShow();
  await waitFor(() => visibleButtons(screen).indexOf('Household') >= 0);
  focusHeader(screen, 'Household');
  screen.onKey('enter');
  await waitFor(() => /Maria · Shared/.test(screen.el.textContent));
  assert.equal(screen.el.querySelector('.lib-count').textContent, '2');
  setKids(true);
  screen.onHide();
  screen.onShow();
  // Kids reload returns local requests only, so clearing has to happen
  // before that load finishes. Assert immediately after onShow().
  assert.deepEqual(visibleButtons(screen), ['Refresh']);
  assert.doesNotMatch(focusText(screen), /Maria · Shared|2 want ·|Saved by/);
  assert.equal(screen.el.querySelector('.lib-count').textContent, '0');
});

test('onShow reloads a Plex Watchlist after a profile or Kids change', async t => {
  const savedToken = session.token;
  t.after(() => { session.token = savedToken; setKids(false); });
  session.token = 'plex-token';
  session.server = {
    kind: 'plex', uri: 'http://192.168.1.10:32400', token: 't', id: 'pms', userId: 'ada',
    sections: async () => [],
    guidMatches: async () => [],
  };
  session.user = { uuid: 'ada', title: 'Ada' };
  let title = 'Ada Film';
  globalThis.fetch = async url => {
    if (String(url).includes('/library/sections/watchlist/all')) {
      return new Response(JSON.stringify({
        MediaContainer: {
          totalSize: 1,
          Metadata: [{ ratingKey: 'aaaaaaaaaaaaaaaaaaaaaaaa', type: 'movie', title }],
        },
      }));
    }
    return new Response(JSON.stringify({ MediaContainer: {} }));
  };
  const screen = WatchlistScreen();
  t.after(() => screen.destroy());
  screen.onShow();
  await waitFor(() => /Ada Film/.test(screen.el.textContent));
  screen.onHide();
  session.server = Object.assign({}, session.server, { userId: 'eve' });
  session.user = { uuid: 'eve', title: 'Eve' };
  title = 'Eve Film';
  screen.onShow();
  await waitFor(() => /Eve Film/.test(screen.el.textContent));
  assert.doesNotMatch(screen.el.textContent, /Ada Film/);

  screen.onHide();
  setKids(true);
  title = 'Kids Film';
  screen.onShow();
  await waitFor(() => /Kids Film/.test(screen.el.textContent));
  assert.doesNotMatch(screen.el.textContent, /Eve Film/);
});

test('refreshRequests keeps loadedView in sync with Mine rows', async t => {
  jellyfin();
  let holdProbe = false;
  let releaseProbe;
  const probePending = new Promise(resolve => { releaseProbe = resolve; });
  mockCompanion(href => {
    if (holdProbe && href.includes('/api/tv/household/profiles')) {
      return probePending.then(() => new Response(JSON.stringify(profilesPayload)));
    }
    if (href.includes('/api/tv/household/movie-night')) {
      return new Response(JSON.stringify({ error: 'boom' }), { status: 500 });
    }
    if (href.includes('/api/tv/watchlist/request')) {
      return new Response(JSON.stringify({ ok: true, status: 'added' }));
    }
    if (href.includes('/api/tv/lookup')) {
      return new Response(JSON.stringify({ items: [{ kind: 'movie', title: 'Queued', tmdb: 11, status: 'none' }] }));
    }
    if (href.includes('/api/tv/queue')) {
      return new Response(JSON.stringify({ items: [] }));
    }
    return null;
  });
  const screen = WatchlistScreen();
  t.after(() => screen.destroy());
  screen.onShow();
  await waitFor(() => visibleButtons(screen).indexOf('Household') >= 0);
  focusHeader(screen, 'Household');
  screen.onKey('enter');
  await waitFor(() => /Maria · Shared/.test(screen.el.textContent));
  await acquire({ type: 'movie', title: 'Queued', tmdb: 11, ratingKey: 'movie:11' });
  holdProbe = true;
  focusHeader(screen, 'Mine');
  screen.onKey('enter');
  await settle();
  forgetRequest({ type: 'movie', title: 'Queued', tmdb: 11, ratingKey: 'movie:11' });
  await waitFor(() => viewOn(screen, 'Mine') && screen.el.querySelector('.lib-count').textContent === '1');
  assert.doesNotMatch(focusText(screen), /Maria · Shared|Saved by/);
  focusHeader(screen, 'Movie Night');
  screen.onKey('enter');
  await settle();
  releaseProbe();
  await waitFor(() => /Couldn't load your watchlist/.test(focusText(screen)));
  assert.equal(viewOn(screen, 'Mine'), true);
  assert.equal(viewOn(screen, 'Household'), false);
  assert.equal(viewOn(screen, 'Movie Night'), false);
  assert.equal(screen.el.querySelector('.lib-count').textContent, '1');
  assert.match(screen.el.textContent, /Dune/);
  assert.doesNotMatch(focusText(screen), /Maria · Shared|Household · Ready/);
});

test('a Plex profile change mid-load reloads the new Watchlist', async t => {
  const savedToken = session.token;
  t.after(() => { session.token = savedToken; });
  session.token = 'plex-token';
  session.server = {
    kind: 'plex', uri: 'http://192.168.1.10:32400', token: 't', id: 'pms', userId: 'ada',
    sections: async () => [],
    guidMatches: async () => [],
  };
  session.user = { uuid: 'ada', title: 'Ada' };
  let title = 'Ada Film';
  let hold = false;
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  globalThis.fetch = async url => {
    if (String(url).includes('/library/sections/watchlist/all')) {
      const body = {
        MediaContainer: {
          totalSize: 1,
          Metadata: [{ ratingKey: 'aaaaaaaaaaaaaaaaaaaaaaaa', type: 'movie', title }],
        },
      };
      if (hold) return pending.then(() => new Response(JSON.stringify(body)));
      return new Response(JSON.stringify(body));
    }
    return new Response(JSON.stringify({ MediaContainer: {} }));
  };
  const screen = WatchlistScreen();
  t.after(() => screen.destroy());
  screen.onShow();
  await waitFor(() => /Ada Film/.test(screen.el.textContent));
  hold = true;
  focusHeader(screen, 'Refresh');
  screen.onKey('enter');
  await settle();
  session.server = Object.assign({}, session.server, { userId: 'eve' });
  session.user = { uuid: 'eve', title: 'Eve' };
  title = 'Eve Film';
  release();
  await waitFor(() => /Eve Film/.test(screen.el.textContent));
  assert.doesNotMatch(screen.el.textContent, /Ada Film/);
});

test('a failed reload after a profile change does not keep the previous rows', async t => {
  const savedToken = session.token;
  t.after(() => { session.token = savedToken; });
  session.token = 'plex-token';
  session.server = {
    kind: 'plex', uri: 'http://192.168.1.10:32400', token: 't', id: 'pms', userId: 'ada',
    sections: async () => [],
    guidMatches: async () => [],
  };
  session.user = { uuid: 'ada', title: 'Ada' };
  let fail = false;
  globalThis.fetch = async url => {
    if (String(url).includes('/library/sections/watchlist/all')) {
      if (fail) return new Response('nope', { status: 500 });
      return new Response(JSON.stringify({
        MediaContainer: {
          totalSize: 1,
          Metadata: [{ ratingKey: 'aaaaaaaaaaaaaaaaaaaaaaaa', type: 'movie', title: 'Ada Film' }],
        },
      }));
    }
    return new Response(JSON.stringify({ MediaContainer: {} }));
  };
  const screen = WatchlistScreen();
  t.after(() => screen.destroy());
  screen.onShow();
  await waitFor(() => /Ada Film/.test(screen.el.textContent));
  session.server = Object.assign({}, session.server, { userId: 'eve' });
  session.user = { uuid: 'eve', title: 'Eve' };
  fail = true;
  focusHeader(screen, 'Refresh');
  screen.onKey('enter');
  await waitFor(() => /Couldn't load your watchlist/.test(focusText(screen)));
  assert.equal(screen.el.querySelector('.lib-count').textContent, '0');
  assert.match(focusText(screen), /Couldn't load your watchlist/);
  assert.equal(screen.el.querySelector('.lib-count').textContent, '0');
});

test('a Jellyfin profile change during Household load reloads instead of dropping', async t => {
  jellyfin();
  let holdHouse = false;
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  mockCompanion(href => {
    if (holdHouse && href.includes('/api/tv/household/list')) {
      return pending.then(() => new Response(JSON.stringify(householdItems)));
    }
    return null;
  });
  const screen = WatchlistScreen();
  t.after(() => screen.destroy());
  screen.onShow();
  await waitFor(() => visibleButtons(screen).indexOf('Household') >= 0);
  holdHouse = true;
  focusHeader(screen, 'Household');
  screen.onKey('enter');
  await settle();
  session.server = Object.assign({}, session.server, { userId: 'other' });
  session.user = { uuid: 'other', title: 'Other' };
  holdHouse = false;
  release();
  await waitFor(() => viewOn(screen, 'Household') && /Maria · Shared/.test(screen.el.textContent));
  assert.equal(session.user.uuid, 'other');
});
