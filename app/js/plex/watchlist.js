// Talks to watchlist-sync (github.com/DarkAngelGR/watchlist-sync), which sends
// what's on your Plex Watchlist to Sonarr/Radarr. Orama only asks it to
// sync right after you add something; its Sonarr/Radarr keys stay on the
// server. The TV needs its address, found automatically when it runs on the
// same machine as Plex.
import * as store from '../util/store.js';
import { session, jellyfinPolicyRestricted } from '../session.js';
import { mediaIds } from './availability.js';
import { enabled as kidsOn } from '../util/kids.js';
import { homeUsers } from './auth.js';
import { userMe } from './jellyfin.js';

export const DEFAULT_PORT = 8789;

// 'auto' (Plex server's host, port 8789), 'off', or a saved address.
export function mode() {
  return store.get('wsMode', 'auto');
}

export function setMode(m) {
  const next = m === 'auto' || !m ? 'auto' : m;
  if (next !== mode()) dropUnboundPassword();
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
  const destChanged = (u || '') !== prev || ((u || '') && mode() !== 'manual') || (!(u || '') && mode() === 'manual');
  if (prev && u !== prev) {
    store.set('wsJellyfinShare', undefined);
    store.set('wsPassword', undefined);
    store.set('wsPasswordOrigin', undefined);
  } else if (destChanged) {
    dropUnboundPassword();
    if ((u || '') !== prev) store.set('wsJellyfinShare', undefined);
  }
  store.set('wsUrl', u || undefined);
  if (u) setMode('manual');
  else if (mode() === 'manual') setMode('auto');
}

