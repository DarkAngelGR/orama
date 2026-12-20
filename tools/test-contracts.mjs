import assert from 'node:assert/strict';
import { test } from 'node:test';

function makeClassList(el) {
  const set = new Set();
  return {
    add(...names) { names.forEach(n => set.add(n)); el._syncClass(); },
    remove(...names) { names.forEach(n => set.delete(n)); el._syncClass(); },
    toggle(name, force) {
      const on = force === undefined ? !set.has(name) : !!force;
      if (on) set.add(name);
      else set.delete(name);
      el._syncClass();
      return on;
    },
    contains(name) { return set.has(name); },
    _set: set,
  };
}

function makeEl(tag = 'div') {
  const el = {
    tagName: tag.toUpperCase(),
    children: [],
    parentNode: null,
    style: {},
    _className: '',
    _text: '',
    _innerHTML: '',
    _syncClass() { this._className = Array.from(this.classList._set).join(' '); },
    get className() { return this._className; },
    set className(v) {
      this.classList._set.clear();
      String(v || '').split(/\s+/).filter(Boolean).forEach(c => this.classList._set.add(c));
      this._className = String(v || '');
    },
    get textContent() { return this._text; },
    set textContent(v) { this._text = String(v == null ? '' : v); },
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) {
      this._innerHTML = String(v == null ? '' : v);
      if (this._innerHTML === '') this.children = [];
    },
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === rootDoc.body) return true;
        cur = cur.parentNode;
      }
      return false;
    },
    appendChild(child) {
      if (child.parentNode) {
        const idx = child.parentNode.children.indexOf(child);
        if (idx >= 0) child.parentNode.children.splice(idx, 1);
      }
      child.parentNode = this;
      this.children.push(child);
      return child;
    },
    removeChild(child) {
      const idx = this.children.indexOf(child);
      if (idx >= 0) this.children.splice(idx, 1);
      child.parentNode = null;
      return child;
    },
    remove() {
      if (this.parentNode) this.parentNode.removeChild(this);
    },
    setAttribute() {},
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
    querySelectorAll(sel) {
      const classes = sel.split('.').filter(Boolean);
      const out = [];
      function walk(node) {
        for (const c of node.children) {
          if (classes.every(cls => c.classList.contains(cls))) out.push(c);
          walk(c);
        }
      }
      walk(this);
      return out;
    },
  };
  el.classList = makeClassList(el);
  return el;
}

const noop = () => {};
const rootDoc = {
  documentElement: makeEl('html'),
  body: makeEl('body'),
  activeElement: null,
  addEventListener: noop,
  removeEventListener: noop,
  createElement: tag => makeEl(tag),
  getElementById: () => null,
  querySelectorAll: sel => rootDoc.body.querySelectorAll(sel),
};
globalThis.document = rootDoc;
globalThis.window = { addEventListener: noop, removeEventListener: noop };
const storageMap = new Map();
globalThis.localStorage = {
  getItem: k => storageMap.has(k) ? storageMap.get(k) : null,
  setItem: (k, v) => storageMap.set(k, String(v)),
  removeItem: k => storageMap.delete(k),
};
globalThis.requestAnimationFrame = () => 0;
globalThis.cancelAnimationFrame = noop;

const { Rail, mountCrumb } = await import('../app/js/ui/rail.js');
const { Picker, LetterPicker } = await import('../app/js/ui/picker.js');
const router = await import('../app/js/router.js');
const { HeroArt } = await import('../app/js/ui/backdrop.js');
const { Row } = await import('../app/js/ui/row.js');
const { migrateContinueWatching } = await import('../app/js/util/migrations.js');

test('mountCrumb formats origin and hides when empty', () => {
  const parent = makeEl('div');
  const crumb = mountCrumb(parent);
  assert.equal(crumb.el.classList.contains('crumb'), true);
  assert.equal(crumb.el.classList.contains('hidden'), true);

  crumb.set('Movies');
  assert.equal(crumb.el.textContent, '← Back · Movies');
  assert.equal(crumb.el.classList.contains('hidden'), false);

  crumb.set('← Back · Home');
  assert.equal(crumb.el.textContent, '← Back · Home');

  crumb.set('');
  assert.equal(crumb.el.classList.contains('hidden'), true);
});

