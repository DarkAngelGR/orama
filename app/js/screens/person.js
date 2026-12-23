// An actor: their photo and everything on your server they appear in, one row
// per library. Opened from a title's Cast row.
import { h, setText, setTransform, toggleClass } from '../util/dom.js';
import { useAmbience } from '../ui/backdrop.js';
import { Row } from '../ui/row.js';
import { session, isJellyfin } from '../session.js';
import { enabled as kidsOn, filterItems, listingFilter, ratingAge } from '../util/kids.js';
import { openItem, playItem, openCatalog, openCatalogLookup } from '../nav.js';
import { load as loadImage } from '../ui/images.js';
import { mountCrumb, mountClock } from '../ui/rail.js';
import { error } from '../util/log.js';
import * as discover from '../plex/discover.js';
import * as watchlist from '../plex/watchlist.js';

const ROWS_MIN = 384;
const ALSO_MAX = 24;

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

function guidIds(item) {
  const ids = [];
  (item.Guid || []).forEach(g => { if (g && g.id) ids.push(String(g.id).toLowerCase()); });
  if (item.guid) ids.push(String(item.guid).toLowerCase());
  if (item.tmdb) ids.push('tmdb://' + item.tmdb);
  if (item.imdb) ids.push('imdb://' + String(item.imdb).toLowerCase());
  if (item.tvdb) ids.push('tvdb://' + item.tvdb);
  return ids;
}

function guidTail(id) {
  const s = String(id || '');
  const at = s.lastIndexOf('/');
  return (at >= 0 ? s.slice(at + 1) : s).toLowerCase();
}

function titleYearKey(item) {
  return String(item.title || '').toLowerCase() + '|' + (item.year || '');
}

export function ownedIndex(items) {
  const ids = {};
  const titles = {};
  const tails = {};
  (items || []).forEach(it => {
    guidIds(it).forEach(id => { ids[id] = true; tails[guidTail(id)] = true; });
    if (it.ratingKey) tails[String(it.ratingKey).toLowerCase()] = true;
    titles[titleYearKey(it)] = true;
  });
  return { ids, titles, tails };
}

export function isOwned(item, owned) {
  if (!owned) return false;
  const ids = guidIds(item);
  if (item.ratingKey) ids.push(String(item.ratingKey).toLowerCase());
  if (ids.length) {
    for (let i = 0; i < ids.length; i++) {
      if (owned.ids[ids[i]] || owned.tails[guidTail(ids[i])]) return true;
    }
    return false;
  }
  return !!owned.titles[titleYearKey(item)];
}

