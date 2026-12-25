// An actor: their photo and everything on your server they appear in, one row
// per library. Opened from a title's Cast row.
import { h, setText, setTransform, toggleClass } from '../util/dom.js';
import { useAmbience } from '../ui/backdrop.js';
import { Row } from '../ui/row.js';
import { Picker } from '../ui/picker.js';
import { session, isJellyfin } from '../session.js';
import { homeUsers } from '../plex/auth.js';
import * as store from '../util/store.js';
import { enabled as kidsOn, filterItems, listingFilter, ratingAge } from '../util/kids.js';
import { openItem, playItem, openCatalog, openCatalogLookup } from '../nav.js';
import { load as loadImage } from '../ui/images.js';
import { mountCrumb, mountClock } from '../ui/rail.js';
import { error } from '../util/log.js';
import * as router from '../router.js';
import * as discover from '../plex/discover.js';
import * as watchlist from '../plex/watchlist.js';
import { PromptScreen } from './prompt.js';

const ROWS_MIN = 384;
const ROWS_BIO = 520;
const ALSO_MAX = 24;
const FILL_CONCURRENCY = 3;
const HEX24 = /^[0-9a-f]{24}$/;

function ymd(raw) {
  const s = String(raw || '');
  return s.length >= 10 ? s.slice(0, 10) : '';
}

function ageOn(birth, death, today) {
  if (!birth) return null;
  const end = death || today;
  let years = Number(end.slice(0, 4)) - Number(birth.slice(0, 4));
  if (end.slice(5) < birth.slice(5)) years--;
  return years >= 0 ? years : null;
}

function formatDay(raw) {
  const s = ymd(raw);
  if (!s) return '';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const m = Number(s.slice(5, 7));
  const d = Number(s.slice(8, 10));
  if (!m || !d) return s;
  return months[m - 1] + ' ' + d + ', ' + s.slice(0, 4);
}

function todayYmd() {
  const d = new Date();
  const m = d.getMonth() + 1;
  const day = d.getDate();
  return d.getFullYear() + '-' + (m < 10 ? '0' : '') + m + '-' + (day < 10 ? '0' : '') + day;
}

function stripQuery(id) {
  const s = String(id || '');
  const q = s.indexOf('?');
  return q >= 0 ? s.slice(0, q) : s;
}

function namespacedId(raw) {
  const s = stripQuery(raw).toLowerCase();
  if (!s) return '';
  if (HEX24.test(s)) return 'plex:' + s;
  const plex = /(?:^|\/)([0-9a-f]{24})$/.exec(s);
  if (plex && s.indexOf('plex:') === 0) return 'plex:' + plex[1];
  const ext = /(?:^|[\./])(tmdb|themoviedb|tvdb|thetvdb|imdb)(?::\/\/|\/)([^\/]+)$/.exec(s);
  if (!ext) return '';
  let kind = ext[1];
  if (kind === 'themoviedb') kind = 'tmdb';
  if (kind === 'thetvdb') kind = 'tvdb';
  const value = ext[2];
  if (!value || value === '0') return '';
  return kind + ':' + value;
}

function creditIds(item) {
  const ids = [];
  const seen = {};
  function add(raw) {
    const id = namespacedId(raw);
    if (id && !seen[id]) { seen[id] = true; ids.push(id); }
  }
  (item.Guid || []).forEach(g => { if (g && g.id) add(g.id); });
  if (item.guid) add(item.guid);
  if (item.tmdb) add('tmdb://' + item.tmdb);
  if (item.imdb) add('imdb://' + item.imdb);
  if (item.tvdb) add('tvdb://' + item.tvdb);
  if (item.ratingKey && HEX24.test(String(item.ratingKey))) add(item.ratingKey);
  return ids;
}

function titleYearKey(item) {
  return String(item.title || '').toLowerCase() + '|' + (item.year || '');
}

export function ownedIndex(items) {
  const ids = {};
  const titles = {};
  (items || []).forEach(it => {
    creditIds(it).forEach(id => { ids[id] = true; });
    titles[titleYearKey(it)] = true;
  });
  return { ids, titles };
}

export function isOwned(item, owned) {
  if (!owned) return false;
  const ids = creditIds(item);
  for (let i = 0; i < ids.length; i++) {
    if (owned.ids[ids[i]]) return true;
  }
  return !!owned.titles[titleYearKey(item)];
}