test('Rail owns .rail-open, handles internal Libraries picker, and returns closed only on content focus restore', () => {
  const screenEl = makeEl('div');
  rootDoc.body.appendChild(screenEl);
  const activated = [];
  const rail = Rail(screenEl, {
    current: '1',
    onActivate: n => activated.push(n),
  });
  rail.setSections([
    { key: '1', title: 'Movies', type: 'movie' },
    { key: '2', title: 'Shows', type: 'show' },
  ]);

  assert.equal(rail.isOpen(), false);
  rail.openRail();
  assert.equal(rail.isOpen(), true);
  assert.equal(screenEl.classList.contains('rail-open'), true);

  // Open internal Libraries Picker; isOpen() stays true while picker is open.
  rail.openLibrariesPicker();
  assert.equal(rail.isOpen(), true);
  assert.equal(screenEl.classList.contains('picker-open'), true);

  // Back from picker restores focus to the rail (rail stays open, returns true, not 'closed').
  assert.equal(rail.onKey('back'), true);
  assert.equal(rail.isOpen(), true);
  assert.equal(screenEl.classList.contains('picker-open'), false);
  assert.equal(screenEl.classList.contains('rail-open'), true);

  // Reselecting the current section keeps rail open and does not activate.
  rail.openLibrariesPicker();
  assert.equal(rail.onKey('enter'), true);
  assert.equal(rail.isOpen(), true);
  assert.equal(activated.length, 0);

  // Picking a different section closes rail and calls onActivate({ id: 'section', section }).
  rail.openLibrariesPicker();
  rail.onKey('down');
  assert.equal(rail.onKey('enter'), true);
  assert.equal(rail.isOpen(), false);
  assert.equal(screenEl.classList.contains('rail-open'), false);
  assert.equal(activated.length, 1);
  assert.equal(activated[0].id, 'section');
  assert.equal(activated[0].section.key, '2');

  // Re-open rail and close with back -> returns 'closed' when content regains ownership.
  rail.openRail();
  assert.equal(rail.onKey('back'), 'closed');
  assert.equal(rail.isOpen(), false);
  assert.equal(screenEl.classList.contains('rail-open'), false);

  rail.destroy();
  screenEl.remove();
});

test('Top bar orders tabs Home · Libraries · Search · Watchlist · Settings · Server, shows active library name, status pill, and filters Watchlist/Server in Kids mode', async () => {
  const { setOn: setKids } = await import('../app/js/util/kids.js');
  const screenEl = makeEl('div');
  rootDoc.body.appendChild(screenEl);
  const activated = [];
  const rail = Rail(screenEl, {
    current: '1',
    onActivate: n => activated.push(n),
  });
  rail.setSections([
    { key: '1', title: 'Movies', type: 'movie' },
    { key: '2', title: 'Shows', type: 'show' },
  ]);

  const tabLabels = () => rail.el.querySelectorAll('.topbar-tab-label').map(e => e.textContent);
  assert.deepEqual(tabLabels(), ['Home', 'Movies', 'Search', 'Watchlist', 'Settings']);
  const libsTab = rail.el.querySelectorAll('.topbar-tab')[1];
  assert.equal(libsTab.classList.contains('cur'), true);
  assert.equal(libsTab.querySelector('.topbar-tab-caret').textContent, '▾');

  // Status pill shows when set and hides when cleared.
  const statusEl = rail.el.querySelector('.topbar-status');
  assert.equal(statusEl.classList.contains('hidden'), true);
  rail.setStatus('Scanning Movies · 42%');
  assert.equal(statusEl.classList.contains('hidden'), false);
  assert.equal(rail.el.querySelector('.topbar-status-text').textContent, 'Scanning Movies · 42%');
  rail.setStatus('');
  assert.equal(statusEl.classList.contains('hidden'), true);

  // Kids mode hides Watchlist and shows Kids chip in profile pill.
  setKids(true);
  assert.deepEqual(tabLabels(), ['Home', 'Movies', 'Search', 'Settings']);
  assert.equal(rail.el.querySelector('.topbar-kids').classList.contains('hidden'), false);
  setKids(false);
  assert.deepEqual(tabLabels(), ['Home', 'Movies', 'Search', 'Watchlist', 'Settings']);
  assert.equal(rail.el.querySelector('.topbar-kids').classList.contains('hidden'), true);

  // Navigating to the end reaches Profile pill and activates { id: 'profile' }.
  rail.openRail();
  for (let i = 0; i < 6; i++) rail.onKey('right');
  assert.equal(rail.el.querySelector('.topbar-profile').classList.contains('focus'), true);
  rail.onKey('enter');
  assert.equal(activated.length, 1);
  assert.equal(activated[0].id, 'profile');

  rail.destroy();
  screenEl.remove();
});