export function pickAlsoAppears(credits, owned, limit) {
  const seen = {};
  const out = [];
  (credits || []).forEach(it => {
    if (!it || (it.type !== 'movie' && it.type !== 'show')) return;
    if (isOwned(it, owned)) return;
    const key = (it.ratingKey || '') + '|' + titleYearKey(it) + '|' + (it.tmdb || '');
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

export function PersonScreen(person) {
  const el = h('div', 'screen person');
  const ambience = useAmbience();
  const crumb = mountCrumb(el);
  const stopClock = mountClock(el);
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
  const clip = h('div', 'person-rows', el);
  clip.style.top = ROWS_MIN + 'px';
  const track = h('div', 'rows-track', clip);
  const full = h('div', 'person-bio-full hidden', el);
  const fullTitle = h('h2', '', full);
  const fullBody = h('p', '', full);

  let rows = [];
  let rowIndex = 0;
  let alive = true;
  let zone = 'rows';
  let bioOpen = false;
  let bioPage = 0;
  let bioText = '';
  let ownedItems = [];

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
    bioText = textValue || '';
    setText(bio, bioText);
    fullBody.textContent = bioText;
    layout();
  }

  function applyFacts(info) {
    if (!info) return;
    const birth = ymd(info.birth || info.bornAt || info.birthday || info.PremiereDate);
    const death = ymd(info.death || info.diedAt || info.deathday || info.EndDate);
    const place = info.place || info.birthPlace || info.birthplace ||
      (info.ProductionLocations && info.ProductionLocations[0]) || '';
    const bits = [];
    if (birth) {
      const age = ageOn(birth, death, todayYmd());
      bits.push('Born ' + formatDay(birth) + (age != null && !death ? ' · ' + age : ''));
    }
    if (place) bits.push(place);
    if (death) {
      const age = ageOn(birth, death, todayYmd());
      bits.push('Died ' + formatDay(death) + (age != null ? ' · ' + age : ''));
    }
    setText(facts, bits.join('  ·  '));
    layout();
  }

  function bioOverflows() {
    return bioText && bioText.length > 220;
  }

  function layout() {
    const nameLong = String(person.title || '').length > 28;
    const top = (nameLong || facts.textContent || bioText) ? 520 : ROWS_MIN;
    clip.style.top = top + 'px';
    toggleClass(bioHint, 'hidden', !bioOverflows());
    setText(bioHint, bioOverflows() ? 'Press OK for the full biography' : '');
    toggleClass(bio, 'more', bioOverflows());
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
  }

  function showFullBio(on) {
    bioOpen = !!on;
    toggleClass(full, 'hidden', !bioOpen);
    if (bioOpen) {
      bioPage = 0;
      paintFullBio();
    }
    render();
  }

  function paintFullBio() {
    const pageSize = 900;
    const start = bioPage * pageSize;
    fullBody.textContent = bioText.slice(start, start + pageSize);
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

  function openAlso(item) {
    if (!item) return;
    if (!isJellyfin() && item.catalog && item.ratingKey && String(item.ratingKey).length === 24) {
      openCatalog(Object.assign({}, item, { catalog: true }));
      return;
    }
    const catalog = item.arr ? item : catalogFromCredit(item);
    if (catalog.arr && (catalog.tmdb || catalog.tvdb)) {
      openCatalog(catalog);
      return;
    }
    openCatalogLookup({
      title: item.title, year: item.year, kind: item.type === 'show' ? 'show' : 'movie',
      id: item.type === 'show' ? (item.tvdb || item.tmdb) : (item.tmdb || item.tvdb),
    });
  }

  async function fillRatings(items) {
    if (!kidsOn()) return items;
    const out = [];
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (ratingAge(it.contentRating) != null) { out.push(it); continue; }
      if (!isJellyfin() && it.ratingKey && String(it.ratingKey).length === 24) {
        try {
          const fullItem = await discover.item(it.ratingKey);
          if (fullItem) out.push(Object.assign({}, it, fullItem, { catalog: true }));
          else out.push(it);
        } catch (e) {
          out.push(it);
        }
      } else out.push(it);
    }
    return out;
  }

  async function loadAlso(owned) {
    try {
      let credits = [];
      if (isJellyfin()) {
        const id = personId();
        let tmdb = 0;
        if (id && session.server && session.server.req) {
          try {
            const rec = await session.server.req(session.server.u('/Items/' + id), {
              params: { Fields: 'Overview,ProviderIds,PremiereDate,EndDate,ProductionLocations' },
            });
            if (rec) {
              if (alive) {
                if (rec.Overview) applyBio(rec.Overview);
                applyFacts(rec);
              }
              tmdb = rec.ProviderIds && rec.ProviderIds.Tmdb ? Number(rec.ProviderIds.Tmdb) : 0;
            }
          } catch (e) { /* Jellyfin person record is optional */ }
        }
        if (!watchlist.baseUrl()) return;
        const info = await watchlist.person(tmdb ? { tmdb: tmdb } : { q: person.title }).catch(() => null);
        if (!alive || !info) return;
        if (info.biography) applyBio(info.biography);
        applyFacts({ birthday: info.birthday, deathday: info.deathday, birthplace: info.birthplace });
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
        if (!ratingsVerified(also)) return;
        also = filterItems(also);
        if (!also.length) return;
      }
      const row = new Row({
        title: 'Also appears in', kind: 'poster', caption: true, items: also,
        onSelect: item => openAlso(item),
      });
      track.appendChild(row.el);
      rows.push(row);
      render();
    } catch (e) {
      error('person extras failed', e);
    }
  }

  async function load() {
    const params = filterParams();
    if (!Object.keys(params).length) { setText(sub, 'No filmography for this person'); return; }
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
      rows = withItems.map(f => {
        const row = new Row({ title: f.section.title, kind: 'poster', caption: true, items: f.items, onSelect: item => openItem(item) });
        track.appendChild(row.el);
        return row;
      });
      render();
      loadAlso(ownedIndex(ownedItems));
    } catch (e) {
      error('person load failed', e);
      if (alive) setText(sub, 'Couldn\'t look this up (' + e.message + ')');
    }
  }

  load();
  layout();

  return {
    el,
    name: 'person',
    crumb: person.title,
    onShow(screen) { ambience.restore(); crumb.set(screen.from); },
    onKey(action) {
      if (bioOpen) {
        if (action === 'back' || action === 'enter') { showFullBio(false); return true; }
        if (action === 'down' || action === 'right') {
          if ((bioPage + 1) * 900 < bioText.length) { bioPage++; paintFullBio(); }
          return true;
        }
        if (action === 'up' || action === 'left') {
          if (bioPage > 0) { bioPage--; paintFullBio(); }
          return true;
        }
        return true;
      }
      if (zone === 'bio') {
        if (action === 'enter') { showFullBio(true); return true; }
        if (action === 'down' && rows.length) { zone = 'rows'; render(); return true; }
        if (action === 'up' || action === 'left' || action === 'right') return true;
        return false;
      }
      const row = rows[rowIndex];
      if (!row) {
        if (action === 'up' && bioOverflows()) { zone = 'bio'; render(); return true; }
        return false;
      }
      switch (action) {
        case 'left': row.move(-1); return true;
        case 'right': row.move(1); return true;
        case 'up':
          if (rowIndex > 0) { rowIndex--; render(); return true; }
          if (bioOverflows()) { zone = 'bio'; render(); return true; }
          return true;
        case 'down': if (rowIndex < rows.length - 1) { rowIndex++; render(); } return true;
        case 'enter': row.select(); return true;
        case 'play': case 'playpause': if (row.current()) playItem(row.current()); return true;
      }
      return false;
    },
    destroy() { alive = false; stopClock(); },
  };
}
