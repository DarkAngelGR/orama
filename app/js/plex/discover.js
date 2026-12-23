// Plex's own movie/TV catalog and the plex.tv Watchlist, for titles that
// aren't on your server. Account data, not server data: everything here goes
// to discover.provider.plex.tv with your plex.tv token.
//
// Endpoints as verified by github.com/GLinnik21/plx-native (docs/watchlist.md):
// GET /library/metadata/<id>, GET /library/metadata/<id>/userState,
// PUT /actions/addToWatchlist|removeFromWatchlist?ratingKey=<id>, where <id> is
// the 24-hex catalog id that also ends the item's plex:// guid. Search is the
// call python-plexapi's searchDiscover makes.
import { request } from './client.js';
import { session } from '../session.js';

export const DISCOVER = 'https://discover.provider.plex.tv';

function token() {
  return session.token;
}

// Discover person records want the plex.tv account token; a Home profile's
// server token is rejected. Fall back to the signed-in token when that is all we have.
function accountToken() {
  return session.accountToken || session.token;
}

function hexId(id) {
  return /^[0-9a-f]{24}$/i.test(String(id || ''));
}

function firstMap(value) {
  if (!value) return null;
  if (Array.isArray(value)) return value[0] && typeof value[0] === 'object' ? value[0] : null;
  return typeof value === 'object' ? value : null;
}

function asArray(value) {
  if (!value) return [];
  if (Array.isArray(value)) return value;
  return typeof value === 'object' ? [value] : [];
}

const mc = data => (data && data.MediaContainer) || {};

// Movies and shows matching `query`, catalog-wide. Each item has the catalog
// id as ratingKey, a plex:// guid, title, year, type, and absolute poster URLs.
export async function search(query, { limit = 30 } = {}) {
  const data = await request(DISCOVER + '/library/search', {
    token: token(), timeout: 10000,
    params: { query, limit, searchTypes: 'movies,tv', searchProviders: 'discover', includeMetadata: 1 },
  });
  const groups = mc(data).SearchResults || [];
  const external = groups.find(g => g.id === 'external') || groups[0] || {};
  return (external.SearchResult || [])
    .map(r => r.Metadata)
    .filter(m => m && m.ratingKey && (m.type === 'movie' || m.type === 'show'))
    .map(m => Object.assign({}, m, { catalog: true }));
}

// The full record: summary, genres, ratings, cast, art.
export async function item(id) {
  const data = await request(DISCOVER + '/library/metadata/' + id, { token: token(), timeout: 10000 });
  const m = (mc(data).Metadata || [])[0];
  return m ? Object.assign({}, m, { catalog: true }) : null;
}

// Is it on the Watchlist? `UserState` is an array on discover (an object on
// metadata.provider); `watchlistedAt` is there only while it's listed.
export async function onWatchlist(id) {
  const data = await request(DISCOVER + '/library/metadata/' + id + '/userState', { token: token(), timeout: 8000 });
  const st = mc(data).UserState;
  const s = Array.isArray(st) ? st[0] : st;
  return !!(s && s.watchlistedAt);
}

// The signed-in user's Watchlist, newest page first as Discover returns it.
// shortcut: 500 titles; page further if an account can pass that.
export async function listWatchlist() {
  const pageSize = 100;
  const out = [];
  let start = 0;
  for (let n = 0; n < 5; n++) {
    const data = await request(DISCOVER + '/library/sections/watchlist/all', {
      token: token(), timeout: 15000,
      params: { 'X-Plex-Container-Start': start, 'X-Plex-Container-Size': pageSize },
    });
    const box = mc(data);
    const meta = box.Metadata || [];
    for (let i = 0; i < meta.length; i++) {
      const m = meta[i];
      if (m && m.ratingKey && (m.type === 'movie' || m.type === 'show')) out.push(Object.assign({}, m, { catalog: true }));
    }
    const total = Number(box.totalSize);
    start += meta.length;
    if (!meta.length || (total > 0 && start >= total) || meta.length < pageSize) break;
  }
  return out;
}

// Both are idempotent, body-less PUTs.
export function addToWatchlist(id) {
  return request(DISCOVER + '/actions/addToWatchlist', { method: 'PUT', token: token(), params: { ratingKey: id }, timeout: 10000, raw: true });
}

export function removeFromWatchlist(id) {
  return request(DISCOVER + '/actions/removeFromWatchlist', { method: 'PUT', token: token(), params: { ratingKey: id }, timeout: 10000, raw: true });
}

// Person biography from Discover. Plezy maps this row as summary, bornAt,
// diedAt, birthPlace. `id` is the 24-hex Role.tagKey. Unknown people come
// back as an empty container, not a 404.
export async function person(id) {
  if (!hexId(id)) return null;
  const data = await request(DISCOVER + '/library/people/' + encodeURIComponent(id), {
    token: accountToken(), timeout: 10000,
  });
  const box = mc(data);
  if (box.totalSize === 0) return null;
  return firstMap(box.Metadata) || firstMap(box.Directory) || (box.summary || box.bornAt || box.tag ? box : null);
}

// Full filmography grouped by department. Plezy reads MediaContainer.CreditGroup[]
// of { title, type, Credit[] }, each Credit { role, Metadata }.
export async function personCredits(id) {
  if (!hexId(id)) return [];
  const data = await request(DISCOVER + '/library/people/' + encodeURIComponent(id) + '/credits', {
    token: accountToken(), timeout: 12000,
  });
  const groups = asArray(mc(data).CreditGroup);
  const out = [];
  for (let g = 0; g < groups.length; g++) {
    const group = groups[g] || {};
    const credits = asArray(group.Credit);
    for (let i = 0; i < credits.length; i++) {
      const credit = credits[i] || {};
      const meta = firstMap(credit.Metadata);
      if (!meta || !meta.ratingKey || (meta.type !== 'movie' && meta.type !== 'show')) continue;
      out.push(Object.assign({}, meta, { catalog: true, role: credit.role || '', creditType: group.type || '' }));
    }
  }
  return out;
}
