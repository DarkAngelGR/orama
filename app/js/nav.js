// Where selecting things goes. Kept in one place so screens don't import each other.
// Screens you open now and then (search, settings, a person, the catalog) load
// on first use, so starting the app reads less code.
import * as router from './router.js';
import { DetailScreen } from './screens/detail.js';
import { LibraryScreen } from './screens/library.js';
import { PlayerScreen } from './screens/player.js';
import { session } from './session.js';
import { notice } from './ui/notice.js';
import { playbackBlocked } from './util/kids.js';
import * as mediadash from './plex/mediadash.js';

function aboveRating(item) {
  if (!playbackBlocked(item)) return false;
  notice('Kids mode is on. This is above the rating.');
  return true;
}

export function openItem(item) {
  if (item.type === 'clip') { playItem(item); return; }
  if (aboveRating(item)) return;
  router.push(DetailScreen(item));
}

export function playItem(item, opts) {
  if (aboveRating(item)) return;
  if (item.type === 'show' || item.type === 'season') {
    // Play on a show means "the next episode"; the detail screen resolves it.
    router.push(DetailScreen(item, { autoplay: true }));
    return;
  }
  router.push(PlayerScreen(item, opts || {}));
}

export function openLibrary(section) {
  const s = LibraryScreen(section);
  s.sectionKey = section && section.key != null ? String(section.key) : '';
  router.setDestination(s);
}

// Rail OK. Home pops back to Home; top-level destinations replace any prior
// destination above Home (reselecting the current destination restores it
// without re-pushing); Profile pushes Who's watching over the current screen.
export function activateRail(n) {
  if (!n) return;
  if (n.id === 'home') { router.popTo('home'); return; }
  if (n.id === 'profile') { openUsers(); return; }
  const cur = router.top();
  if (n.id === 'section') {
    const key = n.section && n.section.key != null ? String(n.section.key) : '';
    if (cur && cur.name === 'library' && cur.sectionKey === key) return;
    openLibrary(n.section);
    return;
  }
  if (cur && cur.name === n.id) return;
  if (router.popTo(n.id)) return;
  if (n.id === 'watchlist') { openWatchlist(); return; }
  if (n.id === 'server') { openServer(); return; }
  if (n.id === 'search') { openSearch(); return; }
  if (n.id === 'settings') openSettings();
}

export function openUsers() {
  router.pushAsync(() => import('./screens/users.js').then(m => m.UsersScreen()));
}

export function openWatchlist() {
  router.pushAsync(() => import('./screens/watchlist.js').then(m => m.WatchlistScreen()), { destination: true });
}

export function openServer() {
  if (!mediadash.allowed()) {
    notice('Server isn\'t available');
    return;
  }
  router.pushAsync(() => import('./screens/server.js').then(m => m.ServerScreen()), { destination: true });
}

export function openSearch() {
  router.pushAsync(() => import('./screens/search.js').then(m => m.SearchScreen()), { destination: true });
}

export function openSettings() {
  router.pushAsync(() => import('./screens/settings.js').then(m => m.SettingsScreen()), { destination: true });
}

// A title from Plex's catalog that isn't on your server.
export function openPerson(person) {
  router.pushAsync(() => import('./screens/person.js').then(m => m.PersonScreen(person)));
}

// A title's catalog page (details, Add to Watchlist), found by title and year.
// A second lookup, or leaving the screen, drops the one already in flight.
let lookupGen = 0;
export async function openCatalogLookup({ title, year, kind, id }) {
  const gen = ++lookupGen;
  const from = router.top();
  const still = () => gen === lookupGen && router.top() === from;
  try {
    if (session.server && session.server.kind === 'jellyfin') {
      // No catalog on Jellyfin: open it from the library if it's there already.
      const type = kind === 'show' ? 'show' : 'movie';
      const hubs = await session.server.search(title);
      if (!still()) return false;
      const all = [].concat(...hubs.map(hb => hb.Metadata || []));
      const m = all.find(x => x.type === type && (!year || Math.abs((x.year || 0) - year) <= 1));
      if (m) { openItem(m); return true; }
      // Not there yet: Radarr/Sonarr's record, to request it.
      const { lookup, baseUrl } = await import('./plex/watchlist.js');
      if (!still()) return false;
      const found = baseUrl() ? await lookup(type, id ? { id } : { q: title }).catch(() => null) : null;
      if (!still()) return false;
      const c = (found || []).find(x => !year || !x.year || Math.abs(x.year - year) <= 1);
      if (c) { openCatalog(c); return true; }
      if (!still() || !session.server) return false;
      notice(title + ' isn\'t on ' + (session.server.name || 'this server') + ' yet', 4000);
      return false;
    }
    const { search } = await import('./plex/discover.js');
    if (!still()) return false;
    const found = await search(title, { limit: 10 });
    if (!still()) return false;
    const type = kind === 'show' ? 'show' : 'movie';
    const m = found.find(x => x.type === type && (!year || Math.abs((x.year || 0) - year) <= 1)) || found.find(x => x.type === type);
    if (m) openCatalog(m);
    return !!m;
  } catch (e) {
    // The screen that asked is gone; don't surface a failure there.
    if (!still()) return false;
    throw e;
  }
}

export function openCatalog(item) {
  if (session.server && session.server.kind === 'jellyfin' && !item.arr) {
    notice('Set up Orama Server (Settings › Downloads) to request titles', 4000);
    return;
  }
  router.pushAsync(() => import('./screens/catalog.js').then(m => m.CatalogScreen(item)));
}