function companionOrigin() {
  const m = /^(https?:\/\/[^/?#]+)/i.exec(String(baseUrl() || '').trim());
  return m ? m[1].toLowerCase() : '';
}

function knownPriorCompanionOrigin() {
  const manual = manualUrl();
  if (manual) {
    const m = /^(https?:\/\/[^/?#]+)/i.exec(String(manual).trim());
    return m ? m[1].toLowerCase() : '';
  }
  if (mode() !== 'auto') return '';
  // Auto mode uses the Plex LAN host. A friend's server is not ours, so a
  // password saved before origins were recorded must not bind there.
  if (!(session.server && session.server.owned === true)) return '';
  const host = plexLanHost();
  return host ? ('http://' + host + ':' + DEFAULT_PORT) : '';
}

function dropUnboundPassword() {
  if (store.get('wsPassword', '') && !store.get('wsPasswordOrigin', '')) {
    store.set('wsPassword', undefined);
    store.set('wsJellyfinShare', undefined);
  }
}

// The saved password is only for the origin it was stored against. A password
// saved before origins were recorded binds only to a known prior companion
// address; otherwise the TV asks for the password again.
export function password() {
  const pw = store.get('wsPassword', '');
  if (!pw) return '';
  const origin = companionOrigin();
  if (!origin) return '';
  const saved = store.get('wsPasswordOrigin', '');
  if (!saved) {
    const known = knownPriorCompanionOrigin();
    if (!known || known !== origin) return '';
    store.set('wsPasswordOrigin', origin);
    return pw;
  }
  return saved === origin ? pw : '';
}

export function setPassword(pw) {
  if (!pw) {
    store.set('wsPassword', undefined);
    store.set('wsPasswordOrigin', undefined);
    return;
  }
  store.set('wsPassword', pw);
  store.set('wsPasswordOrigin', companionOrigin() || undefined);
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

function parsedCallUrl(base, path) {
  try { return new URL(String(base || '') + String(path || '')); } catch (e) { return null; }
}

// AI tokens are only for a companion saved as a bare origin: scheme, host, port.
function companionBareOrigin(base) {
  try {
    const parsed = new URL(String(base || ''));
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    if (parsed.username || parsed.password || parsed.search || parsed.hash) return '';
    if (parsed.pathname && parsed.pathname !== '/') return '';
    return parsed.origin;
  } catch (e) {
    return '';
  }
}

// Exact Discover/feedback paths, and a single safe segment under /api/tv/ai/.
function aiProfilePath(pathname) {
  const path = pathname || '';
  if (path === '/api/tv/discover' || path === '/api/tv/feedback') return true;
  return /^\/api\/tv\/ai\/[A-Za-z0-9][A-Za-z0-9_-]*$/.test(path);
}

function maySendProfileToken(base, path) {
  if (!session.token) return false;
  const origin = companionBareOrigin(base);
  if (!origin) return false;
  const parsed = parsedCallUrl(base, path);
  if (!parsed || parsed.protocol !== 'https:' || parsed.origin !== origin) return false;
  if (!aiProfilePath(parsed.pathname)) return false;
  // Jellyfin tokens follow the same trust rule as native watchlist calls.
  if (jellyfinServer() && !jellyfinTrusted()) return false;
  return true;
}

async function call(path, { method = 'GET', body, timeout = 8000 } = {}) {
  const base = baseUrl();
  if (!base) throw new WatchlistError('Orama Server is off', 0);
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const pw = password();
  if (pw) headers.Authorization = 'Basic ' + btoa('flexplex:' + pw);
  // A Plex/Jellyfin playback token must never be sent to an HTTP NAS API.
  // These paths are the only ones permitted to receive it over HTTPS.
  if (maySendProfileToken(base, path)) headers['X-Orama-Profile-Token'] = session.token;
  const href = (parsedCallUrl(base, path) || {}).href || (base + path);
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeout) : 0;
  let res;
  try {
    res = await fetch(href, {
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
  try {
    return await call('/api/tv/delete', { method: 'POST', body: { kind, tmdb, tvdb, imdb, title }, timeout: 90000 });
  } catch (e) {
    if (e.status === 403) throw new WatchlistError('Delete from the dashboard.', 403);
    throw e;
  }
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
  const mapped = {
    catalog: true, arr: true, ratingKey: x.kind + ':' + ext, type: x.kind, title: x.title, year: x.year || undefined,
    summary: x.overview || '', thumb: x.poster || '', art: x.fanart || '', Guid,
    Genre: (x.genres || []).map(tag => ({ tag })), studio: x.network || '', contentRating: x.certification || '',
    duration: x.runtime ? x.runtime * 60000 : undefined,
    audienceRating: x.rating ? Math.round(x.rating * 10) / 10 : undefined,
    audienceRatingImage: x.rating ? 'themoviedb://image.rating' : undefined,
    tmdb: x.tmdb || 0, tvdb: x.tvdb || 0, imdb: x.imdb || '', arrStatus: x.status || 'none',
    missingFiles: x.missing_files === true || x.status === 'requested',
  };
  if (typeof x.ai_reason === 'string' && x.ai_reason) mapped.aiReason = x.ai_reason.slice(0, 120);
  return mapped;
}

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

export const MOODS = [
  { id: 'any', label: 'Any mood' },
  { id: 'relaxing', label: 'Something relaxing' },
  { id: 'mind_bending', label: 'Mind-bending' },
  { id: 'intense', label: 'Something intense' },
  { id: 'short', label: 'Short movie' },
  { id: 'surprise', label: 'Surprise me' },
];

let discoveryEpoch = 0;
const epochWatchers = [];
export function recommendationEpoch() { return discoveryEpoch; }

export function onRecommendationEpoch(fn) {
  epochWatchers.push(fn);
  return () => {
    const at = epochWatchers.indexOf(fn);
    if (at >= 0) epochWatchers.splice(at, 1);
  };
}

function bumpDiscovery() {
  discoveryEpoch++;
  epochWatchers.forEach(fn => { try { fn(discoveryEpoch); } catch (e) { /* a screen can outlive its listener */ } });
}

export function mood() {
  const uuid = session.user && session.user.uuid ? session.user.uuid : 'default';
  const saved = store.get('aiMood:' + uuid, 'any');
  return MOODS.some(m => m.id === saved) ? saved : 'any';
}

export function moodLabel() {
  const current = mood();
  return MOODS.find(m => m.id === current).label;
}

export function cycleMood() {
  const current = MOODS.findIndex(m => m.id === mood());
  const next = MOODS[(current + 1) % MOODS.length].id;
  const uuid = session.user && session.user.uuid ? session.user.uuid : 'default';
  store.set('aiMood:' + uuid, next === 'any' ? undefined : next);
  bumpDiscovery();
}

function profileId() {
  return session.user && session.user.uuid ? String(session.user.uuid) : '';
}

function knownPlexRestricted() {
  const u = session.user;
  return !!(u && (u.restricted || u.managed));
}

const RESTRICTION_FAIL_MS = 30000;
const JELLYFIN_POLICY_MS = 60000;
let plexLookup = null;
let plexLookupFail = null;
let jellyfinLookup = null;
let jellyfinLookupFail = null;

async function lookupPlexRestricted(u, token) {
  try {
    const me = (await homeUsers(token)).find(x => x.uuid === u.uuid);
    if (session.user !== u || session.accountToken !== token) return true;
    if (!me) {
      plexLookupFail = { user: u, token: token, until: Date.now() + RESTRICTION_FAIL_MS };
      return true;
    }
    u.restricted = !!me.restricted;
    u.managed = !!me.managed;
    store.set('user', u);
    plexLookupFail = null;
    return knownPlexRestricted();
  } catch (e) {
    plexLookupFail = { user: u, token: token, until: Date.now() + RESTRICTION_FAIL_MS };
    return true;
  }
}

// Same rule as Person Discovery: restricted/managed Home profiles, and a
// saved login whose flags are still unknown, stay closed. Unknown asks plex.tv
// once; concurrent callers share that lookup, and a failure stays closed briefly.
async function plexRestricted() {
  const u = session.user;
  if (!u) return true;
  if (u.restricted !== undefined || u.managed !== undefined) return knownPlexRestricted();
  if (!session.accountToken) return true;
  const token = session.accountToken;
  if (plexLookupFail && plexLookupFail.user === u && plexLookupFail.token === token &&
      Date.now() < plexLookupFail.until) return true;
  if (plexLookup && plexLookup.user === u && plexLookup.token === token) return plexLookup.promise;
  const promise = lookupPlexRestricted(u, token).then(result => {
    if (plexLookup && plexLookup.promise === promise) plexLookup = null;
    return result;
  });
  plexLookup = { user: u, token: token, promise: promise };
  return promise;
}

async function readJellyfinRestricted(server, u, token) {
  if (!server.uri || !token) return true;
  try {
    const me = await userMe(server.uri, token);
    if (session.user !== u || jellyfinServer() !== server) return true;
    const restricted = jellyfinPolicyRestricted(me);
    u.restricted = restricted;
    store.set('user', u);
    jellyfinLookupFail = null;
    return restricted;
  } catch (e) {
    jellyfinLookupFail = { server: server, user: u, token: token, until: Date.now() + RESTRICTION_FAIL_MS };
    return true;
  }
}

// Restriction comes from the signed-in Jellyfin server's Policy, never from
// the companion. A successful answer is reused briefly so a parental limit
// added while the TV stays signed in is picked up; concurrent callers share
// the in-flight read. A failed read stays closed for a short time.
async function jellyfinRestricted() {
  const server = jellyfinServer();
  const u = session.user;
  if (!server || !u) return true;
  const token = server.token || session.token || '';
  if (jellyfinLookup && jellyfinLookup.server === server && jellyfinLookup.user === u &&
      jellyfinLookup.token === token &&
      (jellyfinLookup.pending || Date.now() - jellyfinLookup.at < JELLYFIN_POLICY_MS)) {
    return jellyfinLookup.promise;
  }
  if (jellyfinLookupFail && jellyfinLookupFail.server === server && jellyfinLookupFail.user === u &&
      jellyfinLookupFail.token === token && Date.now() < jellyfinLookupFail.until) return true;
  const entry = { server: server, user: u, token: token, pending: true, at: Date.now() };
  const promise = readJellyfinRestricted(server, u, token).then(result => {
    entry.pending = false;
    entry.at = Date.now();
    if (jellyfinLookupFail && jellyfinLookupFail.user === u && jellyfinLookupFail.token === token &&
        jellyfinLookup === entry) jellyfinLookup = null;
    return result;
  });
  entry.promise = promise;
  jellyfinLookup = entry;
  return promise;
}

export async function jellyfinProfileRestricted() {
  if (!jellyfinServer()) return false;
  return jellyfinRestricted();
}

// Kids mode, restricted Plex Home profiles, and restricted Jellyfin profiles
// never receive AI search, personalised Discover, or taste feedback.
export async function aiAllowed() {
  if (kidsOn() || !session.user || !session.server) return false;
  if (jellyfinServer()) return !(await jellyfinRestricted());
  return !(await plexRestricted());
}

// The exploration slider is intentionally simple for the TV remote.
export function diversity() {
  const v = Number(store.get('aiDiversity', 35));
  return Number.isFinite(v) ? Math.max(0, Math.min(100, Math.round(v))) : 35;
}

export function cycleDiversity() {
  const steps = [0, 25, 50, 75, 100];
  const at = steps.indexOf(diversity());
  store.set('aiDiversity', steps[(at + 1) % steps.length]);
  bumpDiscovery();
}

// Titles you don't have yet. The active Orama profile is passed as a hint
// for the NAS allowlist; this is not a substitute for HTTP authentication.
// [{ id, title, items: [catalog items] }]. [] when this watchlist-sync is too old.
export async function discover() {
  try {
    if (!(await aiAllowed())) return [];
    const who = profileId();
    const token = session.token;
    const query = '?viewer=' + encodeURIComponent(who) + '&diversity=' + diversity() + '&mood=' + mood();
    const r = await call('/api/tv/discover' + query, { timeout: 30000 });
    if (!(await aiAllowed()) || who !== profileId() || token !== session.token) return [];
    return (r.sections || []).map(s => ({ id: s.id, title: s.title, items: (s.items || []).map(toCatalog) }));
  } catch (e) {
    if (e.status === 404) return [];
    throw e;
  }
}

// Send explicit taste feedback. A new watchlist-sync is required; never
// use personal profile tokens for this service-to-service request.
export async function feedback(item, action) {
  const kind = item && item.type === 'show' ? 'show' : 'movie';
  const id = kind === 'show' ? Number(item && item.tvdb) : Number(item && item.tmdb);
  const viewer = session.user && session.user.uuid ? String(session.user.uuid) : '';
  if (!viewer || !Number.isInteger(id) || id <= 0) throw new WatchlistError('No recommendation ID for this title', 400);
  if (!['more', 'less', 'hide', 'clear'].includes(action)) throw new WatchlistError('Unknown feedback action', 400);
  if (!(await aiAllowed()) || viewer !== profileId()) throw new WatchlistError('Recommendations stay off for this profile', 403);
  const response = await call('/api/tv/feedback', {
    method: 'POST', body: { viewer, kind, id, action }, timeout: 10000,
  });
  bumpDiscovery();
  return response;
}

// Search descriptions are ranked locally; only the optional service sees them.
export async function aiSearch(q) {
  const term = String(q || '').trim().slice(0, 180);
  if (term.length < 3 || !baseUrl()) return [];
  if (!(await aiAllowed())) return [];
  const who = profileId();
  const query = '?viewer=' + encodeURIComponent(who) + '&q=' + encodeURIComponent(term) +
    '&diversity=' + diversity() + '&mood=' + mood();
  try {
    const response = await call('/api/tv/ai/search' + query, { timeout: 18000 });
    if (!(await aiAllowed()) || who !== profileId()) return [];
    if (!response.available) return [];
    return (response.items || []).map(item => Object.assign(toCatalog(item), { recommendationSource: 'ai-search' }));
  } catch (e) {
    if (e.status === 403 || e.status === 404) return [];
    throw e;
  }
}

export async function aiStats() {
  if (!(await aiAllowed())) throw new WatchlistError('Recommendations stay off for this profile', 403);
  const who = profileId();
  const query = '?viewer=' + encodeURIComponent(who);
  const report = await call('/api/tv/ai/stats' + query, { timeout: 10000 });
  if (!(await aiAllowed()) || who !== profileId()) throw new WatchlistError('Recommendations stay off for this profile', 403);
  return report;
}

// Metrics are aggregated on the mini PC; events do not include item IDs,
// playback tokens or natural-language search text.
export async function aiEvent(event, source, count = 1) {
  if (!['served', 'open', 'request'].includes(event) ||
      !['recommended', 'hidden-gems', 'trending', 'popular', 'ai-search'].includes(source) ||
      !Number.isInteger(count) || count < 1 || count > 120) return;
  const viewer = profileId();
  const token = session.token;
  if (!(await aiAllowed()) || viewer !== profileId() || token !== session.token) return;
  return call('/api/tv/ai/event', {
    method: 'POST', body: { viewer, event, source, count }, timeout: 5000,
  });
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
  const body = { kind, tmdb: item.tmdb, tvdb: item.tvdb };
  if (jellyfinServer()) return nativeCall('/api/tv/search-again', { method: 'POST', body, timeout: 60000 });
  return call('/api/tv/search-again', { method: 'POST', body, timeout: 60000 });
}

export async function autoFetch(item, triggerId) {
  const body = { tmdb: Number(item.tmdb), triggerId };
  if (jellyfinServer()) return nativeCall('/api/tv/auto-fetch', { method: 'POST', body, timeout: 90000 });
  return call('/api/tv/auto-fetch', { method: 'POST', body, timeout: 90000 });
}

export async function autoFetchStatus(item, triggerId) {
  const query = '?tmdb=' + encodeURIComponent(item.tmdb) + '&triggerId=' + encodeURIComponent(triggerId);
  if (jellyfinServer()) return nativeCall('/api/tv/auto-fetch' + query);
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