test('LetterPicker supports 6-column navigation, # bucket, and picker-open state', () => {
  const parent = makeEl('div');
  rootDoc.body.appendChild(parent);
  const lp = new LetterPicker(parent);
  assert.equal(lp.isOpen, false);

  const picked = [];
  let closed = 0;
  const entries = ['#', 'A', 'B', 'C', 'D', 'E', 'F', 'G'].map((title, i) => ({ title, start: i * 10 }));
  lp.open(entries, 'B', v => picked.push(v), () => { closed++; });

  assert.equal(lp.isOpen, true);
  assert.equal(parent.classList.contains('picker-open'), true);
  assert.equal(lp.index, 2); // 'B'

  // Down moves by 6 (2 + 6 = 8 out of 8 -> clamps to last row item index 7 = 'G').
  lp.onKey('down');
  assert.equal(lp.index, 7);
  lp.onKey('left');
  assert.equal(lp.index, 6); // 'F'
  lp.onKey('up');
  assert.equal(lp.index, 0); // '#'

  lp.onKey('enter');
  assert.equal(lp.isOpen, false);
  assert.equal(parent.classList.contains('picker-open'), false);
  assert.deepEqual(picked, [{ title: '#', start: 0 }]);
  assert.equal(closed, 0);

  lp.open(entries, 'A', v => picked.push(v), () => { closed++; });
  lp.onKey('back');
  assert.equal(lp.isOpen, false);
  assert.equal(closed, 1);

  parent.remove();
});

test('Picker supports mixed-height rows and scrolls 12 two-line rows so the last row stays visible', () => {
  const parent = makeEl('div');
  rootDoc.body.appendChild(parent);
  const picker = new Picker(parent);

  const parseY = t => {
    const m = /translateY\((-?\d+(?:\.\d+)?)px\)/.exec(String(t || ''));
    return m ? Number(m[1]) : 0;
  };

  // 12 two-line rows (96px each, total 1152px, viewport 836px).
  const twoLine = Array.from({ length: 12 }, (_, i) => ({
    label: 'Version ' + (i + 1),
    detail: '1080p · Direct Play',
    value: i,
    on: i === 0,
  }));
  picker.open('Versions', twoLine, () => {});
  for (let i = 0; i < 11; i++) picker.onKey('down');
  assert.equal(picker.index, 11);
  const lastTwoLineY = 11 * 96;
  const scroll12 = -parseY(picker.list.style.transform);
  assert.ok(lastTwoLineY - scroll12 >= 0, 'last row top must be inside viewport');
  assert.ok(lastTwoLineY + 92 - scroll12 <= 836, 'last row bottom must be inside 836px viewport');

  // Mixed single-line (76px) and two-line (96px) rows.
  const mixed = [
    { label: 'Auto', value: 'auto', on: true },
    { label: 'Original', detail: '4K HEVC', value: 'orig' },
    { label: 'English', value: 'en' },
    { label: 'Greek', detail: 'SRT · External', value: 'el' },
    { label: 'French', value: 'fr' },
    { label: 'German', detail: 'ASS · Forced', value: 'de' },
    { label: 'Spanish', value: 'es' },
    { label: 'Italian', value: 'it' },
    { label: 'Japanese', detail: 'TrueHD 7.1', value: 'ja' },
    { label: 'Korean', value: 'ko' },
    { label: 'Portuguese', detail: 'AAC 5.1', value: 'pt' },
  ];
  picker.open('Mixed', mixed, () => {});
  let y = 0;
  for (let i = 0; i < mixed.length; i++) {
    const rowH = mixed[i].detail ? 96 : 76;
    const bodyH = mixed[i].detail ? 92 : 72;
    const scroll = -parseY(picker.list.style.transform);
    assert.ok(y - scroll >= 0, `row ${i} top visible`);
    assert.ok(y + bodyH - scroll <= 836, `row ${i} bottom visible`);
    y += rowH;
    if (i < mixed.length - 1) picker.onKey('down');
  }

  picker.close();
  parent.remove();
});

