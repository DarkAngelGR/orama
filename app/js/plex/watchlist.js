// Talks to watchlist-sync (github.com/DarkAngelGR/watchlist-sync), which sends
// what's on your Plex Watchlist to Sonarr/Radarr. Orama only asks it to
// sync right after you add something; its Sonarr/Radarr keys stay on the
// server. The TV needs its address, found automatically when it runs on the
// same machine as Plex.
import * as store from '../util/store.js';
import { session } from '../session.js';
import { mediaIds } from './availability.js';
import { enabled as kidsOn } from '../util/kids.js';

export const DEFAULT_PORT = 8789;

// 'auto' (Plex server's host, port 8789), 'off', or a saved address.
export function mode() {
  return store.get('wsMode', 'auto');
}

export function setMode(m) {
  store.set('wsMode', m === 'auto' ? undefined : m);
}

export function manualUrl() {
  return store.get('wsUrl', '');
}

export function setManualUrl(url) {
  const prev = manualUrl();
  let u = (url || '').trim().replace(/\/+$/, '');
  if (u && !/^https?:\/\//i.test(u)) u = 'http://' + u;
  if (u && !/:\d+$/.test(u.replace(/^https?:\/\//i, ''))) u += ':' + DEFAULT_PORT;
  // A new companion address must not inherit trust or the password saved for the old one.
  if (prev && u !== prev) {
    store.set('wsJellyfinShare', undefined);
    store.set('wsPassword', undefined);
  }
  store.set('wsUrl', u || undefined);
  if (u) setMode('manual');
  else if (mode() === 'manual') setMode('auto');
}

export function password() {
  return store.get('wsPassword', '');
}

export function setPassword(pw) {
  store.set('wsPassword', pw || undefined);
}

export function shareJellyfin() {
  return store.get('wsJellyfinShare') === true;
}

export function setShareJellyfin(on) {
  store.set('wsJellyfinShare', on ? true : undefined);
}

function jellyfinServer() {
  return session.server && session.server.kind === 'jellyfin' ? session.server : null;
}

// Native list calls share the current Jellyfin token only after a manual
// companion address and either the companion password or an explicit opt-in.
export function jellyfinTrusted() {
  if (!jellyfinServer() || mode() === 'off' || !manualUrl()) return false;
  return !!(password() || shareJellyfin());
}

// The LAN host Plex is reached at. plex.direct names encode the IP
// ("192-168-1-10.<hash>.plex.direct"); relay/remote hosts don't count.
export function plexLanHost() {
  const uri = session.server && session.server.uri;
  if (!uri) return '';
  let host;
  try { host = new URL(uri).hostname; } catch (e) { return ''; }
  const direct = /^(\d{1,3}(?:-\d{1,3}){3})\..*\.plex\.direct$/i.exec(host);
  if (direct) host = direct[1].replace(/-/g, '.');
  const private4 = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|127\.)/;
  return private4.test(host) || host === 'localhost' ? host : '';
}

export function baseUrl() {
  const m = mode();
  if (m === 'off') return '';
  // Jellyfin never auto-discovers a companion from the media server host.
  if (jellyfinServer()) return manualUrl();
  if (m === 'manual') return manualUrl();
  const host = plexLanHost();
  return host ? 'http://' + host + ':' + DEFAULT_PORT : '';
}

export class WatchlistError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status || 0;
  }
}

async function call(path, { method = 'GET', body, timeout = 8000 } = {}) {
  const base = baseUrl();
  if (!base) throw new WatchlistError('Orama Server is off', 0);
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const pw = password();
  if (pw) headers.Authorization = 'Basic ' + btoa('flexplex:' + pw);
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeout) : 0;
  let res;
  try {
    res = await fetch(base + path, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body),
      signal: ctrl ? ctrl.signal : undefined,
      redirect: 'error',
      // Never let a password challenge open the TV's own login box.
      credentials: 'omit',
    });
  } catch (e) {
    if (e && e.name === 'AbortError') throw new WatchlistError('Orama Server didn\'t answer in time', 0);
    throw new WatchlistError('Can\'t reach Orama Server at ' + base.replace(/^https?:\/\//, ''), 0);
  } finally {
    clearTimeout(timer);
  }
  if (res.status === 401) throw new WatchlistError('Orama Server needs its password (Settings › Downloads)', 401);
  // An older watchlist-sync without the TV endpoints answers 404.
  if (res.status === 404) throw new WatchlistError('Orama Server is out of date: update it on the server', 404);
  let data = {};
  try { data = await res.json(); } catch (e) { /* empty or not JSON */ }
  if (!res.ok) throw new WatchlistError(data.error || ('Orama Server answered ' + res.status), res.status);
  return data;
}

// { product, radarr, sonarr, radarr_ok, sonarr_ok, dry_run, signed_in }
export async function info() {
  const data = await call('/api/tv', { timeout: 10000 }); // it pings Sonarr/Radarr (3 s each)
  if (data.product !== 'watchlist-sync') throw new WatchlistError('That address isn\'t Orama Server', 0);
  return data;
}

export async function recommend(body) {
  return call('/api/tv/recommend', { method: 'POST', body, timeout: 6000 });
}

// Ask watchlist-sync to sync now, so a title just added to the Plex Watchlist
// reaches Sonarr/Radarr in seconds instead of on its next cycle.
export async function syncNow() {
  return call('/api/tv/sync', { method: 'POST', body: {}, timeout: 6000 });
}

// What Sonarr/Radarr are downloading, per movie/series: { items: [{ kind,
// title, year, tmdb, tvdb, imdb, poster, progress, status, timeleft, detail }] }.
// null when this watchlist-sync is too old to say.
export async function queue() {
  try {
    return await call('/api/tv/queue', { timeout: 10000 });
  } catch (e) {
    if (e.status === 404) return null;
    throw e;
  }
}

// The Radarr collection a movie belongs to: { title, tmdb, movies: [{ tmdb,
// title, year, poster, inRadarr, hasFile, monitored }] }, or null.
export async function collection(tmdb) {
  try {
    const r = await call('/api/tv/collection?tmdb=' + encodeURIComponent(tmdb), { timeout: 15000 });
    return r.collection || null;
  } catch (e) {
    if (e.status === 404) return null; // older watchlist-sync
    throw e;
  }
}

// Delete a movie from Radarr or a show from Sonarr, files included. Returns
// { service, configured, found, deleted, dry_run }. Throws (status 404) when
// this watchlist-sync is too old to delete.
export async function deleteTitle({ kind, tmdb, tvdb, imdb, title }) {
  return call('/api/tv/delete', { method: 'POST', body: { kind, tmdb, tvdb, imdb, title }, timeout: 90000 });
}

// Subtitle search through Bazarr. params: { kind: 'movie'|'episode', tmdb,
// tvdb (the show's), imdb, season, episode, lang }. Returns { token, results:
// [{ provider, language, hi, forced, score (0-100), release, uploader }] }.
// Bazarr searches every provider, which can take a minute.
export async function searchSubtitles(params) {
  const q = Object.keys(params).filter(k => params[k] !== undefined && params[k] !== '')
    .map(k => k + '=' + encodeURIComponent(params[k])).join('&');
  return call('/api/tv/subtitles?' + q, { timeout: 160000 });
}

export async function downloadSubtitle(token, index) {
  return call('/api/tv/subtitles/download', { method: 'POST', body: { token, index }, timeout: 160000 });
}

// Episodes airing in the next `days` days that aren't downloaded yet:
// { items: [{ show, year, tvdb, imdb, season, episode, title, overview, air, poster, fanart }] },
// or null when this watchlist-sync is too old to say.
// `{ includeAll: true }` asks a 3.2 companion for movies and followed releases too;
// older servers ignore the extra query and still return episodes.
export async function upcoming(days = 7, { includeAll = false } = {}) {
  try {
    return await call('/api/tv/upcoming?days=' + days + (includeAll ? '&include=all' : ''), { timeout: 15000 });
  } catch (e) {
    if (e.status === 404) return null;
    throw e;
  }
}

// --- Finding and requesting titles (Jellyfin has no Watchlist) ----------------

// Movies (Radarr) or shows (Sonarr) matching `q`, or the one with this TMDB
// (movie) / TVDB (show) id, as catalog items the screens already show. Each
// has arrStatus: 'have' | 'requested' | 'none'. null when this watchlist-sync
// is too old to search.
export async function lookup(kind, { q, id, fresh = false } = {}) {
  const query = 'kind=' + kind + (id ? '&id=' + encodeURIComponent(id) : '&q=' + encodeURIComponent(q || '')) +
    (fresh ? '&fresh=1' : '');
  try {
    const r = await call('/api/tv/lookup?' + query, { timeout: 15000 });
    return (r.items || []).map(toCatalog);
  } catch (e) {
    if (e.status === 404) return null;
    throw e;
  }
}

export function toCatalog(x) {
  const ext = x.kind === 'movie' ? x.tmdb : x.tvdb;
  const Guid = [];
  if (x.tmdb) Guid.push({ id: 'tmdb://' + x.tmdb });
  if (x.tvdb) Guid.push({ id: 'tvdb://' + x.tvdb });
  if (x.imdb) Guid.push({ id: 'imdb://' + x.imdb });
  return {
    catalog: true, arr: true, ratingKey: x.kind + ':' + ext, type: x.kind, title: x.title, year: x.year || undefined,
    summary: x.overview || '', thumb: x.poster || '', art: x.fanart || '', Guid,
    Genre: (x.genres || []).map(tag => ({ tag })), studio: x.network || '', contentRating: x.certification || '',
    duration: x.runtime ? x.runtime * 60000 : undefined,
    audienceRating: x.rating ? Math.round(x.rating * 10) / 10 : undefined,
    audienceRatingImage: x.rating ? 'themoviedb://image.rating' : undefined,
    tmdb: x.tmdb || 0, tvdb: x.tvdb || 0, imdb: x.imdb || '', arrStatus: x.status || 'none',
    missingFiles: x.missing_files === true || x.status === 'requested',
  };
}

// Titles you don't have yet, for the home screen's Discover rows:
// [{ id, title, items: [catalog items] }]. [] when this watchlist-sync is too old.
// TMDB person: bio, birth data and credits. `tmdb` or `q` (name). `title` and
// `year` hint a name lookup. null when this Orama Server is too old, has no
// TMDB key, or the lookup fails.
export async function person({ tmdb, q, title, year } = {}) {
  const parts = [];
  if (tmdb) parts.push('tmdb=' + encodeURIComponent(tmdb));
  if (q) parts.push('q=' + encodeURIComponent(q));
  if (title) parts.push('title=' + encodeURIComponent(title));
  if (year) parts.push('year=' + encodeURIComponent(year));
  try {
    return await call('/api/tv/person?' + parts.join('&'), { timeout: 15000 });
  } catch (e) {
    if (e.status === 404 || e.status === 409) return null;
    throw e;
  }
}

// Shared filmography for two people. `a`/`b`: { tmdb, q, name, title, year }.
// null when this Orama Server is too old to compare credits.
export async function sharedCredits(a, b) {
  const left = a || {};
  const right = b || {};
  const parts = [];
  function add(key, value) {
    if (value !== undefined && value !== null && value !== '') parts.push(key + '=' + encodeURIComponent(value));
  }
  add('tmdb_a', left.tmdb);
  add('q_a', left.q || left.name);
  add('title_a', left.title);
  add('year_a', left.year);
  add('tmdb_b', right.tmdb);
  add('q_b', right.q || right.name);
  add('title_b', right.title);
  add('year_b', right.year);
  try {
    return await call('/api/tv/person/shared?' + parts.join('&'), { timeout: 15000 });
  } catch (e) {
    if (e.status === 404) return null;
    throw e;
  }
}

export async function discover() {
  try {
    const r = await call('/api/tv/discover', { timeout: 30000 });
    return (r.sections || []).map(s => ({ id: s.id, title: s.title, items: (s.items || []).map(toCatalog) }));
  } catch (e) {
    if (e.status === 404) return [];
    throw e;
  }
}

export function discoverEnabled() {
  return store.get('discoverRows') !== false;
}

export function setDiscoverEnabled(on) {
  store.set('discoverRows', on ? undefined : false);
}

// Add it to Radarr/Sonarr. { ok, status: 'added' | 'already-there' | 'dry-run', service }.
export async function requestTitle(item, user) {
  const body = { kind: item.type === 'show' ? 'show' : 'movie', user: user || '' };
  if (body.kind === 'movie') body.tmdb = item.tmdb; else body.tvdb = item.tvdb;
  return call('/api/tv/request', { method: 'POST', body, timeout: 60000 });
}

export async function searchAgain(item) {
  const kind = item.type === 'show' ? 'show' : 'movie';
  return call('/api/tv/search-again', {
    method: 'POST', body: { kind, tmdb: item.tmdb, tvdb: item.tvdb }, timeout: 60000,
  });
}

export async function autoFetch(item, triggerId) {
  return call('/api/tv/auto-fetch', {
    method: 'POST', body: { tmdb: Number(item.tmdb), triggerId }, timeout: 90000,
  });
}

export async function autoFetchStatus(item, triggerId) {
  const query = '?tmdb=' + encodeURIComponent(item.tmdb) + '&triggerId=' + encodeURIComponent(triggerId);
  return call('/api/tv/auto-fetch' + query);
}

function jellyfinToken() {
  const server = jellyfinServer();
  return server && server.token ? server.token : '';
}

async function nativeCall(path, { method = 'GET', body, timeout = 8000 } = {}) {
  if (!jellyfinTrusted()) throw new WatchlistError('Trust Orama Server in Settings › Downloads before using the Jellyfin watchlist', 0);
  const token = jellyfinToken();
  if (!token) throw new WatchlistError('Jellyfin session required', 401);
  const base = baseUrl();
  if (!base) throw new WatchlistError('Orama Server is off', 0);
  const headers = { 'X-Emby-Token': token };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const pw = password();
  if (pw) headers.Authorization = 'Basic ' + btoa('flexplex:' + pw);
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeout) : 0;
  let res;
  try {
    res = await fetch(base + path, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body),
      signal: ctrl ? ctrl.signal : undefined,
      redirect: 'error',
      credentials: 'omit',
    });
  } catch (e) {
    if (e && e.name === 'AbortError') throw new WatchlistError('Orama Server didn\'t answer in time', 0);
    throw new WatchlistError('Can\'t reach Orama Server at ' + base.replace(/^https?:\/\//, ''), 0);
  } finally {
    clearTimeout(timer);
  }
  if (res.status === 401 || res.status === 403) {
    let data = {};
    try { data = await res.json(); } catch (e) { /* no body */ }
    throw new WatchlistError(data.error || 'Jellyfin watchlist authorization failed', res.status);
  }
  if (res.status === 404) throw new WatchlistError('Orama Server is out of date: update it on the server', 404);
  let data = {};
  try { data = await res.json(); } catch (e) { /* empty or not JSON */ }
  if (!res.ok) throw new WatchlistError(data.error || ('Orama Server answered ' + res.status), res.status);
  return data;
}

export async function nativeList() {
  const data = await nativeCall('/api/tv/watchlist');
  return data.items || [];
}

export async function nativeSave(item) {
  const body = { kind: item.type === 'show' ? 'show' : 'movie', title: item.title || '', year: item.year };
  if (body.kind === 'movie') body.tmdb = item.tmdb; else body.tvdb = item.tvdb;
  return nativeCall('/api/tv/watchlist', { method: 'POST', body });
}

export async function nativeRemove(item) {
  const body = { kind: item.type === 'show' ? 'show' : 'movie' };
  if (body.kind === 'movie') body.tmdb = item.tmdb; else body.tvdb = item.tvdb;
  return nativeCall('/api/tv/watchlist/remove', { method: 'POST', body });
}

export async function nativeRequest(item) {
  const body = { kind: item.type === 'show' ? 'show' : 'movie' };
  if (body.kind === 'movie') body.tmdb = item.tmdb; else body.tvdb = item.tvdb;
  return nativeCall('/api/tv/watchlist/request', { method: 'POST', body, timeout: 60000 });
}

export async function nativeLists() {
  const data = await nativeCall('/api/tv/watchlist/lists');
  return data.lists || [];
}

export async function nativeListItems(listId) {
  const data = await nativeCall('/api/tv/watchlist/lists/items?id=' + encodeURIComponent(listId));
  return data.items || [];
}

export async function nativeAvailability() {
  const data = await nativeCall('/api/tv/watchlist/availability');
  return data.items || [];
}

function followBody(person) {
  const src = person || {};
  const body = {};
  const id = src.person_id || src.tmdb;
  if (id) body.person_id = Number(id);
  if (src.name) body.name = src.name;
  else if (src.q) body.name = src.q;
  if (src.thumb) body.thumb = src.thumb;
  if (src.title && src.title !== body.name) body.title = src.title;
  if (src.year != null && src.year !== '') body.year = src.year;
  return body;
}

// Followed actors/directors for this Jellyfin profile. Native only:
// 401/403/404 stay on this route and never fall back.
export async function nativeFollows() {
  const data = await nativeCall('/api/tv/watchlist/follows');
  return data.items || [];
}

export async function nativeFollowPerson(person) {
  return nativeCall('/api/tv/watchlist/follows', { method: 'POST', body: followBody(person) });
}

export async function nativeUnfollowPerson(person) {
  const src = person || {};
  const body = {};
  const id = src.person_id || src.tmdb;
  if (id) body.person_id = Number(id);
  else if (src.name || src.q || src.title) body.name = src.name || src.q || src.title;
  return nativeCall('/api/tv/watchlist/follows/remove', { method: 'POST', body });
}

// Companion capability probe: uses call() so a pre-3.0 server can 404 without
// ever receiving the Jellyfin token.
export async function nativeStatus() {
  return call('/api/tv/watchlist/status');
}

export async function nativeSession() {
  return nativeCall('/api/tv/watchlist/session');
}

export async function nativeSubtitles(item, episode) {
  const kind = episode ? 'episode' : item.type === 'show' ? 'show' : 'movie';
  const ids = mediaIds(item || {});
  let q = 'kind=' + kind;
  if (kind === 'movie') q += '&tmdb=' + encodeURIComponent(item.tmdb || ids.tmdb || '');
  else q += '&tvdb=' + encodeURIComponent(item.tvdb || item.grandparentTvdb || ids.tvdb || '');
  if (episode) {
    const season = episode.parentIndex != null ? episode.parentIndex : episode.season;
    const number = episode.index != null ? episode.index : episode.episode;
    q += '&season=' + encodeURIComponent(season) + '&episode=' + encodeURIComponent(number);
  }
  return nativeCall('/api/tv/watchlist/subtitles?' + q, { timeout: 15000 });
}

// Ask Orama Server to check and retry Greek subtitles for a movie or episode.
// Native only: 401/403/404 stay on this route and never fall back.
export async function nativeRetrySubtitles(item, episode) {
  const src = item || {};
  const ep = episode || (src.type === 'episode' ? src : null);
  const kind = ep ? 'episode' : 'movie';
  const ids = mediaIds(src);
  const body = { kind };
  if (kind === 'movie') {
    const tmdb = src.tmdb || ids.tmdb;
    if (tmdb) body.tmdb = tmdb;
  } else {
    const tvdb = src.tvdb || src.grandparentTvdb || ids.tvdb;
    if (tvdb) body.tvdb = tvdb;
  }
  if (src.title) body.title = src.title;
  if (src.year != null) body.year = src.year;
  if (ep) {
    const season = ep.parentIndex != null ? ep.parentIndex : ep.season;
    const number = ep.index != null ? ep.index : ep.episode;
    if (season != null) body.season = season;
    if (number != null) body.episode = number;
  }
  return nativeCall('/api/tv/watchlist/subtitles/retry', { method: 'POST', body, timeout: 60000 });
}

export function savedCatalog(row) {
  return toCatalog({
    kind: row.kind, title: row.title, year: row.year, tmdb: row.tmdb, tvdb: row.tvdb, status: 'none',
  });
}

function householdBlocked() {
  if (kidsOn()) throw new WatchlistError('Household lists stay hidden while Kids mode is on', 403);
}

function householdQuery(parts) {
  return parts.length ? '?' + parts.join('&') : '';
}

// Household routes are native-only. 401/403/404 stay on this path, Kids mode
// never sends the Jellyfin token, and a pre-3.3 companion 404 is not retried.
export async function nativeHouseholdProfiles() {
  householdBlocked();
  return nativeCall('/api/tv/household/profiles');
}

export async function nativeHouseholdShare(shared) {
  householdBlocked();
  return nativeCall('/api/tv/household/sharing', { method: 'POST', body: { shared: !!shared } });
}

export async function nativeHouseholdList(kind) {
  householdBlocked();
  const parts = [];
  if (kind) parts.push('kind=' + encodeURIComponent(kind));
  return nativeCall('/api/tv/household/list' + householdQuery(parts));
}

export async function nativeMovieNight(opts) {
  householdBlocked();
  const src = opts || {};
  const parts = [];
  if (src.profiles != null && src.profiles !== '') {
    const list = Array.isArray(src.profiles) ? src.profiles : String(src.profiles).split(',');
    const ids = list.map(p => {
      if (p && typeof p === 'object') return p.profile || p.id || '';
      return p == null ? '' : String(p);
    }).filter(Boolean);
    if (ids.length) parts.push('profiles=' + ids.map(encodeURIComponent).join(','));
  }
  if (src.kind) parts.push('kind=' + encodeURIComponent(src.kind));
  if (src.playable === true || src.playable === 1 || src.playable === '1') parts.push('playable=1');
  else if (src.playable === false || src.playable === 0 || src.playable === '0') parts.push('playable=0');
  return nativeCall('/api/tv/household/movie-night' + householdQuery(parts));
}
