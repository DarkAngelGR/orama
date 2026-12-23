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
globalThis.Image = class {
  set src(v) { this._src = v; if (this.onload) this.onload(); }
  get src() { return this._src; }
  decode() { return Promise.resolve(); }
};
globalThis.MutationObserver = class { observe = noop; disconnect = noop; };
globalThis.localStorage = new Map();
localStorage.getItem = key => localStorage.get(key) ?? null;
localStorage.setItem = (key, value) => localStorage.set(key, value);
localStorage.removeItem = key => localStorage.delete(key);

const { session } = await import('../app/js/session.js');
const { set } = await import('../app/js/util/store.js');
const { setManualUrl } = await import('../app/js/plex/watchlist.js');
const { JellyfinServer } = await import('../app/js/plex/jellyfin.js');
const { Server } = await import('../app/js/plex/server.js');
const discover = await import('../app/js/plex/discover.js');
const { PersonScreen, pickAlsoAppears, ownedIndex, isOwned, ratingsVerified } = await import('../app/js/screens/person.js');

const originalFetch = globalThis.fetch;
afterEach(() => {
  localStorage.clear();
  session.server = null;
  session.user = null;
  session.token = null;
  session.accountToken = null;
  globalThis.fetch = originalFetch;
});
const settle = () => new Promise(resolve => setImmediate(resolve));
const movie = (title, extra) => ({ ratingKey: title, type: 'movie', title, year: 2010, ...extra });

test('dedupes Also appears in by external ids, else title and year', () => {
  const owned = ownedIndex([
    movie('Owned Film', { year: 1999, Guid: [{ id: 'tmdb://11' }, { id: 'plex://movie/aaaaaaaaaaaaaaaaaaaaaaaa' }] }),
    movie('Same Name', { year: 2001 }),
  ]);
  assert.equal(isOwned(movie('Other', { tmdb: 11, type: 'movie' }), owned), true);
  assert.equal(isOwned({ ratingKey: 'aaaaaaaaaaaaaaaaaaaaaaaa', type: 'movie', title: 'Owned Film', year: 1999 }, owned), true);
  assert.equal(isOwned({ type: 'movie', title: 'Same Name', year: 2001 }, owned), true);
  assert.equal(isOwned({ type: 'movie', title: 'Same Name', year: 2002 }, owned), false);
  const also = pickAlsoAppears([
    movie('Owned Film', { year: 1999, tmdb: 11 }),
    movie('New Hit', { year: 2024, tmdb: 22 }),
    movie('Older Miss', { year: 1980, tmdb: 33 }),
    movie('New Hit', { year: 2024, tmdb: 22 }),
  ], owned, 24);
  assert.deepEqual(also.map(x => x.title), ['New Hit', 'Older Miss']);
});

test('Kids mode treats missing ratings as unverified', () => {
  assert.equal(ratingsVerified([{ contentRating: 'PG' }, { contentRating: 'G' }]), true);
  assert.equal(ratingsVerified([{ contentRating: 'PG' }, { title: 'No rating' }]), false);
  assert.equal(ratingsVerified([]), false);
});

test('Discover person parsers follow Plezy shapes', async () => {
  session.token = 'tok';
  session.accountToken = 'acct';
  const seen = [];
  globalThis.fetch = async (url) => {
    seen.push(String(url));
    if (String(url).indexOf('/credits') >= 0) {
      return Response.json({
        MediaContainer: {
          CreditGroup: [{
            title: 'Actor', type: 'actor',
            Credit: [
              { role: 'Woody', Metadata: { ratingKey: 'bbbbbbbbbbbbbbbbbbbbbbbb', type: 'movie', title: 'Toy Story', year: 1995, thumb: 'https://image.tmdb.org/p.jpg' } },
              { role: 'Self', Metadata: [{ ratingKey: 'cccccccccccccccccccccccc', type: 'show', title: 'Talk', year: 2020 }] },
            ],
          }],
        },
      });
    }
    return Response.json({
      MediaContainer: {
        Metadata: [{ summary: 'A bio', bornAt: '1955-01-01', birthPlace: 'Ohio', tag: 'Ada' }],
      },
    });
  };
  const info = await discover.person('dddddddddddddddddddddddd');
  assert.equal(info.summary, 'A bio');
  assert.equal(info.bornAt, '1955-01-01');
  assert.equal(info.birthPlace, 'Ohio');
  const credits = await discover.personCredits('dddddddddddddddddddddddd');
  assert.equal(credits.length, 2);
  assert.equal(credits[0].title, 'Toy Story');
  assert.equal(credits[0].catalog, true);
  assert.equal(credits[1].type, 'show');
  assert.ok(seen[0].indexOf('/library/people/dddddddddddddddddddddddd') >= 0);
  assert.equal(await discover.person('123'), null);
});

test('Person page keeps library rows when extras fail', async t => {
  const server = new JellyfinServer({ id: 'media', userId: 'viewer', uri: 'http://jf', token: 't' });
  session.server = server;
  session.user = { uuid: 'viewer' };
  server.sections = async () => [{ key: 'lib-m', title: 'Movies', type: 'movie' }];
  server.get = async () => ({ Metadata: [movie('Local Film', { year: 2018 })] });
  server.req = async () => { throw new Error('no person'); };
  setManualUrl('');
  const screen = PersonScreen({ title: 'Ana Ferreira', filter: 'person=pa', summary: '' });
  t.after(() => screen.destroy());
  await settle();
  await settle();
  assert.match(screen.el.textContent, /Local Film|1 title on your server|Movies/);
  assert.doesNotMatch(screen.el.textContent, /Also appears in/);
});

