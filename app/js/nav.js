// Where selecting things goes. Kept in one place so screens don't import each other.
// Screens you open now and then (search, settings, a person, the catalog) load
// on first use, so starting the app reads less code.
import * as router from './router.js';
import { session } from './session.js';
import { notice } from './ui/notice.js';
import { playbackBlocked } from './util/kids.js';
import * as mediadash from './plex/mediadash.js';

function aboveRating(item) {
  if (!playbackBlocked(item)) return false;
  notice('Kids mode is on. This is above the rating.');
  return true;
}

function loadDetail(item, opts) {
  if (aboveRating(item)) return;
  return import('./screens/detail.js').then(m => () => {
    if (!aboveRating(item)) return m.DetailScreen(item, opts);
  });
}

function loadPlayer(item, opts) {
  if (aboveRating(item)) return;
  return import('./screens/player.js').then(m => () => {
    if (!aboveRating(item)) return m.PlayerScreen(item, opts);
  });
}

function loadItem(item) {
  return item.type === 'clip' ? loadPlayer(item) : loadDetail(item);
}

export function openItem(item) {
  return router.open(() => loadItem(item));
}

export function playItem(item, opts) {
  // Play on a show means "the next episode"; the detail screen resolves it.
  if (item.type === 'show' || item.type === 'season') {
    return router.open(() => loadDetail(item, { autoplay: true }));
  }
  return router.open(() => loadPlayer(item, opts));
}

function sectionKey(section) {
  return section && section.key != null ? String(section.key) : '';
}

function openLibrary(section) {
  return router.open(() => import('./screens/library.js').then(m => () => {
    const screen = m.LibraryScreen(section);
    screen.sectionKey = sectionKey(section);
    return screen;
  }), { mode: 'destination' });
}

// Home pops back to Home; top-level destinations replace any prior destination
// above Home. Profile pushes Who's watching over the current screen.
export function activateRail(n) {
  if (!n) return;
  router.cancelPending();
  if (n.id === 'home') { router.popTo('home'); return; }
  if (n.id === 'profile') return openUsers();
  const cur = router.top();
  if (n.id === 'section') {
    if (cur && cur.name === 'library' && cur.sectionKey === sectionKey(n.section)) return;
    return openLibrary(n.section);
  }
  if (cur && cur.name === n.id) return;
  if (router.popTo(n.id)) return;
  if (n.id === 'watchlist') return router.open(() => import('./screens/watchlist.js').then(m => m.WatchlistScreen), { mode: 'destination' });
  if (n.id === 'server') return openServer();
  if (n.id === 'search') return router.open(() => import('./screens/search.js').then(m => m.SearchScreen), { mode: 'destination' });
  if (n.id === 'settings') return router.open(() => import('./screens/settings.js').then(m => m.SettingsScreen), { mode: 'destination' });
}

export function openUsers(onDone) {
  return router.open(() => import('./screens/users.js').then(m => () => m.UsersScreen({ onDone })), onDone
    ? { mode: 'reset', onError: onDone }
    : undefined);
}

function serverAllowed() {
  if (mediadash.allowed()) return true;
  notice('Server isn\'t available');
  return false;
}

function openServer() {
  return router.open(() => {
    if (!serverAllowed()) return;
    return import('./screens/server.js').then(m => () => {
      if (serverAllowed()) return m.ServerScreen();
    });
  }, { mode: 'destination' });
}

export function openPerson(person) {
  return router.open(() => import('./screens/person.js').then(m => () => m.PersonScreen(person)));
}

function loadCatalog(item) {
  if (session.server && session.server.kind === 'jellyfin' && !item.arr) {
    notice('Set up Orama Server (Settings › Downloads) to request titles', 4000);
    return;
  }
  return import('./screens/catalog.js').then(m => () => m.CatalogScreen(item));
}

export function openCatalog(item) {
  return router.open(() => loadCatalog(item));
}

// Keep title lookup and screen loading part of the same navigation.
export function openCatalogLookup({ title, year, kind, id }) {
  return router.open(async isCurrent => {
    const type = kind === 'show' ? 'show' : 'movie';
    const server = session.server;
    if (server && server.kind === 'jellyfin') {
      // No catalog on Jellyfin: look in the library, then try Radarr/Sonarr.
      const hubs = await server.search(title);
      if (!isCurrent()) return;
      const all = [].concat(...hubs.map(hb => hb.Metadata || []));
      const m = all.find(x => x.type === type && (!year || Math.abs((x.year || 0) - year) <= 1));
      if (m) return loadItem(m);
      const { lookup, baseUrl } = await import('./plex/watchlist.js');
      if (!isCurrent()) return;
      const found = baseUrl() ? await lookup(type, id ? { id } : { q: title }).catch(() => null) : null;
      if (!isCurrent()) return;
      const c = (found || []).find(x => !year || !x.year || Math.abs(x.year - year) <= 1);
      if (c) return loadCatalog(c);
      notice(title + ' isn\'t on ' + (server.name || 'this server') + ' yet', 4000);
      return;
    }
    const { search } = await import('./plex/discover.js');
    if (!isCurrent()) return;
    const found = await search(title, { limit: 10 });
    if (!isCurrent()) return;
    const m = found.find(x => x.type === type && (!year || Math.abs((x.year || 0) - year) <= 1)) || found.find(x => x.type === type);
    if (m) return loadCatalog(m);
  });
}