test('Rail invalidates stale pushAsync destination when reselecting current tab or same library', async () => {
  const container = makeEl('div');
  rootDoc.body.appendChild(container);
  router.init(container, () => false);
  let railHome = null;
  let railLib = null;

  try {
    const home = { el: makeEl('div'), name: 'home', crumb: 'Home' };
    router.reset(home);

    // Case 1: on Home, trigger slow Search, then reselect Home in bar before Search resolves.
    let resolveSearch;
    const pendingSearch = new Promise(r => { resolveSearch = r; });
    let searchDestroyed = false;
    const searchPromise = router.pushAsync(
      () => pendingSearch,
      { destination: true },
    );

    railHome = Rail(home.el, { current: 'home', onActivate: () => {} });
    railHome.setSections([{ key: '1', title: 'Movies', type: 'movie' }]);
    railHome.openRail();
    assert.equal(railHome.onKey('enter'), 'closed'); // reselects Home

    resolveSearch({ el: makeEl('div'), name: 'search', destroy() { searchDestroyed = true; } });
    await searchPromise;
    assert.equal(searchDestroyed, true);
    assert.equal(router.top(), home);
    railHome.destroy();
    railHome = null;

    // Case 2: on Library Movies (section 1), trigger slow Search, then reselect Movies in Libraries picker.
    const movies = { el: makeEl('div'), name: 'library', sectionKey: '1', crumb: 'Movies' };
    router.setDestination(movies);

    let resolveSearch2;
    const pendingSearch2 = new Promise(r => { resolveSearch2 = r; });
    let search2Destroyed = false;
    const searchPromise2 = router.pushAsync(
      () => pendingSearch2,
      { destination: true },
    );

    railLib = Rail(movies.el, { current: '1', onActivate: () => {} });
    railLib.setSections([
      { key: '1', title: 'Movies', type: 'movie' },
      { key: '2', title: 'Shows', type: 'show' },
    ]);
    railLib.openRail();
    railLib.openLibrariesPicker();
    assert.equal(railLib.onKey('enter'), true); // reselects Movies (section 1)

    resolveSearch2({ el: makeEl('div'), name: 'search', destroy() { search2Destroyed = true; } });
    await searchPromise2;
    assert.equal(search2Destroyed, true);
    assert.equal(router.top(), movies);
  } finally {
    if (railHome) railHome.destroy();
    if (railLib) railLib.destroy();
    container.remove();
  }
});

test('router captures screen.from on push/pushAsync, keeps on replace, replaces single destination, and drops stale async loads', async () => {
  const container = makeEl('div');
  rootDoc.body.appendChild(container);
  router.init(container, () => false);

  const homeShows = [];
  const home = { el: makeEl('div'), name: 'home', crumb: 'Home', onShow: s => homeShows.push(s) };
  router.reset(home);
  assert.equal(home.from, '');
  assert.equal(homeShows.length, 1);

  const movies = { el: makeEl('div'), name: 'library', crumb: 'Movies' };
  router.setDestination(movies);
  assert.equal(movies.from, 'Home');
  assert.equal(router.top(), movies);

  const detail = { el: makeEl('div'), name: 'detail', crumb: 'Night Harbor' };
  router.push(detail);
  assert.equal(detail.from, 'Movies');

  const confirm1 = { el: makeEl('div'), name: 'confirm' };
  router.push(confirm1);
  assert.equal(confirm1.from, 'Night Harbor');

  const confirm2 = { el: makeEl('div'), name: 'confirm' };
  router.replace(confirm2);
  assert.equal(confirm2.from, 'Night Harbor');

  // Switching top-level destination destroys prior destination + pushed screens without revealing Home.
  const homeCountBefore = homeShows.length;
  let staleDestroyed = false;
  let resolveStale;
  const p = new Promise(r => { resolveStale = r; });
  const stalePromise = router.pushAsync(() => p, { destination: true });

  const settings = { el: makeEl('div'), name: 'settings', crumb: 'Settings' };
  router.setDestination(settings);
  assert.equal(homeShows.length, homeCountBefore);
  assert.equal(router.top(), settings);

  resolveStale({ el: makeEl('div'), name: 'search', destroy() { staleDestroyed = true; } });
  await stalePromise;
  assert.equal(staleDestroyed, true);
  assert.equal(router.top(), settings);

  // Back from top-level destination returns to Home.
  router.back();
  assert.equal(router.top(), home);
  assert.equal(homeShows.length, homeCountBefore + 1);

  container.remove();
});

