// What you've queued. Plex: the Discover Watchlist. Jellyfin has no watchlist,
// so this is the requests this TV sent through watchlist-sync. Download
// progress comes from the same companion; without it the list still shows.
// A 3.3 companion can also share opted-in household lists and Movie Night.
import { h, setText, toggleClass } from '../util/dom.js';
import { Rail } from '../ui/rail.js';
import { dress } from '../ui/season.js';
import { activateRail, openItem, openCatalog } from '../nav.js';
import * as router from '../router.js';
import { Grid, GRID_LAYOUT } from '../ui/grid.js';
import { Picker } from '../ui/picker.js';
import { useAmbience } from '../ui/backdrop.js';
import { session, isJellyfin } from '../session.js';
import { focusLine } from '../ui/tile.js';
import { enabled as kidsOn, playbackBlocked } from '../util/kids.js';
import { notice } from '../ui/notice.js';
import { error } from '../util/log.js';
import * as downloads from '../plex/downloads.js';
import { watchStatus, orderByStatus } from '../util/pick.js';
import { mediaKey } from '../plex/availability.js';

function catalogGuid(item) {
  if (item.guid && String(item.guid).indexOf('plex://') === 0) return item.guid;
  if ((item.type === 'movie' || item.type === 'show') && item.ratingKey) return 'plex://' + item.type + '/' + item.ratingKey;
  return '';
}

function indexMatches(list) {
  const map = new Map();
  (list || []).forEach(m => {
    if (!m) return;
    if (m.guid) map.set(m.guid, m);
    (m.Guid || []).forEach(g => { if (g && g.id) map.set(g.id, m); });
  });
  return map;
}

export function profileNames(list) {
  return (list || []).map(p => {
    if (!p) return '';
    if (typeof p === 'string') return p;
    return p.name || p.title || '';
  }).filter(Boolean);
}

export function householdNote(row, status) {
  const names = profileNames(row && row.saved_by);
  const count = row && row.saved_count ? row.saved_count : names.length;
  const who = count >= 2 ? count + ' want' : (names[0] || 'Household');
  const state = status === 'ready' ? 'Ready' : (row && row.in_my_list ? 'Saved' : 'Shared');
  return who + ' · ' + state;
}

export function householdDetail(item, hideRating) {
  const base = focusLine(item, hideRating);
  const names = profileNames(item && item.wl && item.wl.saved_by);
  if (!names.length) return base;
  return (base ? base + ' · ' : '') + 'Saved by ' + names.join(', ');
}

function nightReady(row, status) {
  return status === 'ready' || !!(row && (row.playable || row.serverPlayable || row.ready_status === 'ready'));
}

export function movieNightNote(row, status) {
  const matched = profileNames(row && row.matched_profiles);
  const who = matched.length ? matched.join(', ')
    : (row && row.match_count >= 2 ? row.match_count + ' want' : '');
  const ready = (row && row.ready_detail)
    || (nightReady(row, status) ? 'Ready to play' : '');
  return [who, ready].filter(Boolean).join(' · ') || (nightReady(row, status) ? 'Ready to play' : 'Saved');
}

export function movieNightDetail(item, hideRating) {
  const row = item && item.wl;
  const base = focusLine(item, hideRating);
  const matched = profileNames(row && row.matched_profiles);
  const bits = [];
  if (matched.length) bits.push(matched.join(', '));
  if (row && row.ready_detail) bits.push(row.ready_detail);
  else if (nightReady(row, item && item.status)) bits.push('Ready to play');
  if (!bits.length) return base;
  return (base ? base + ' · ' : '') + bits.join(' · ');
}

export function orderMovieNight(matches, items) {
  const seen = {};
  const out = [];
  function add(row, match) {
    if (!row) return;
    const key = (row.kind || row.type || 'movie') + ':' + (row.tmdb || row.tvdb || row.title || '');
    if (seen[key]) return;
    seen[key] = 1;
    out.push(Object.assign({}, row, { nightMatch: !!match || (row.match_count >= 2) }));
  }
  (matches || []).forEach(row => add(row, true));
  (items || []).forEach(row => add(row, false));
  return out;
}

