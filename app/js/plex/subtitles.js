// Subtitle search results, in one shape for Plex and Jellyfin.
import { key } from '../util/lang.js';

function flag(v) {
  return v === true || v === 1 || v === '1';
}

function scoreOf(v) {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

// Plex: MediaContainer of Stream entries from
// GET /library/metadata/{ratingKey}/subtitles.
export function mapPlexSubtitleSearch(data) {
  const mc = data && data.MediaContainer ? data.MediaContainer : data;
  if (!mc || typeof mc !== 'object') return [];
  let streams = mc.Stream || mc.Metadata || [];
  if (!Array.isArray(streams)) streams = [streams];
  return streams.filter(s => s && s.key).map(s => ({
    key: String(s.key),
    codec: s.codec || s.format || '',
    language: s.languageCode || s.language || '',
    providerTitle: s.providerTitle || '',
    displayTitle: s.displayTitle || '',
    title: s.title || s.displayTitle || '',
    score: scoreOf(s.score),
    hearingImpaired: flag(s.hearingImpaired),
    forced: flag(s.forced),
  }));
}

// What PUT /library/metadata/{id}/subtitles sends. python-plexapi sends `key`
// (that is the required one). The rest is what Plex Web also passes through.
export function plexDownloadParams(hit) {
  return {
    key: hit && hit.key,
    codec: (hit && hit.codec) || undefined,
    language: (hit && hit.language) || undefined,
    hearingImpaired: hit && hit.hearingImpaired ? 1 : 0,
    forced: hit && hit.forced ? 1 : 0,
    providerTitle: (hit && hit.providerTitle) || undefined,
  };
}

// Jellyfin: RemoteSubtitleInfo from
// GET /Items/{id}/RemoteSearch/Subtitles/{lang}.
export function mapJellyfinSubtitleSearch(data) {
  const list = Array.isArray(data) ? data : (data && (data.Items || data.SearchHints)) || [];
  return list.filter(s => s && (s.Id || s.id)).map(s => ({
    id: String(s.Id || s.id),
    key: String(s.Id || s.id),
    codec: s.Format || s.format || '',
    language: s.ThreeLetterISOLanguageName || s.Language || '',
    providerTitle: s.ProviderName || s.providerName || '',
    displayTitle: s.Name || s.name || '',
    title: s.Name || s.name || '',
    author: s.Author || '',
    comment: s.Comment || '',
    score: scoreOf(s.DownloadCount != null ? s.DownloadCount : s.CommunityRating),
    hearingImpaired: flag(s.IsHearingImpaired),
    forced: flag(s.IsForced),
    hashMatch: !!(s.IsHashMatch || s.isHashMatch),
  }));
}

export function subtitleHitRow(hit, index) {
  const file = hit.title || hit.displayTitle || 'Subtitle';
  const flags = [];
  if (index === 0) flags.push('Best match');
  if (hit.providerTitle) flags.push(hit.providerTitle);
  if (hit.score != null) flags.push(hit.score + ' downloads');
  if (hit.hearingImpaired) flags.push('Hearing impaired');
  if (hit.forced) flags.push('Forced');
  if (hit.hashMatch) flags.push('Matches this file');
  return { label: index === 0 ? 'Best match' : file, detail: (index === 0 ? file + (flags.length > 1 ? ' · ' : '') : '') + flags.filter(f => f !== 'Best match').join(' · ') };
}

export function subtitleSearchError(e) {
  if (e && (e.name === 'AbortError' || /didn.t answer in time/i.test(e.message || ''))) return 'The server didn\'t answer in time';
  const status = e && e.status;
  if (status === 401 || status === 403) return 'This account can\'t download subtitles';
  if (status === 400 || status === 404 || status === 501) return 'Subtitle search isn\'t available on this server';
  return (e && e.message) || 'Subtitle search failed';
}

// External when the server says so. Plex leaves the flag unset and uses `key`
// for a sidecar. Jellyfin sets `external` because both kinds share a delivery key.
function isExternalStream(s) {
  if (!s) return false;
  if (s.external != null) return !!s.external;
  return !!s.key;
}

// Stable identity of an external subtitle. The delivery key is omitted for
// Jellyfin: it contains the stream index, which changes when tracks are renumbered.
export function externalSubtitleKey(s) {
  if (!isExternalStream(s)) return '';
  const path = s.file || s.path || (s.external == null ? (s.key || '') : '');
  return [
    path,
    s.title || '',
    s.displayTitle || '',
    key(s.languageCode || s.language || ''),
    String(s.codec || '').toLowerCase(),
  ].join('\n');
}

export function externalSubtitleKeys(streams) {
  const out = new Set();
  (streams || []).forEach(s => {
    const id = externalSubtitleKey(s);
    if (id) out.add(id);
  });
  return out;
}

function subtitleResultTitle(result) {
  return String(result.title || result.displayTitle || '').trim().toLowerCase();
}

// A newly downloaded external subtitle: its identity was not in `before`.
// A language was asked for, so a different new track is not a match.
// When a search hit is given, prefer a title match. If several new tracks of
// that language appeared, wait rather than picking one at random: a cancelled
// download may still have landed on the server.
export function newSubtitleStream(streams, before, language, hit) {
  const seen = before instanceof Set ? before : new Set(before || []);
  const fresh = (streams || []).filter(s => {
    const id = externalSubtitleKey(s);
    return id && !seen.has(id);
  });
  const want = key(language || '');
  const matches = want ? fresh.filter(s => key(s.languageCode || s.language) === want) : fresh;
  if (hit) {
    const title = subtitleResultTitle(hit);
    const titled = title ? matches.filter(s => subtitleResultTitle(s) === title) : [];
    if (titled.length === 1) return titled[0];
    if (matches.length > 1) return null;
  }
  return matches[0] || null;
}

// The item id subtitle search, download and the refresh afterwards all use.
// An alternate Jellyfin media source can belong to a different item than the one on screen.
export function subtitleItemId(item, media) {
  const part = media && media.Part && media.Part[0];
  return (part && part.sourceItemId) || (item && item.ratingKey);
}

// Fold a refreshed alternate item's media back onto the title being played.
export function mergeRefreshedItem(current, refreshed, mediaId) {
  if (!refreshed) return current || null;
  if (!current || String(current.ratingKey) === String(refreshed.ratingKey)) return refreshed;
  const incoming = (refreshed.Media || []).find(m => mediaId != null && String(m.id) === String(mediaId))
    || (refreshed.Media || [])[0];
  if (!incoming) return current;
  const medias = (current.Media || []).slice();
  const idx = medias.findIndex(m => String(m.id) === String(mediaId));
  if (idx >= 0) medias[idx] = incoming;
  else medias.push(incoming);
  return Object.assign({}, current, { Media: medias });
}

export function subtitleDownloadUnconfirmed() {
  return 'Couldn\'t confirm the download. Try again in a minute.';
}

// One subtitle search at a time. start() retires the previous token and aborts its fetches.
export function createSearchOp() {
  let generation = 0;
  let ctrl = null;
  return {
    start() {
      if (ctrl) ctrl.abort();
      ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const token = ++generation;
      return { token, signal: ctrl ? ctrl.signal : undefined };
    },
    invalidate() {
      generation++;
      if (ctrl) {
        ctrl.abort();
        ctrl = null;
      }
    },
    current(token) {
      return token === generation;
    },
  };
}
