// What you've queued. Plex: the Discover Watchlist. Jellyfin has no watchlist,
// so this is the requests this TV sent through watchlist-sync. Download
// progress comes from the same companion; without it the list still shows.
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

export function WatchlistScreen() {
  const el = h('div', 'screen library');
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
  const findBtn = h('div', 'btn watch-find hidden', el);
  findBtn.textContent = 'Find something to watch';
  let onHeader = true;
  let onFind = false;
  function paintFocus(on) {
    onHeader = on;
    if (!items.length) onFind = !on;
    else onFind = false;
    toggleClass(refresh, 'focus', on && !onFind);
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

  const grid = new Grid({
    ...GRID_LAYOUT, captionH: 64,
    getItem: i => items[i],
    onFocus: item => setText(statusEl, focusLine(item, kidsOn())),
    onSelect: choose,
  });
  el.appendChild(grid.el);
  paintFocus(true);

  function tiles() {
    return orderByStatus(raw.map(r => {
      const st = watchStatus(!!r.playable, downloads.find(r.source) || r.queued);
      const tile = Object.assign({}, r.source, r.playable || {});
      tile.note = st.status === 'ready' ? 'Ready'
        : st.status === 'waiting' && r.requested ? 'Requested'
        : st.status === 'waiting' && !r.requested && r.saved ? 'Saved'
        : st.label;
      tile.status = st.status;
      tile.wlKey = r.key;
      tile.wl = r;
      return tile;
    }));
  }

  function paint() {
    if (!loaded) return;
    const prev = items[grid.index] && items[grid.index].wlKey;
    items = tiles();
    if (prev) {
      const i = items.findIndex(it => it.wlKey === prev);
      if (i >= 0) grid.index = i;
    }
    grid.setTotal(items.length);
    paintFocus(onHeader || !items.length);
    setText(count, String(items.length));
    setText(statusEl, items.length ? focusLine(grid.current(), kidsOn())
      : companionError || 'Your Watchlist is empty. Search for a title to add it.');
    setText(refresh, 'Refresh');
    toggleClass(findBtn, 'hidden', !!items.length);
    if (!items.length) paintFocus(false);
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

  function identity() {
    const server = session.server;
    return server ? [server.kind, server.id, server.userId, session.user && session.user.uuid].join(':') : '';
  }

  function savedRecord(row) {
    const source = Object.assign({ catalog: true, arr: true, saved: true }, row);
    return { key: mediaKey(source) || source.ratingKey, source, playable: null, queued: null, saved: true, canRemove: true };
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

  async function loadJellyfin() {
    const who = identity();
    const kids = kidsOn();
    const { currentRequests } = await import('../plex/requests.js');
    const requested = currentRequests().map(requestRecord);
    if (kids) return requested;
    let saved = [];
    companionError = '';
    try {
      const watchlist = await import('../plex/watchlist.js');
      if (watchlist.jellyfinTrusted()) {
        const rows = await watchlist.nativeList();
        if (who !== identity() || kidsOn()) return requested;
        saved = (rows || []).map(row => savedRecord(watchlist.savedCatalog(row)));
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

  async function load() {
    const gen = ++generation;
    if (!loaded) setText(statusEl, 'Loading…');
    try {
      const list = isJellyfin() ? await loadJellyfin() : await loadPlex();
      if (gen !== generation) return;
      const first = !loaded;
      raw = list;
      loaded = true;
      if (first && list.length && !rail.isOpen()) onHeader = false;
      paint();
    } catch (e) {
      if (gen !== generation) return;
      error('watchlist failed', e);
      loaded = true;
      if (!items.length) paintFocus(true);
      setText(statusEl, 'Couldn\'t load your watchlist (' + (e.message || e) + ').');
      setText(refresh, 'Retry');
    }
  }

  function refreshRequests() {
    const gen = reqGen;
    const who = identity();
    loadJellyfin().then(list => {
      if (!isJellyfin() || gen !== reqGen || who !== identity()) return;
      raw = list;
      loaded = true;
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
    if (row.source && (row.source.catalog || row.source.arr || row.saved)) { openCatalog(row.source); return; }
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
      if (!unsub) unsub = downloads.subscribe(() => paint());
      if (isJellyfin()) {
        const mine = ++reqGen;
        import('../plex/requests.js').then(m => {
          if (mine !== reqGen) return;
          unsubReq = m.subscribeRequests(refreshRequests);
        }).catch(() => {});
      }
    },
    onHide() {
      reqGen++;
      if (unsub) { unsub(); unsub = null; }
      if (unsubReq) { unsubReq(); unsubReq = null; }
    },
    destroy() {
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
        else if (action === 'enter') load();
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