export function WatchlistScreen() {
  const el = h('div', 'screen library watchlist');
  const rail = Rail(el, { current: 'watchlist', onActivate: activateRail });
  const ambience = useAmbience();
  const picker = new Picker(el);
  const head = h('header', 'lib-head', el);
  h('h1', 'lib-title', head).textContent = 'Watchlist';
  const statusEl = h('div', 'lib-focus', el);
  const count = h('div', 'lib-count', head);
  const controls = h('div', 'lib-controls', head);
  const refresh = h('div', 'btn focus', controls);
  refresh.textContent = 'Refresh';
  const mineBtn = h('div', 'btn watch-view hidden', controls);
  mineBtn.textContent = 'Mine';
  const houseBtn = h('div', 'btn watch-view hidden', controls);
  houseBtn.textContent = 'Household';
  const nightBtn = h('div', 'btn watch-view hidden', controls);
  nightBtn.textContent = 'Movie Night';
  const listsBtn = h('div', 'btn watch-view hidden', controls);
  listsBtn.textContent = 'Lists';
  const shareBtn = h('div', 'btn watch-share hidden', controls);
  shareBtn.textContent = 'Share: Off';
  const filterBtn = h('div', 'btn watch-filter hidden', controls);
  filterBtn.textContent = 'Filter';
  const findBtn = h('div', 'btn watch-find hidden', el);
  findBtn.textContent = 'Find something to watch';
  let onHeader = true;
  let onFind = false;
  let headIndex = 0;
  function headerButtons() {
    const list = [refresh];
    if (householdReady && isJellyfin() && !kidsOn()) {
      list.push(mineBtn, houseBtn, nightBtn, shareBtn);
      if (view === 'night') list.push(filterBtn);
    }
    if (listsReady && isJellyfin() && !kidsOn()) list.push(listsBtn);
    return list;
  }
  function paintFocus(on) {
    onHeader = on;
    if (!items.length) onFind = !on;
    else onFind = false;
    const buttons = headerButtons();
    if (headIndex >= buttons.length) headIndex = Math.max(0, buttons.length - 1);
    [refresh, mineBtn, houseBtn, nightBtn, shareBtn, filterBtn, listsBtn].forEach(btn => {
      toggleClass(btn, 'focus', false);
    });
    if (on && !onFind && buttons[headIndex]) toggleClass(buttons[headIndex], 'focus', true);
    toggleClass(findBtn, 'focus', onFind);
    grid.setActive(!on && !!items.length);
  }

  let raw = [];
  let items = [];
  let loaded = false;
  let generation = 0;
  let unsub = null;
  let unsubReq = null;
  let reqGen = 0;
  let companionError = '';
  let householdReady = false;
  let listsReady = false;
  let customLists = [];
  let openList = 0;
  let availByKey = {};
  let householdShared = false;
  let householdProfiles = [];
  let householdMe = null;
  let view = 'mine';
  // Which view `raw` was loaded for. A failed switch restores this, not the
  // last button press, so a second press cannot leave Mine rows under Household.
  let loadedView = 'mine';
  let shareBusy = false;
  let nightKind = 'all';
  let nightOverlap = false;
  let nightPlayable = false;
  let nightProfiles = null;
  let lastWho = '';
  let lastKids = false;
  let destroyed = false;

  const grid = new Grid({
    ...GRID_LAYOUT, captionH: 64,
    getItem: i => items[i],
    onFocus: item => setText(statusEl, detailLine(item)),
    onSelect: choose,
  });
  el.appendChild(grid.el);
  paintFocus(true);

  function identity() {
    const server = session.server;
    return server ? [server.kind, server.id, server.userId, session.user && session.user.uuid].join(':') : '';
  }

  function stale(who, kids, gen) {
    return gen !== generation || who !== identity() || kidsOn() !== kids || kidsOn();
  }

  function hideHousehold() {
    householdReady = false;
    householdShared = false;
    householdProfiles = [];
    householdMe = null;
    if (view !== 'mine') view = 'mine';
    nightProfiles = null;
    paintHouseholdControls();
  }

  function restoreLoadedView() {
    if (view !== loadedView) view = loadedView || 'mine';
  }

  function loadStillCurrent(who, kids, gen) {
    return gen === generation && who === identity() && kidsOn() === kids;
  }

  function householdCached() {
    return view !== 'mine'
      || (raw || []).some(r => r && (r.household || r.night))
      || (items || []).some(it => it && it.wl && (it.wl.household || it.wl.night));
  }

  // Kids mode must drop Household / Movie Night immediately, including rows
  // that were already painted or still sitting in raw after a view switch.
  function leaveHouseholdForKids() {
    if (!kidsOn()) return false;
    const cached = householdCached();
    hideHousehold();
    view = 'mine';
    loadedView = 'mine';
    if (cached) {
      raw = [];
      items = [];
    }
    return cached;
  }

  function paintHouseholdControls() {
    const show = householdReady && isJellyfin() && !kidsOn();
    toggleClass(mineBtn, 'hidden', !show);
    toggleClass(houseBtn, 'hidden', !show);
    toggleClass(nightBtn, 'hidden', !show);
    toggleClass(shareBtn, 'hidden', !show);
    toggleClass(filterBtn, 'hidden', !show || view !== 'night');
    toggleClass(listsBtn, 'hidden', !(listsReady && isJellyfin() && !kidsOn()));
    toggleClass(mineBtn, 'on', show && view === 'mine');
    toggleClass(houseBtn, 'on', show && view === 'household');
    toggleClass(nightBtn, 'on', show && view === 'night');
    toggleClass(listsBtn, 'on', listsReady && view === 'lists');
    if (listsReady && openList) {
      const current = customLists.filter(row => row.id === openList)[0];
      setText(listsBtn, current && current.name ? current.name : 'Lists');
    } else setText(listsBtn, 'Lists');
    setText(shareBtn, householdShared ? 'Share: On' : 'Share: Off');
    if (!show) headIndex = 0;
  }

  function detailLine(item) {
    if (!item) return '';
    if (view === 'household') return householdDetail(item, kidsOn());
    if (view === 'night') return movieNightDetail(item, kidsOn());
    return focusLine(item, kidsOn());
  }

  function emptyMessage() {
    if (companionError) return companionError;
    if (view === 'household') return 'No shared household titles yet.';
    if (view === 'night') return nightOverlap ? 'No overlapping Movie Night titles yet.' : 'No Movie Night picks yet.';
    if (view === 'lists') return 'This list is empty.';
    return 'Your Watchlist is empty. Search for a title to add it.';
  }

  function tiles() {
    const mapped = raw.map(r => {
      const readyHint = !!(r.playable || r.serverPlayable || r.ready_status === 'ready');
      const st = watchStatus(readyHint, downloads.find(r.source) || r.queued);
      const tile = Object.assign({}, r.source, r.playable || {});
      if (view === 'household') tile.note = householdNote(r, st.status);
      else if (view === 'night') tile.note = movieNightNote(r, st.status);
      else {
        const avail = availByKey[r.key];
        tile.note = st.status === 'ready' ? 'Ready'
          : avail && avail.status === 'waiting' ? 'Waiting for release'
          : avail && avail.status === 'available' ? 'Available to request'
          : avail && avail.status === 'in_library' ? 'In library'
          : st.status === 'waiting' && r.requested ? 'Requested'
          : st.status === 'waiting' && !r.requested && r.saved ? 'Saved'
          : st.label;
      }
      tile.status = st.status;
      tile.wlKey = r.key;
      tile.wl = r;
      return tile;
    });
    return view === 'mine' ? orderByStatus(mapped) : mapped;
  }

  function paint() {
    if (!loaded) return;
    if (kidsOn()) leaveHouseholdForKids();
    paintHouseholdControls();
    const prev = items[grid.index] && items[grid.index].wlKey;
    items = tiles();
    if (prev) {
      const i = items.findIndex(it => it.wlKey === prev);
      if (i >= 0) grid.index = i;
    }
    grid.setTotal(items.length);
    // Empty lists keep header focus. findBtn is only for Down from the header.
    paintFocus(onHeader);
    setText(count, String(items.length));
    setText(statusEl, items.length ? detailLine(grid.current()) : emptyMessage());
    setText(refresh, 'Refresh');
    toggleClass(findBtn, 'hidden', !!items.length);
  }

  function requestRecord(row) {
    const source = Object.assign({ catalog: true, arr: true }, row.item || {});
    const playable = row.state && row.state.status === 'ready' && row.state.playable ? row.state.playable : null;
    const queued = row.state && row.state.queue && !row.state.queue.estimated ? row.state.queue : null;
    return { key: row.key || source.ratingKey, source, playable, queued, requested: !!(row.state && row.state.status === 'requested'), canRemove: true };
  }

  async function loadPlex() {
    const { listWatchlist } = await import('../plex/discover.js');
    const list = await listWatchlist();
    const movies = list.filter(it => it.type === 'movie').map(catalogGuid).filter(Boolean);
    const shows = list.filter(it => it.type === 'show').map(catalogGuid).filter(Boolean);
    let matches = [];
    if (session.server && session.server.guidMatches) {
      const pair = await Promise.all([
        movies.length ? session.server.guidMatches(movies, 1).catch(() => []) : [],
        shows.length ? session.server.guidMatches(shows, 2).catch(() => []) : [],
      ]);
      matches = pair[0].concat(pair[1]);
    }
    const byGuid = indexMatches(matches);
    return list.map(it => {
      const playable = byGuid.get(catalogGuid(it)) || null;
      return { key: String(it.ratingKey), source: it, playable, queued: null, canRemove: true };
    });
  }

  function savedRecord(row) {
    const source = Object.assign({ catalog: true, arr: true, saved: true }, row);
    return { key: mediaKey(source) || source.ratingKey, source, playable: null, queued: null, saved: true, canRemove: true };
  }

  function householdRecord(row, watchlist) {
    const source = Object.assign(watchlist.savedCatalog(row), { saved: !!row.in_my_list });
    return {
      key: mediaKey(source) || source.ratingKey, source, playable: null, queued: null,
      saved: !!row.in_my_list, canRemove: !!row.in_my_list, household: true,
      saved_by: row.saved_by || [], saved_count: row.saved_count || (row.saved_by || []).length,
      in_my_list: !!row.in_my_list,
    };
  }

  function nightRecord(row, watchlist) {
    const source = Object.assign(watchlist.savedCatalog(row), { saved: true });
    return {
      key: mediaKey(source) || source.ratingKey, source, playable: null, queued: null,
      saved: true, canRemove: false, night: true,
      matched_profiles: row.matched_profiles || [], match_count: row.match_count || 0,
      ready_detail: row.ready_detail || '', ready_status: row.ready_status || '',
      nightMatch: !!row.nightMatch, serverPlayable: row.playable === true,
    };
  }

  async function resolvePlayable(rows, who, kids, gen) {
    await Promise.all((rows || []).map(async row => {
      if (!session.server || !session.server.findPlayable) return;
      const found = await session.server.findPlayable(row.source).catch(() => null);
      if (stale(who, kids, gen)) return;
      if (found && found.status === 'ready') row.playable = found.item;
    }));
  }

  function mergeJellyfin(saved, requested) {
    const byKey = new Map();
    (saved || []).forEach(row => { if (row && row.key) byKey.set(row.key, row); });
    (requested || []).forEach(row => {
      if (!row || !row.key) return;
      const prev = byKey.get(row.key);
      if (!prev) { byKey.set(row.key, row); return; }
      byKey.set(row.key, Object.assign({}, prev, row, {
        saved: true,
        source: Object.assign({}, prev.source, row.source, { saved: true }),
        playable: row.playable || prev.playable || null,
        queued: row.queued || prev.queued || null,
        canRemove: true,
      }));
    });
    return Array.from(byKey.values());
  }

  async function probeHousehold(who, kids, gen) {
    if (!isJellyfin() || kids || kidsOn()) {
      hideHousehold();
      return false;
    }
    try {
      const watchlist = await import('../plex/watchlist.js');
      if (!watchlist.jellyfinTrusted()) {
        hideHousehold();
        return false;
      }
      const data = await watchlist.nativeHouseholdProfiles();
      if (stale(who, kids, gen)) return false;
      householdMe = data && data.me ? data.me : null;
      householdProfiles = (data && data.profiles) || [];
      householdShared = !!(householdMe && householdMe.shared);
      householdReady = true;
      paintHouseholdControls();
      return true;
    } catch (e) {
      if (stale(who, kids, gen)) return false;
      hideHousehold();
      if (e && (e.status === 401 || e.status === 403)) {
        companionError = companionError || e.message || 'Jellyfin watchlist authorization failed';
      }
      return false;
    }
  }

  async function loadJellyfin() {
    const who = identity();
    const kids = kidsOn();
    const { currentRequests } = await import('../plex/requests.js');
    const requested = currentRequests().map(requestRecord);
    if (kids) {
      hideHousehold();
      return requested;
    }
    let saved = [];
    companionError = '';
    try {
      const watchlist = await import('../plex/watchlist.js');
      if (watchlist.jellyfinTrusted()) {
        const rows = await watchlist.nativeList();
        if (who !== identity() || kidsOn()) return requested;
        saved = (rows || []).map(row => savedRecord(watchlist.savedCatalog(row)));
        try {
          const avail = await watchlist.nativeAvailability();
          availByKey = {};
          (avail || []).forEach(item => {
            const key = item.kind === 'show' ? 'show:tvdb:' + item.tvdb : 'movie:tmdb:' + item.tmdb;
            availByKey[key] = item;
          });
        } catch (e) {
          if (e && e.status !== 404) availByKey = {};
        }
        try {
          customLists = await watchlist.nativeLists();
          listsReady = true;
        } catch (e) {
          listsReady = false;
          customLists = [];
          if (view === 'lists') view = 'mine';
        }
        await Promise.all(saved.map(async row => {
          if (!session.server || !session.server.findPlayable) return;
          const found = await session.server.findPlayable(row.source).catch(() => null);
          if (found && found.status === 'ready') row.playable = found.item;
        }));
      }
    } catch (e) {
      // Authorization failures do not fall back to another request API.
      // Old or offline companions still keep the local request list.
      saved = [];
      if (e && (e.status === 401 || e.status === 403)) {
        companionError = e.message || 'Jellyfin watchlist authorization failed';
      }
    }
    if (who !== identity() || kidsOn()) return requested;
    return mergeJellyfin(saved, requested);
  }

  async function loadCustomList() {
    const watchlist = await import('../plex/watchlist.js');
    if (!openList && customLists.length) openList = customLists[0].id;
    if (!openList) return [];
    const rows = await watchlist.nativeListItems(openList);
    return (rows || []).map(row => savedRecord(watchlist.savedCatalog(row)));
  }

  async function loadHousehold(who, kids, gen) {
    const watchlist = await import('../plex/watchlist.js');
    const data = await watchlist.nativeHouseholdList();
    if (stale(who, kids, gen)) return [];
    const rows = ((data && data.items) || []).map(row => householdRecord(row, watchlist));
    await resolvePlayable(rows, who, kids, gen);
    if (stale(who, kids, gen)) return [];
    return rows;
  }

  function selectedNightProfiles() {
    if (nightProfiles && nightProfiles.length) return nightProfiles;
    return null;
  }

  async function loadMovieNight(who, kids, gen) {
    const watchlist = await import('../plex/watchlist.js');
    const opts = { kind: nightKind, playable: nightPlayable };
    const picked = selectedNightProfiles();
    if (picked) opts.profiles = picked;
    const data = await watchlist.nativeMovieNight(opts);
    if (stale(who, kids, gen)) return [];
    let rows = orderMovieNight(data && data.matches, data && data.items);
    if (nightOverlap) rows = rows.filter(r => r.nightMatch || r.match_count >= 2);
    rows = rows.map(row => nightRecord(row, watchlist));
    await resolvePlayable(rows, who, kids, gen);
    if (stale(who, kids, gen)) return [];
    return rows;
  }

  async function load() {
    if (destroyed) return;
    const gen = ++generation;
    const who = identity();
    const kids = kidsOn();
    if (loaded && lastWho && who !== lastWho) {
      raw = [];
      items = [];
      loadedView = view;
    }
    lastWho = who;
    lastKids = kids;
    if (!loaded) setText(statusEl, 'Loading…');
    try {
      if (!isJellyfin()) {
        hideHousehold();
        const list = await loadPlex();
        if (gen !== generation) return;
        if (!loadStillCurrent(who, kids, gen)) {
          load();
          return;
        }
        const first = !loaded;
        raw = list;
        loaded = true;
        loadedView = 'mine';
        if (first && list.length && !rail.isOpen()) onHeader = false;
        paint();
        return;
      }
      if (kids || kidsOn()) {
        leaveHouseholdForKids();
        hideHousehold();
        view = 'mine';
        if (loaded) paint();
        const list = await loadJellyfin();
        if (gen !== generation) return;
        if (!loadStillCurrent(who, kids, gen)) {
          load();
          return;
        }
        if (kidsOn()) leaveHouseholdForKids();
        raw = list;
        loaded = true;
        loadedView = 'mine';
        paint();
        return;
      }
      await probeHousehold(who, kids, gen);
      if (gen !== generation) return;
      if (!loadStillCurrent(who, kids, gen)) {
        load();
        return;
      }
      if (kidsOn()) {
        leaveHouseholdForKids();
        if (loaded) paint();
        const mine = await loadJellyfin();
        if (gen !== generation) return;
        if (!loadStillCurrent(who, kids, gen)) {
          load();
          return;
        }
        raw = mine;
        loaded = true;
        loadedView = 'mine';
        paint();
        return;
      }
      if (!householdReady) view = 'mine';
      let list;
      if (view === 'household' && householdReady) list = await loadHousehold(who, kids, gen);
      else if (view === 'night' && householdReady) list = await loadMovieNight(who, kids, gen);
      else if (view === 'lists' && listsReady) list = await loadCustomList();
      else list = await loadJellyfin();
      if (gen !== generation) return;
      if (kidsOn() || kidsOn() !== kids) {
        leaveHouseholdForKids();
        if (loaded) paint();
        list = await loadJellyfin();
        if (gen !== generation) return;
        view = 'mine';
      }
      if (!loadStillCurrent(who, kids, gen)) {
        load();
        return;
      }
      const first = !loaded;
      raw = list;
      loaded = true;
      loadedView = view;
      if (first && list.length && !rail.isOpen()) onHeader = false;
      paint();
    } catch (e) {
      if (gen !== generation) return;
      if (!loadStillCurrent(who, kids, gen)) {
        load();
        return;
      }
      error('watchlist failed', e);
      loaded = true;
      if (kidsOn()) leaveHouseholdForKids();
      if (view !== 'mine' && e && e.status === 404) {
        hideHousehold();
        view = 'mine';
        load();
        return;
      }
      restoreLoadedView();
      paintHouseholdControls();
      paint();
      if (!items.length) paintFocus(true);
      setText(statusEl, 'Couldn\'t load your watchlist (' + (e.message || e) + ').');
      setText(refresh, 'Retry');
    }
  }

  function refreshRequests() {
    const gen = generation;
    const rGen = reqGen;
    const who = identity();
    if (view !== 'mine' || kidsOn()) {
      load();
      return;
    }
    loadJellyfin().then(list => {
      if (view !== 'mine' || kidsOn() || gen !== generation || rGen !== reqGen || who !== identity()) return;
      raw = list;
      loaded = true;
      loadedView = 'mine';
      paint();
    }).catch(() => {});
  }

  function choose(tile) {
    const row = tile && tile.wl;
    if (!row) return;
    if (row.playable) {
      const item = Object.assign({}, row.playable);
      if (!item.type) item.type = row.source && row.source.type;
      if (!item.title) item.title = row.source && row.source.title;
      openItem(item);
      return;
    }
    if (row.source && playbackBlocked(row.source)) {
      notice('Kids mode is on. This is above the rating.');
      return;
    }
    if (row.source && (row.source.catalog || row.source.arr || row.saved || row.household || row.night)) {
      openCatalog(row.source);
      return;
    }
    notice('Still waiting');
  }

  function removable() {
    const it = items[grid.index];
    return it && it.wl && it.wl.canRemove ? it : null;
  }

  async function remove(tile) {
    const row = tile.wl;
    try {
      if (isJellyfin()) {
        const { forgetRequest } = await import('../plex/requests.js');
        const watchlist = await import('../plex/watchlist.js');
        let removed = false;
        if (row.saved && watchlist.jellyfinTrusted()) {
          await watchlist.nativeRemove(row.source);
          removed = true;
        }
        if (forgetRequest(row.source)) removed = true;
        if (!removed) { notice('Couldn\'t remove that'); return; }
        notice('Removed from your list');
        refreshRequests();
        return;
      }
      const { removeFromWatchlist } = await import('../plex/discover.js');
      await removeFromWatchlist(row.source.ratingKey);
      raw = raw.filter(r => r.key !== row.key);
      paint();
      notice('Removed from your Watchlist');
    } catch (e) {
      notice('Couldn\'t remove it (' + (e.message || e) + ')');
    }
  }

  function askRemove() {
    const tile = removable();
    if (!tile) return;
    picker.open(tile.title || 'Watchlist', [
      { label: 'Remove from Watchlist', value: 'remove' },
    ], v => { if (v === 'remove') remove(tile); });
  }

  async function toggleShare() {
    if (!householdReady || shareBusy || kidsOn() || !isJellyfin()) return;
    const gen = generation;
    const who = identity();
    const kids = kidsOn();
    shareBusy = true;
    try {
      const watchlist = await import('../plex/watchlist.js');
      if (!watchlist.jellyfinTrusted() || stale(who, kids, gen)) {
        if (kidsOn()) {
          leaveHouseholdForKids();
          if (loaded) paint();
          load();
        }
        return;
      }
      const next = !householdShared;
      const data = await watchlist.nativeHouseholdShare(next);
      if (who !== identity() || kidsOn()) {
        if (kidsOn()) {
          leaveHouseholdForKids();
          if (loaded) paint();
          load();
        }
        return;
      }
      householdShared = data && data.shared != null ? !!data.shared : next;
      paintHouseholdControls();
      // Refresh can bump generation while the POST is in flight. Keep the
      // server result on the label, then reload so a stale probe cannot
      // paint Share: Off after the server already turned sharing on.
      if (stale(who, kids, gen)) {
        if (!destroyed) load();
        return;
      }
      await probeHousehold(who, kids, generation);
      if (who !== identity() || kidsOn()) {
        leaveHouseholdForKids();
        hideHousehold();
        raw = [];
        items = [];
        paint();
        if (kidsOn()) load();
        return;
      }
      load();
    } catch (e) {
      if (who !== identity() || kidsOn()) {
        if (kidsOn()) {
          leaveHouseholdForKids();
          if (loaded) paint();
          load();
        }
        return;
      }
      if (e && e.status === 404) {
        hideHousehold();
        view = 'mine';
        load();
        return;
      }
      notice('Couldn\'t update sharing (' + (e.message || e) + ')');
    } finally {
      shareBusy = false;
    }
  }

  function nightMemberOptions() {
    const selected = nightProfiles;
    const allOn = !selected;
    const opts = [{ label: 'All members', value: 'members:all', on: allOn, focus: allOn }];
    (householdProfiles || []).forEach(p => {
      const id = p && (p.profile || p.id);
      if (!id) return;
      const on = !!(selected && selected.indexOf(id) >= 0);
      opts.push({
        label: (p.name || 'Member') + (p.is_me ? ' · You' : ''),
        value: 'member:' + id,
        on: on,
        detail: p.saved_count != null ? p.saved_count + ' saved' : '',
      });
    });
    return opts;
  }

  function openNightFilter() {
    const opts = [
      { label: nightOverlap ? 'Show all picks' : 'Overlap only', value: 'overlap' },
      { label: nightPlayable ? 'Any availability' : 'Playable only', value: 'playable' },
      { label: nightKind === 'movie' ? 'All kinds' : 'Movies', value: 'kind:movie' },
      { label: nightKind === 'show' ? 'All kinds' : 'Shows', value: 'kind:show' },
      { label: 'Members', value: 'members', detail: nightProfiles ? nightProfiles.length + ' selected' : 'All opted-in members' },
      { label: 'Pick one', value: 'pick' },
    ];
    picker.open('Movie Night', opts, v => {
      if (v === 'overlap') nightOverlap = !nightOverlap;
      else if (v === 'playable') nightPlayable = !nightPlayable;
      else if (v === 'kind:movie') nightKind = nightKind === 'movie' ? 'all' : 'movie';
      else if (v === 'kind:show') nightKind = nightKind === 'show' ? 'all' : 'show';
      else if (v === 'members') {
        picker.open('Members', nightMemberOptions(), id => {
          if (id === 'members:all') nightProfiles = null;
          else if (id && String(id).indexOf('member:') === 0) {
            const key = String(id).slice(7);
            const cur = nightProfiles ? nightProfiles.slice() : [];
            const at = cur.indexOf(key);
            if (at >= 0) cur.splice(at, 1);
            else cur.push(key);
            nightProfiles = cur.length ? cur : null;
          }
          load();
        });
        return;
      } else if (v === 'pick') {
        pickNight();
        return;
      }
      load();
    });
  }

  function pickNight() {
    const pool = items.filter(it => it.status === 'ready' || (it.wl && it.wl.nightMatch));
    const list = pool.length ? pool : items;
    if (!list.length) { notice('Nothing to pick yet'); return; }
    const tile = list[Math.floor(Math.random() * list.length)];
    const i = items.indexOf(tile);
    if (i >= 0) {
      grid.focusIndex(i);
      paintFocus(false);
      setText(statusEl, detailLine(tile));
    }
    choose(tile);
  }

  function cycleLists() {
    if (!customLists.length) {
      notice('No custom lists yet');
      return;
    }
    const ids = customLists.map(row => row.id);
    const at = ids.indexOf(openList);
    openList = ids[(at + 1) % ids.length];
    switchView('lists');
  }

  function switchView(next) {
    if (view === next) {
      load();
      return;
    }
    view = next;
    paintHouseholdControls();
    load();
  }

  function activateHeader() {
    const buttons = headerButtons();
    const btn = buttons[headIndex] || refresh;
    if (btn === refresh) load();
    else if (btn === mineBtn) switchView('mine');
    else if (btn === houseBtn) switchView('household');
    else if (btn === nightBtn) switchView('night');
    else if (btn === listsBtn) cycleLists();
    else if (btn === shareBtn) toggleShare();
    else if (btn === filterBtn) openNightFilter();
  }

  function onDownloads() {
    if (kidsOn() && leaveHouseholdForKids()) {
      load();
      return;
    }
    paint();
  }

  function openRail() {
    rail.openRail();
    toggleClass(el, 'rail-open', true);
  }

  if (session.server && session.server.sections) {
    session.server.sections().then(list => rail.setSections(list || []), () => {});
  }
  load();

  return {
    el,
    name: 'watchlist',
    crumb: 'Watchlist',
    onShow() {
      ambience.restore();
      rail.paintWho();
      rail.syncServer();
      dress(el);
      if (!unsub) unsub = downloads.subscribe(onDownloads);
      if (isJellyfin()) {
        const mine = ++reqGen;
        import('../plex/requests.js').then(m => {
          if (mine !== reqGen) return;
          unsubReq = m.subscribeRequests(refreshRequests);
        }).catch(() => {});
      }
      if (identity() !== lastWho || kidsOn() !== lastKids) load();
    },
    onHide() {
      reqGen++;
      if (unsub) { unsub(); unsub = null; }
      if (unsubReq) { unsubReq(); unsubReq = null; }
    },
    destroy() {
      destroyed = true;
      generation++;
      reqGen++;
      rail.destroy();
      if (unsub) unsub();
      if (unsubReq) unsubReq();
    },
    wantsHold() { return !onHeader && !picker.isOpen && !rail.isOpen() && !!removable(); },
    onKey(action) {
      if (picker.isOpen) return picker.onKey(action);
      if (rail.isOpen()) {
        const handled = rail.onKey(action);
        toggleClass(el, 'rail-open', rail.isOpen());
        return handled !== false;
      }
      if (onFind) {
        if (action === 'up') paintFocus(true);
        else if (action === 'enter') router.open(() => import('./search.js').then(m => m.SearchScreen), { mode: 'destination' });
        return action !== 'back';
      }
      if (onHeader) {
        if (action === 'up') openRail();
        else if (action === 'down' && items.length) paintFocus(false);
        else if (action === 'down' && !items.length) paintFocus(false);
        else if (action === 'left') {
          headIndex = Math.max(0, headIndex - 1);
          paintFocus(true);
        } else if (action === 'right') {
          headIndex = Math.min(headerButtons().length - 1, headIndex + 1);
          paintFocus(true);
        } else if (action === 'enter') activateHeader();
        return action !== 'back';
      }
      if (action === 'hold') { askRemove(); return true; }
      switch (action) {
        case 'left': grid.move(-1, 0); return true;
        case 'right': grid.move(1, 0); return true;
        case 'up': if (grid.index >= grid.cols) grid.move(0, -1); else paintFocus(true); return true;
        case 'down': grid.move(0, 1); return true;
        case 'enter':
          grid.select();
          return true;
        case 'back': return false;
      }
      return false;
    },
  };
}