export function pickAlsoAppears(credits, owned, limit) {
  const seen = {};
  const out = [];
  (credits || []).forEach(it => {
    if (!it || (it.type !== 'movie' && it.type !== 'show')) return;
    if (isOwned(it, owned)) return;
    const ids = creditIds(it);
    const key = (ids[0] || '') + '|' + titleYearKey(it);
    if (seen[key]) return;
    seen[key] = true;
    out.push(it);
  });
  out.sort((a, b) => {
    const dy = (b.year || 0) - (a.year || 0);
    if (dy) return dy;
    return (b.popularity || b.audienceRating || 0) - (a.popularity || a.audienceRating || 0);
  });
  return out.slice(0, limit || ALSO_MAX);
}

export function ratingsVerified(items) {
  return (items || []).length > 0 && (items || []).every(it => ratingAge(it.contentRating) != null);
}

export function arrIdReady(item) {
  if (!item) return false;
  if (item.type === 'show') return !!Number(item.tvdb);
  return !!Number(item.tmdb);
}

function snapCut(text, limit) {
  if (limit >= text.length) return text.length;
  const chunk = text.slice(0, Math.max(1, limit));
  const floor = Math.floor(chunk.length * 0.4);
  const para = chunk.lastIndexOf('\n\n');
  if (para >= floor) return para + 2;
  const nl = chunk.lastIndexOf('\n');
  if (nl >= floor) return nl + 1;
  const sp = Math.max(chunk.lastIndexOf(' '), chunk.lastIndexOf('\t'));
  if (sp >= 1) return sp + 1;
  return chunk.length;
}

// Split biography text into pages that `fits(chunk)` accepts, preferring
// paragraph then word boundaries so a page never ends mid-word.
export function paginateBio(text, fits) {
  const src = String(text || '');
  if (!src) return [''];
  const ok = typeof fits === 'function' ? fits : function (chunk) { return chunk.length <= 900; };
  if (ok(src)) return [src];
  const pages = [];
  let rest = src;
  while (rest) {
    if (ok(rest)) { pages.push(rest); break; }
    let lo = 1;
    let hi = rest.length;
    let best = 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (ok(rest.slice(0, mid))) { best = mid; lo = mid + 1; }
      else hi = mid - 1;
    }
    let cut = snapCut(rest, best);
    if (cut < 1) cut = best;
    const page = rest.slice(0, cut).replace(/\s+$/, '');
    pages.push(page || rest.slice(0, best));
    rest = rest.slice(page ? cut : best).replace(/^\s+/, '');
    if (pages.length > 200) { pages.push(rest); break; }
  }
  return pages;
}

function knownRestricted() {
  const u = session.user;
  return !!(u && (u.restricted || u.managed));
}

// Logins saved before the flags were stored ask plex.tv once. Unknown counts as restricted.
async function restrictedHome() {
  const u = session.user;
  if (!u) return false;
  if (u.restricted === undefined) {
    try {
      const me = (await homeUsers(session.accountToken)).find(x => x.uuid === u.uuid);
      if (!me) return true;
      u.restricted = !!me.restricted;
      u.managed = !!me.managed;
      store.set('user', u);
    } catch (e) {
      return true;
    }
  }
  return knownRestricted();
}

