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

export function subtitleHitLabel(hit) {
  if (!hit) return 'Subtitle';
  const name = hit.title || hit.displayTitle || '';
  const flags = [];
  if (hit.score != null) flags.push(String(hit.score));
  if (hit.hearingImpaired) flags.push('HI');
  if (hit.forced) flags.push('forced');
  if (hit.hashMatch) flags.push('match');
  return [hit.providerTitle, name, flags.join(' · ')].filter(Boolean).join('  ·  ') || 'Subtitle';
}

export function subtitleSearchError(e) {
  if (e && (e.name === 'AbortError' || /didn.t answer in time/i.test(e.message || ''))) return 'The server didn\'t answer in time';
  const status = e && e.status;
  if (status === 401 || status === 403) return 'This account can\'t download subtitles';
  if (status === 400 || status === 404 || status === 501) return 'Subtitle search isn\'t available on this server';
  return (e && e.message) || 'Subtitle search failed';
}

// The stream that wasn't in `before` (a Set of ids). Prefer the language asked for.
export function newSubtitleStream(streams, before, language) {
  const list = streams || [];
  const fresh = list.filter(s => s && !before.has(String(s.id)));
  const want = key(language || '');
  if (!want) return fresh[0] || null;
  return fresh.find(s => key(s.languageCode || s.language) === want) || fresh[0] || null;
}
