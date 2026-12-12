// What you've queued. Plex: the Discover Watchlist. Jellyfin has no watchlist,
// so this is the requests this TV sent through watchlist-sync. Download
// progress comes from the same companion; without it the list still shows.
import { h, setText, toggleClass } from '../util/dom.js';
import { Rail, mountClock } from '../ui/rail.js';
import { dress } from '../ui/season.js';
import { activateRail, openItem, openCatalog } from '../nav.js';
import { Grid } from '../ui/grid.js';
import { Picker } from '../ui/picker.js';
import { useAmbience } from '../ui/backdrop.js';
import { session, isJellyfin } from '../session.js';
import { playbackBlocked } from '../util/kids.js';
import { notice } from '../ui/notice.js';
import { error } from '../util/log.js';
import * as downloads from '../plex/downloads.js';
import { watchStatus, orderByStatus } from '../util/pick.js';

const GRID_TOP = 168;
const GRID_H = 880;
const GRID_COLS = 7;
const GRID_GAP_X = 28;
const GRID_GAP_Y = 18;
const GRID_CAP = 58;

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
  const stopClock = mountClock(el);
  const rail = Rail(el, { current: 'watchlist', onActivate: activateRail });
  const ambience = useAmbience();
  const picker = new Picker(el);
  const head = h('header', 'lib-head', el);
  h('h1', 'lib-title', head).textContent = 'Watchlist';
  const statusEl = h('div', 'lib-focus', el);
  // With nothing in the grid, OK loads again: this button shows that it will.
  const retryBtn = h('div', 'btn focus grid-retry hidden', el);
  const showRetry = label => { setText(retryBtn, label || ''); toggleClass(retryBtn, 'hidden', !label); };

  let raw = [];
  let items = [];
  let loaded = false;
  let generation = 0;
  let unsub = null;
  let unsubReq = null;
  let reqGen = 0;

  const grid = new Grid({
    cols: GRID_COLS, gapX: GRID_GAP_X, gapY: GRID_GAP_Y, captionH: GRID_CAP,
    top: GRID_TOP, height: GRID_H, total: 0,
    getItem: i => items[i],
    onSelect: choose,
  });
  el.appendChild(grid.el);

  function tiles() {
    return orderByStatus(raw.map(r => {
      const st = watchStatus(!!r.playable, downloads.find(r.source) || r.queued);
      const tile = Object.assign({}, r.source, r.playable || {});
      tile.note = st.label;
      tile.status = st.status;
      tile.wlKey = r.key;
      tile.wl = r;
      return tile;
    }));
  }

  function paint(reset) {
    if (!loaded) return;
    const prev = !reset && items[grid.index] && items[grid.index].wlKey;
    items = tiles();
    if (reset) grid.index = 0;
    grid.setTotal(items.length);
    grid.setActive(items.length > 0);
    toggleClass(grid.ring, 'on', items.length > 0);
    if (!items.length) { setText(statusEl, 'Nothing queued yet'); showRetry('Refresh'); return; }
    setText(statusEl, '');
    showRetry('');
    if (prev) {
      const i = items.findIndex(it => it.wlKey === prev);
      if (i >= 0 && i !== grid.index) grid.focusIndex(i);
    }
  }

  function requestRecord(row) {
    const source = Object.assign({ catalog: true, arr: true }, row.item || {});
    const playable = row.state && row.state.status === 'ready' && row.state.playable ? row.state.playable : null;
    const queued = row.state && row.state.queue && !row.state.queue.estimated ? row.state.queue : null;
    return { key: row.key || source.ratingKey, source, playable, queued, canRemove: true };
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

  async function loadJellyfin() {
    const { currentRequests } = await import('../plex/requests.js');
    return currentRequests().map(requestRecord);
  }

  async function load() {
    const gen = ++generation;
    if (!loaded) setText(statusEl, 'Loading…');
    try {
      raw = isJellyfin() ? await loadJellyfin() : await loadPlex();
      if (gen !== generation) return;
      loaded = true;
      paint(true);
    } catch (e) {
      if (gen !== generation) return;
      error('watchlist failed', e);
      loaded = true;
      raw = [];
      items = [];
      grid.setTotal(0);
      setText(statusEl, 'Couldn\'t load your watchlist (' + (e.message || e) + ').');
      showRetry('Try again');
    }
  }

  function refreshRequests() {
    import('../plex/requests.js').then(m => {
      if (!isJellyfin()) return;
      raw = m.currentRequests().map(requestRecord);
      loaded = true;
      paint(false);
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
    if (row.source && (row.source.catalog || row.source.arr)) { openCatalog(row.source); return; }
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
        if (!forgetRequest(row.source)) { notice('Couldn\'t remove that'); return; }
        notice('Removed from your list');
        refreshRequests();
        return;
      }
      const { removeFromWatchlist } = await import('../plex/discover.js');
      await removeFromWatchlist(row.source.ratingKey);
      raw = raw.filter(r => r.key !== row.key);
      paint(false);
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
    onShow() {
      ambience.restore();
      rail.paintWho();
      rail.syncServer();
      dress(el);
      if (!unsub) unsub = downloads.subscribe(() => paint(false));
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
      stopClock();
      rail.destroy();
      if (unsub) unsub();
      if (unsubReq) unsubReq();
    },
    wantsHold() { return !picker.isOpen && !rail.isOpen() && !!removable(); },
    onKey(action) {
      if (picker.isOpen) return picker.onKey(action);
      if (rail.isOpen()) {
        const handled = rail.onKey(action);
        toggleClass(el, 'rail-open', rail.isOpen());
        return handled !== false;
      }
      if (action === 'hold') { askRemove(); return true; }
      switch (action) {
        case 'left': if (!grid.move(-1, 0)) openRail(); return true;
        case 'right': grid.move(1, 0); return true;
        case 'up': if (grid.index >= grid.cols) grid.move(0, -1); return true;
        case 'down': grid.move(0, 1); return true;
        case 'enter':
          if (!items.length) { loaded = false; load(); return true; }
          grid.select();
          return true;
        case 'back': return false;
      }
      return false;
    },
  };
}
