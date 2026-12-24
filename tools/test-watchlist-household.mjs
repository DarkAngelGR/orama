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
const watchlist = await import('../app/js/plex/watchlist.js');
const {
  WatchlistScreen, householdNote, householdDetail, movieNightNote, movieNightDetail, orderMovieNight,
} = await import('../app/js/screens/watchlist.js');

const originalFetch = globalThis.fetch;
afterEach(() => {
  localStorage.clear();
  session.server = null;
  session.user = null;
  globalThis.fetch = originalFetch;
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
  assert.match(movieNightDetail({
    title: 'Dune', year: 2021, status: 'ready',
    wl: { matched_profiles: ['Ada', 'Maria'], ready_detail: 'Greek ready' },
  }), /Ada, Maria · Greek ready/);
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
  release();
  await settle(); await settle(); await settle();
  assert.doesNotMatch(screen.el.textContent, /Maria · Shared/);
});