test('Jellyfin person uses Orama Server credits and still shows library titles', async t => {
  const server = new JellyfinServer({ id: 'media', userId: 'viewer', uri: 'http://jf', token: 't' });
  session.server = server;
  session.user = { uuid: 'viewer' };
  server.sections = async () => [{ key: 'lib-m', title: 'Movies', type: 'movie' }];
  server.get = async () => ({ Metadata: [movie('Local Film', { year: 2018, Guid: [{ id: 'tmdb://11' }] })] });
  server.req = async (path) => {
    if (String(path).indexOf('/Persons/') === 0) return { Overview: 'From Jellyfin' };
    if (String(path).indexOf('/Items/pa') >= 0) {
      return {
        Overview: 'From Jellyfin', PremiereDate: '1970-02-03T00:00:00.0000000Z',
        ProductionLocations: ['London'], ProviderIds: { Tmdb: '55' },
      };
    }
    return {};
  };
  setManualUrl('http://orama.test');
  globalThis.fetch = async (url) => {
    assert.match(String(url), /\/api\/tv\/person\?tmdb=55/);
    return Response.json({
      name: 'Ana Ferreira', biography: 'Longer bio from TMDB', birthday: '1970-02-03',
      deathday: '', birthplace: 'London', tmdb: 55,
      credits: [
        { kind: 'movie', title: 'Local Film', year: 2018, tmdb: 11, poster: '' },
        { kind: 'movie', title: 'Elsewhere', year: 2022, tmdb: 77, poster: 'https://image.tmdb.org/p.jpg' },
      ],
    });
  };
  const screen = PersonScreen({ title: 'Ana Ferreira', filter: 'person=pa', id: 'pa' });
  t.after(() => screen.destroy());
  await settle(); await settle(); await settle(); await settle();
  assert.match(screen.el.textContent, /1 title on your server/);
  assert.match(screen.el.textContent, /Born Feb 3, 1970/);
  assert.match(screen.el.textContent, /London/);
  assert.match(screen.el.textContent, /Also appears in/);
  assert.match(screen.el.textContent, /Elsewhere/);
  const also = screen.el.querySelectorAll('.row-title').map(el => el.textContent);
  assert.ok(also.indexOf('Also appears in') >= 0);
  assert.ok(also.indexOf('Movies') >= 0);
});

test('Plex person reads Discover bio and hides Also appears in when extras fail', async t => {
  const server = new Server({ id: 'pms', uri: 'http://plex', token: 't' });
  session.server = server;
  session.token = 'tok';
  session.accountToken = 'acct';
  session.user = { uuid: 'viewer' };
  server.sections = async () => [{ key: '1', title: 'Movies', type: 'movie' }];
  server.get = async (path) => {
    if (String(path).indexOf('/library/people/') === 0) return { Directory: [{ tagKey: 'eeeeeeeeeeeeeeeeeeeeeeee' }] };
    return { Metadata: [movie('Local Film', { year: 2018, guid: 'plex://movie/ffffffffffffffffffffffff' })] };
  };
  globalThis.fetch = async (url) => {
    if (String(url).indexOf('discover.provider.plex.tv') >= 0) throw new Error('discover down');
    return Response.json({});
  };
  const screen = PersonScreen({
    title: 'Ada', filter: 'actor=9', id: 9, tagKey: 'eeeeeeeeeeeeeeeeeeeeeeee',
  });
  t.after(() => screen.destroy());
  await settle(); await settle(); await settle();
  assert.match(screen.el.textContent, /1 title on your server/);
  assert.doesNotMatch(screen.el.textContent, /Also appears in/);
});

test('Kids mode hides Also appears in when ratings cannot be verified', async t => {
  set('kids', { on: true, level: 'pg', libraries: [] });
  const server = new JellyfinServer({ id: 'media', userId: 'viewer', uri: 'http://jf', token: 't' });
  session.server = server;
  session.user = { uuid: 'viewer' };
  server.sections = async () => [{ key: 'lib-m', title: 'Movies', type: 'movie' }];
  server.get = async () => ({ Metadata: [movie('Kids Film', { year: 2018, contentRating: 'G' })] });
  server.req = async () => ({ Overview: 'Bio', ProviderIds: { Tmdb: '55' } });
  setManualUrl('http://orama.test');
  globalThis.fetch = async () => Response.json({
    biography: 'Bio', birthday: '', credits: [
      { kind: 'movie', title: 'Unrated Extra', year: 2022, tmdb: 77, certification: '' },
    ],
  });
  const screen = PersonScreen({ title: 'Ana', filter: 'person=pa', id: 'pa' });
  t.after(() => screen.destroy());
  await settle(); await settle(); await settle(); await settle();
  assert.match(screen.el.textContent, /Kids Film|1 title on your server/);
  assert.doesNotMatch(screen.el.textContent, /Also appears in/);
  assert.doesNotMatch(screen.el.textContent, /Unrated Extra/);
});