test('HeroArt supports legacy class string and aperture mode with .clear()', async () => {
  const parent = makeEl('div');
  const originalObserver = globalThis.MutationObserver;
  globalThis.MutationObserver = class { observe() {} disconnect() {} };
  let decoded = 0;
  try {
    const legacy = new HeroArt(parent, 'hero-art home-art');
    assert.equal(legacy.el.classList.contains('hero-art'), true);
    assert.equal(legacy.el.classList.contains('home-art'), true);
    assert.equal(legacy.el.classList.contains('aperture'), false);

    const ap = new HeroArt(parent, { mode: 'aperture' });
    assert.equal(ap.el.classList.contains('hero-art'), true);
    assert.equal(ap.el.classList.contains('aperture'), true);
    ap.imgs.forEach(img => {
      img.decode = () => { decoded++; return Promise.resolve(); };
      img.removeAttribute = () => { img.src = ''; };
      img.hasAttribute = () => !!img.src;
    });

    ap.set('http://example/a.jpg');
    assert.equal(decoded, 0);
    ap.clear();
    await new Promise(r => setTimeout(r, 280));
    assert.equal(decoded, 0);
    ap.set('http://example/b.jpg');
    await new Promise(r => setTimeout(r, 280));
    assert.equal(decoded, 1);
    assert.equal(ap.imgs[ap.front].classList.contains('on'), true);
    ap.clear();
    assert.equal(ap.imgs.every(img => !img.src), true);
  } finally {
    globalThis.MutationObserver = originalObserver;
  }
});

test('Row supports explicit captionH alongside caption', () => {
  const rowDefault = new Row({ title: 'A', kind: 'poster', items: [], caption: true });
  const rowCustom = new Row({ title: 'B', kind: 'poster', items: [], caption: true, captionH: 74 });
  assert.equal(rowDefault.captionH, 64);
  assert.equal(rowCustom.captionH, 74);
  assert.equal(rowCustom.height - rowDefault.height, 10);
});

test('Continue Watching migration distinguishes fresh, signed-out, and explicit choices', () => {
  const original = globalThis.localStorage;
  const entries = new Map();
  globalThis.localStorage = {
    get length() { return entries.size; },
    key: i => Array.from(entries.keys())[i],
    getItem: key => entries.get(key),
    setItem: (key, value) => entries.set(key, value),
  };
  try {
    migrateContinueWatching();
    assert.equal(entries.get('ss.cwOpens'), '"play"');
    assert.equal(entries.get('ss.cwRedesignMigrated'), 'true');

    entries.clear();
    entries.set('ss.askProfile', 'true');
    migrateContinueWatching();
    assert.equal(entries.get('ss.cwOpens'), '"page"');
    assert.equal(entries.get('ss.cwRedesignMigrated'), 'true');

    ['play', 'page'].forEach(choice => {
      entries.clear();
      entries.set('ss.cwOpens', JSON.stringify(choice));
      migrateContinueWatching();
      assert.equal(entries.get('ss.cwOpens'), JSON.stringify(choice));
    });
  } finally {
    globalThis.localStorage = original;
  }
});