export function PersonScreen(person) {
  const el = h('div', 'screen person');
  const ambience = useAmbience();
  const crumb = mountCrumb(el);
  const stopClock = mountClock(el);
  const picker = new Picker(el);
  const head = h('div', 'person-head', el);
  const photo = h('div', 'person-photo', head);
  const img = h('img', 'tile-img', photo);
  const initials = h('span', 'tile-ph', photo);
  const text = h('div', 'person-text', head);
  h('h1', 'person-name', text).textContent = person.title;
  const facts = h('div', 'person-facts', text);
  const bio = h('p', 'person-bio', text);
  const bioHint = h('div', 'person-bio-hint hidden', text);
  const sub = h('div', 'person-sub', text);
  const actionsEl = h('div', 'person-actions hidden', text);
  const followBtn = h('div', 'btn', actionsEl);
  followBtn.textContent = 'Follow';
  const compareBtn = h('div', 'btn', actionsEl);
  compareBtn.textContent = 'Compare with…';
  const actionNote = h('div', 'person-action-note hidden', text);
  const clip = h('div', 'person-rows', el);
  clip.style.top = ROWS_MIN + 'px';
  const track = h('div', 'rows-track', clip);
  const full = h('div', 'person-bio-full hidden', el);
  const fullTitle = h('h2', '', full);
  const fullBody = h('p', '', full);
  const fullFoot = h('div', 'person-bio-foot', full);

  let rows = [];
  let rowIndex = 0;
  let alive = true;
  let zone = 'rows';
  let bioOpen = false;
  let crumbFrom = '';
  let bioPage = 0;
  let bioText = '';
  let bioPages = [];
  let ownedItems = [];
  let factBirth = '';
  let factDeath = '';
  let factPlace = '';
  let extrasPending = false;
  let rowsPlaced = false;
  let rowsTop = ROWS_MIN;
  let personTmdb = 0;
  let followed = false;
  let followBusy = false;
  let followGen = 0;
  let compareGen = 0;
  let actionIndex = 0;
  let followedPeople = [];
  let sharedRow = null;
  let personRecordWait = null;
  const actionButtons = [followBtn, compareBtn];

  setText(initials, String(person.title || '').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase());
  if (person.thumb && session.server) {
    loadImage(img, session.server.image(person.thumb, 240, 240));
  }
  setText(bio, person.summary || '');
  bioText = person.summary || '';
  fullTitle.textContent = person.title || '';
  if (!person.summary && isJellyfin() && person.filter) {
    const match = /^person=([^&]+)/.exec(person.filter);
    if (match) session.server.req('/Persons/' + encodeURIComponent(decodeURIComponent(match[1])), { params: { userId: session.server.userId } })
      .then(result => { if (alive && result) applyBio(result.Overview || ''); }, () => {});
  }
  setText(sub, 'Looking on your server…');

  function applyBio(textValue) {
    if (!textValue) return;
    bioText = textValue;
    bioPages = [];
    setText(bio, bioText);
    if (bioOpen) paintFullBio(); else fullBody.textContent = bioText;
    layout();
  }

  function applyFacts(info) {
    if (!info) return;
    const birth = ymd(info.birth || info.bornAt || info.birthday || info.PremiereDate);
    const death = ymd(info.death || info.diedAt || info.deathday || info.EndDate);
    const place = info.place || info.birthPlace || info.birthplace ||
      (info.ProductionLocations && info.ProductionLocations[0]) || '';
    if (birth) factBirth = birth;
    if (death) factDeath = death;
    if (place) factPlace = place;
    const bits = [];
    if (factBirth) {
      const age = ageOn(factBirth, factDeath, todayYmd());
      bits.push('Born ' + formatDay(factBirth) + (age != null && !factDeath ? ' · ' + age : ''));
    }
    if (factPlace) bits.push(factPlace);
    if (factDeath) {
      const age = ageOn(factBirth, factDeath, todayYmd());
      bits.push('Died ' + formatDay(factDeath) + (age != null ? ' · ' + age : ''));
    }
    if (!bits.length) return;
    setText(facts, bits.join('  ·  '));
    layout();
  }

  function bioOverflows() {
    if (!bioText) return false;
    const sh = bio.scrollHeight;
    const ch = bio.clientHeight;
    if (typeof sh === 'number' && typeof ch === 'number' && ch > 0) return sh > ch + 1;
    return false;
  }

  function discoveryOn() {
    return isJellyfin() && watchlist.jellyfinTrusted() && !kidsOn()
      && !(session.user && session.user.restricted);
  }

  function headerTall() {
    return String(person.title || '').length > 28 || !!facts.textContent || !!bioText || extrasPending || discoveryOn();
  }

  function layout() {
    const showHint = bioOverflows() && zone === 'bio' && !bioOpen;
    toggleClass(bioHint, 'hidden', !showHint);
    setText(bioHint, showHint ? 'Press OK for the full biography' : '');
    toggleClass(bio, 'more', bioOverflows());
    let want = headerTall() ? ROWS_BIO : ROWS_MIN;
    if (discoveryOn()) want += 80;
    want = Math.max(want, head.offsetHeight ? head.offsetTop + head.offsetHeight + 16 : want);
    // Once rows are up only grow, so they never shift for nothing or get covered.
    if (!rowsPlaced || want > rowsTop) rowsTop = want;
    clip.style.top = rowsTop + 'px';
  }

  function paintActions() {
    const on = discoveryOn();
    toggleClass(actionsEl, 'hidden', !on);
    toggleClass(actionNote, 'hidden', !on);
    setText(followBtn, followed ? 'Following' : 'Follow');
    actionButtons.forEach((btn, i) => toggleClass(btn, 'focus', on && zone === 'actions' && i === actionIndex));
    if (!on && zone === 'actions') zone = rows.length ? 'rows' : (bioOverflows() ? 'bio' : 'rows');
  }

  function render() {
    let y = 0;
    rows.forEach((r, i) => {
      setTransform(r.el, 'translateY(' + y + 'px)');
      r.setActive(zone === 'rows' && i === rowIndex);
      r.top = y;
      y += r.height;
    });
    setTransform(track, 'translateY(' + (-(rows[rowIndex] ? rows[rowIndex].top : 0)) + 'px)');
    toggleClass(bio, 'focus', zone === 'bio' && !bioOpen);
    paintActions();
    layout();
  }

  function goUpFromRows() {
    if (discoveryOn()) { zone = 'actions'; render(); return true; }
    if (bioOverflows()) { zone = 'bio'; render(); return true; }
    return true;
  }

  function focusIfNoRows() {
    if (rows.length || zone !== 'rows') return;
    zone = discoveryOn() ? 'actions' : bioOverflows() ? 'bio' : 'rows';
    render();
  }

  function syncFollowed() {
    if (!discoveryOn()) return;
    followed = followedPeople.some(sameFollow);
    paintActions();
  }

  function showFullBio(on) {
    bioOpen = !!on;
    toggleClass(full, 'hidden', !bioOpen);
    if (bioOpen) {
      bioPage = 0;
      bioPages = [];
      paintFullBio();
      crumb.set(person.title);
    } else crumb.set(crumbFrom);
    render();
  }

  function pageFits(chunk) {
    fullBody.textContent = chunk;
    const ch = fullBody.clientHeight;
    if (typeof ch === 'number' && ch > 0) return fullBody.scrollHeight <= ch + 1;
    return chunk.length <= 900;
  }

  function paintFullBio() {
    if (!bioPages.length) bioPages = paginateBio(bioText, pageFits);
    if (bioPage >= bioPages.length) bioPage = Math.max(0, bioPages.length - 1);
    fullBody.textContent = bioPages[bioPage] || '';
    const n = bioPages.length || 1;
    setText(fullFoot, n < 2 ? 'OK to close' : 'Page ' + (bioPage + 1) + ' / ' + n + '   ·   Left / Right for pages   ·   OK to close');
  }

  // Plex gives each role a filter like "actor=12345" that works in any library.
  function filterParams() {
    const params = {};
    String(person.filter || '').split('&').forEach(kv => {
      const [k, v] = kv.split('=');
      if (k && v) params[k] = decodeURIComponent(v);
    });
    return params;
  }

  function personId() {
    if (person.id) return String(person.id);
    const params = filterParams();
    return params.person || params.actor || params.director || '';
  }

  async function resolveTagKey() {
    if (person.tagKey && /^[0-9a-f]{24}$/i.test(person.tagKey)) return person.tagKey;
    const id = personId();
    if (!id || isJellyfin() || !session.server || !session.server.get) return '';
    try {
      const mc = await session.server.get('/library/people/' + encodeURIComponent(id));
      const row = ((mc && mc.Directory) || [])[0] || {};
      return row.tagKey || '';
    } catch (e) {
      return '';
    }
  }

  function catalogFromCredit(it) {
    if (it.catalog && it.ratingKey && !it.tmdb) return it;
    if (it.arr) return it;
    return watchlist.toCatalog({
      kind: it.type === 'show' ? 'show' : 'movie',
      title: it.title, year: it.year, overview: it.summary || '',
      poster: it.thumb || '', fanart: it.art || '',
      tmdb: it.tmdb || 0, tvdb: it.tvdb || 0, imdb: it.imdb || '',
      genres: [], rating: it.audienceRating || 0, certification: it.contentRating || '',
      status: 'none',
    });
  }

  function catalogReady(item, catalog) {
    if (!catalog || !catalog.arr) return false;
    return arrIdReady({ type: item.type || catalog.type, tmdb: catalog.tmdb, tvdb: catalog.tvdb });
  }

  function openAlso(item) {
    if (!item) return;
    if (!isJellyfin() && item.catalog && item.ratingKey && String(item.ratingKey).length === 24) {
      openCatalog(Object.assign({}, item, { catalog: true }));
      return;
    }
    const catalog = item.arr ? item : catalogFromCredit(item);
    if (catalogReady(item, catalog)) {
      openCatalog(catalog);
      return;
    }
    openCatalogLookup({
      title: item.title, year: item.year, kind: item.type === 'show' ? 'show' : 'movie',
      id: item.type === 'show' ? (Number(item.tvdb) || 0) : (item.tmdb || item.tvdb),
    });
  }

  async function mapPool(items, limit, fn) {
    const out = new Array(items.length);
    let next = 0;
    async function worker() {
      while (alive && next < items.length) {
        const i = next++;
        out[i] = await fn(items[i], i);
      }
    }
    const n = Math.min(limit, items.length);
    const workers = [];
    for (let w = 0; w < n; w++) workers.push(worker());
    await Promise.all(workers);
    return out;
  }

  async function fillRatings(items) {
    if (!kidsOn()) return items;
    const filled = await mapPool(items, FILL_CONCURRENCY, async it => {
      if (!alive) return null;
      if (ratingAge(it.contentRating) != null) return it;
      if (!isJellyfin() && it.ratingKey && String(it.ratingKey).length === 24) {
        try {
          const fullItem = await discover.item(it.ratingKey);
          if (!alive) return null;
          if (fullItem) return Object.assign({}, it, fullItem, { catalog: true });
        } catch (e) { /* keep the credit; unrated extras are dropped below */ }
      }
      return it;
    });
    return filled.filter(it => it && ratingAge(it.contentRating) != null);
  }

  function ownedHint() {
    const it = ownedItems[0];
    return it ? { title: it.title || '', year: it.year || 0 } : { title: '', year: 0 };
  }

  function loadPersonRecord() {
    if (personRecordWait) return personRecordWait;
    const id = personId();
    if (!id || !isJellyfin() || !session.server || !session.server.req) {
      personRecordWait = Promise.resolve(null);
      return personRecordWait;
    }
    personRecordWait = session.server.req(session.server.u('/Items/' + id), {
      params: { Fields: 'Overview,ProviderIds,PremiereDate,EndDate,ProductionLocations' },
    }).then(rec => {
      if (rec) {
        if (alive) {
          if (rec.Overview) applyBio(rec.Overview);
          applyFacts(rec);
        }
        const tmdb = rec.ProviderIds && rec.ProviderIds.Tmdb ? Number(rec.ProviderIds.Tmdb) : 0;
        if (tmdb) {
          personTmdb = tmdb;
          if (alive) syncFollowed();
        }
      }
      return rec;
    }, () => null);
    return personRecordWait;
  }

  async function loadAlso(owned) {
    try {
      if (!isJellyfin() && await restrictedHome()) {
        extrasPending = false;
        return;
      }
      if (isJellyfin() && !kidsOn() && !(await watchlist.aiAllowed())) {
        extrasPending = false;
        return;
      }
      if (!alive) return;
      let credits = [];
      if (isJellyfin()) {
        const rec = await loadPersonRecord();
        const tmdb = personTmdb || (rec && rec.ProviderIds && rec.ProviderIds.Tmdb ? Number(rec.ProviderIds.Tmdb) : 0);
        if (!watchlist.baseUrl()) return;
        if (!tmdb && kidsOn()) return;
        const hint = ownedHint();
        const query = { q: person.title, title: hint.title, year: hint.year };
        if (tmdb) query.tmdb = tmdb;
        const info = await watchlist.person(query).catch(() => null);
        if (!alive || !info) return;
        if (info.biography) applyBio(info.biography);
        applyFacts({ birthday: info.birthday, deathday: info.deathday, birthplace: info.birthplace });
        if (info.tmdb) personTmdb = Number(info.tmdb) || personTmdb;
        if (personTmdb) syncFollowed();
        credits = (info.credits || []).map(c => {
          const item = watchlist.toCatalog(c);
          item.popularity = c.popularity || 0;
          return item;
        });
      } else {
        const tagKey = await resolveTagKey();
        if (!tagKey) return;
        const details = await discover.person(tagKey).catch(() => null);
        if (alive && details) {
          if (details.summary) applyBio(details.summary);
          applyFacts(details);
          if (!person.thumb && details.thumb && session.server) {
            loadImage(img, session.server.image(details.thumb, 240, 240));
          }
        }
        credits = await discover.personCredits(tagKey).catch(() => []);
      }
      if (!alive) return;
      let also = pickAlsoAppears(credits, owned, ALSO_MAX);
      if (!also.length) return;
      if (kidsOn()) {
        also = await fillRatings(also);
        if (!alive) return;
        also = filterItems(also);
        if (!also.length) return;
      }
      const row = new Row({
        title: 'Also appears in', kind: 'poster', caption: true, items: also,
        onSelect: item => openAlso(item),
      });
      row.extras = true;
      track.appendChild(row.el);
      rows.push(row);
      render();
    } catch (e) {
      error('person extras failed', e);
    } finally {
      extrasPending = false;
      if (alive) {
        layout();
        focusIfNoRows();
      }
    }
  }

  function sameFollow(entry) {
    if (!entry) return false;
    if (personTmdb && Number(entry.person_id) === Number(personTmdb)) return true;
    return String(entry.name || '').toLowerCase() === String(person.title || '').toLowerCase();
  }

  function followPayload() {
    const hint = ownedHint();
    const body = { name: person.title, thumb: person.thumb || '' };
    if (personTmdb) body.person_id = personTmdb;
    if (hint.title) body.title = hint.title;
    if (hint.year) body.year = hint.year;
    return body;
  }

  function stillHere(server, gen) {
    return alive && session.server === server && !kidsOn() && gen === followGen;
  }

  async function loadFollows() {
    if (!discoveryOn()) { paintActions(); return; }
    const server = session.server;
    const gen = ++followGen;
    try {
      const items = await watchlist.nativeFollows();
      if (!stillHere(server, gen)) return;
      followedPeople = items || [];
      followed = followedPeople.some(sameFollow);
      setText(actionNote, '');
      paintActions();
    } catch (e) {
      if (!stillHere(server, gen)) return;
      // Older companions 404, and a down server is status 0: leave Follow available.
      if (e && (e.status === 404 || e.status === 0)) {
        followedPeople = [];
        followed = false;
        paintActions();
        return;
      }
      error('person follows failed', e);
      setText(actionNote, e.message || 'Couldn\'t load followed people');
      paintActions();
    }
  }

  async function toggleFollow() {
    if (!discoveryOn() || followBusy || kidsOn()) return;
    const server = session.server;
    const gen = ++followGen;
    followBusy = true;
    setText(actionNote, '');
    paintActions();
    try {
      if (!personTmdb && isJellyfin() && personId()) await loadPersonRecord();
      if (!stillHere(server, gen)) return;
      if (followed) await watchlist.nativeUnfollowPerson(followPayload());
      else await watchlist.nativeFollowPerson(followPayload());
      if (!stillHere(server, gen)) return;
      followed = !followed;
      if (followed) {
        if (!followedPeople.some(sameFollow)) followedPeople = followedPeople.concat([followPayload()]);
      } else {
        followedPeople = followedPeople.filter(p => !sameFollow(p));
      }
    } catch (e) {
      error('person follow failed', e);
      if (stillHere(server, gen)) setText(actionNote, e.message || 'Couldn\'t update follow');
    } finally {
      followBusy = false;
      if (alive) paintActions();
    }
  }

  function ownedMatch(item) {
    for (let i = 0; i < ownedItems.length; i++) {
      if (isOwned(item, ownedIndex([ownedItems[i]]))) return ownedItems[i];
    }
    return null;
  }

  function creditItem(c) {
    if (!c) return null;
    if (c.arr || (c.catalog && c.ratingKey)) return c;
    const item = watchlist.toCatalog({
      kind: c.kind || (c.type === 'show' ? 'show' : 'movie'),
      title: c.title, year: c.year, overview: c.overview || c.summary || '',
      poster: c.poster || c.thumb || '', fanart: c.fanart || c.art || '',
      tmdb: c.tmdb || 0, tvdb: c.tvdb || 0, imdb: c.imdb || '',
      genres: c.genres || [], rating: c.rating || c.audienceRating || 0,
      certification: c.certification || c.contentRating || '',
      status: c.status || 'none',
    });
    item.popularity = c.popularity || 0;
    return item;
  }

  function openShared(item) {
    if (!item) return;
    const owned = ownedMatch(item);
    if (owned) { openItem(owned); return; }
    openAlso(item);
  }

  function placeSharedRow(row) {
    if (sharedRow) {
      sharedRow.el.remove();
      rows = rows.filter(r => r !== sharedRow);
    }
    sharedRow = row;
    const alsoAt = rows.findIndex(r => r.extras);
    if (alsoAt >= 0) {
      track.insertBefore(row.el, rows[alsoAt].el);
      rows.splice(alsoAt, 0, row);
    } else {
      track.appendChild(row.el);
      rows.push(row);
    }
    if (rowIndex >= rows.length) rowIndex = Math.max(0, rows.length - 1);
    zone = 'rows';
    rowIndex = rows.indexOf(row);
    if (rowIndex < 0) rowIndex = 0;
    render();
  }

  function renderShared(name, credits) {
    const items = (credits || []).map(creditItem).filter(Boolean);
    if (!items.length) {
      setText(actionNote, 'No shared titles with ' + name);
      return;
    }
    const row = new Row({
      title: 'With ' + name, kind: 'poster', caption: true, items,
      onSelect: item => openShared(item),
    });
    row.shared = true;
    placeSharedRow(row);
  }

  async function compareWith(other) {
    if (!discoveryOn() || kidsOn()) return;
    const server = session.server;
    const gen = ++compareGen;
    const second = typeof other === 'string' ? { q: other, name: other } : (other || {});
    const name = second.name || second.q || second.title || 'them';
    setText(actionNote, 'Looking up shared titles…');
    const hint = ownedHint();
    try {
      const data = await watchlist.sharedCredits(
        { tmdb: personTmdb, q: person.title, title: hint.title, year: hint.year },
        { tmdb: second.person_id || second.tmdb, q: second.name || second.q, title: second.title, year: second.year },
      );
      if (!alive || gen !== compareGen || session.server !== server || kidsOn()) return;
      if (!data) {
        setText(actionNote, 'Orama Server is out of date: update it on the server');
        return;
      }
      const label = (data.people && data.people[1] && data.people[1].name) || name;
      setText(actionNote, '');
      renderShared(label, data.shared || data.items || []);
    } catch (e) {
      error('person shared credits failed', e);
      if (alive && gen === compareGen && session.server === server && !kidsOn()) {
        setText(actionNote, e.message || 'Couldn\'t compare filmographies');
      }
    }
  }

  function promptCompareName() {
    router.push(PromptScreen({
      title: 'Compare with…',
      hint: 'Another actor or director',
      placeholder: 'Name',
      confirmHint: 'OK to compare',
      onDone: value => { if (value) compareWith(value); },
    }));
  }

  async function openCompare() {
    if (!discoveryOn() || kidsOn()) return;
    const server = session.server;
    const gen = ++compareGen;
    let items = followedPeople;
    try {
      items = await watchlist.nativeFollows();
      if (!alive || gen !== compareGen || session.server !== server || kidsOn()) return;
      followedPeople = items || [];
    } catch (e) {
      if (!alive || gen !== compareGen || session.server !== server || kidsOn()) return;
      if (e && e.status === 403) {
        setText(actionNote, e.message || 'Jellyfin watchlist authorization failed');
      } else if (!(e && (e.status === 404 || e.status === 0))) {
        error('person follows failed', e);
      }
      items = followedPeople;
    }
    const others = (items || []).filter(p => p && !sameFollow(p) && (p.name || p.person_id));
    if (others.length) {
      const opts = others.map(p => ({ label: p.name || ('Person ' + p.person_id), value: p }));
      opts.push({ label: 'Enter name…', value: 'enter-name' });
      picker.open('Compare with…', opts, v => {
        if (v === 'enter-name') promptCompareName();
        else compareWith(v);
      });
      return;
    }
    promptCompareName();
  }

  async function load() {
    const params = filterParams();
    if (!Object.keys(params).length) {
      setText(sub, 'No filmography for this person');
      focusIfNoRows();
      return;
    }
    try {
      const sections = await session.server.sections();
      const extra = listingFilter(isJellyfin() ? 'jellyfin' : 'plex');
      const found = await Promise.all(sections.map(s =>
        session.server.get('/library/sections/' + s.key + '/all', Object.assign({ sort: 'year:desc', includeGuids: 1 }, params, extra || {}))
          .then(mc => {
            const items = mc.Metadata || [];
            if (kidsOn()) items.forEach(it => { if (!it.librarySectionID) it.librarySectionID = s.key; });
            return { section: s, items: kidsOn() ? filterItems(items, s.key) : items };
          })
          .catch(() => ({ section: s, items: [] }))));
      if (!alive) return;
      const withItems = found.filter(f => f.items.length);
      ownedItems = [];
      withItems.forEach(f => { ownedItems = ownedItems.concat(f.items); });
      const total = withItems.reduce((n, f) => n + f.items.length, 0);
      setText(sub, total ? total + (total === 1 ? ' title' : ' titles') + ' on your server' : 'Nothing else on your server with ' + person.title);
      extrasPending = isJellyfin() ? !!watchlist.baseUrl() : !knownRestricted();
      layout();
      const keepShared = !!(sharedRow && zone === 'rows' && rows.length === 1 && rows[0] === sharedRow);
      rows = withItems.map(f => {
        const row = new Row({ title: f.section.title, kind: 'poster', caption: true, items: f.items, onSelect: item => openItem(item) });
        track.appendChild(row.el);
        return row;
      });
      if (sharedRow) {
        track.appendChild(sharedRow.el);
        rows.push(sharedRow);
      }
      if (keepShared) {
        rowIndex = rows.indexOf(sharedRow);
        if (rowIndex < 0) rowIndex = 0;
      }
      rowsPlaced = true;
      render();
      if (!rows.length) focusIfNoRows();
      loadAlso(ownedIndex(ownedItems));
    } catch (e) {
      error('person load failed', e);
      if (alive) {
        setText(sub, 'Couldn\'t look this up (' + e.message + ')');
        focusIfNoRows();
      }
    }
  }

  load();
  loadFollows();
  layout();
  paintActions();

  return {
    el,
    name: 'person',
    crumb: person.title,
    onShow(screen) { ambience.restore(); crumbFrom = screen.from; crumb.set(bioOpen ? person.title : crumbFrom); },
    onKey(action) {
      if (picker.isOpen) return picker.onKey(action);
      if (bioOpen) {
        if (action === 'back' || action === 'enter') { showFullBio(false); return true; }
        if (action === 'down' || action === 'right') {
          if (bioPage < bioPages.length - 1) { bioPage++; paintFullBio(); }
          return true;
        }
        if (action === 'up' || action === 'left') {
          if (bioPage > 0) { bioPage--; paintFullBio(); }
          return true;
        }
        return true;
      }
      if (zone === 'actions') {
        if (action === 'left') { actionIndex = 0; render(); return true; }
        if (action === 'right') { actionIndex = 1; render(); return true; }
        if (action === 'enter') {
          if (actionIndex === 0) toggleFollow();
          else openCompare();
          return true;
        }
        if (action === 'down') {
          if (rows.length) { zone = 'rows'; render(); }
          return true;
        }
        if (action === 'up') {
          if (bioOverflows()) { zone = 'bio'; render(); }
          return true;
        }
        return false;
      }
      if (zone === 'bio') {
        if (action === 'enter') { showFullBio(true); return true; }
        if (action === 'down') {
          if (discoveryOn()) { zone = 'actions'; render(); return true; }
          if (rows.length) { zone = 'rows'; render(); return true; }
          return true;
        }
        if (action === 'up' || action === 'left' || action === 'right') return true;
        return false;
      }
      const row = rows[rowIndex];
      if (!row) {
        if (action === 'up') return goUpFromRows();
        return false;
      }
      switch (action) {
        case 'left': row.move(-1); return true;
        case 'right': row.move(1); return true;
        case 'up':
          if (rowIndex > 0) { rowIndex--; render(); return true; }
          return goUpFromRows();
        case 'down': if (rowIndex < rows.length - 1) { rowIndex++; render(); } return true;
        case 'enter': row.select(); return true;
        case 'play': case 'playpause':
          if (row.current()) {
            if (row.shared) openShared(row.current());
            else if (row.extras) openAlso(row.current());
            else playItem(row.current());
          }
          return true;
      }
      return false;
    },
    destroy() { alive = false; stopClock(); },
  };
}
