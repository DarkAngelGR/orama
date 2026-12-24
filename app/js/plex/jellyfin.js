// Jellyfin server, with the same methods as the Plex Server class (server.js).
// Jellyfin items are translated into the Plex-shaped objects the screens
// already use (ratingKey, type, thumb, Media[].Part[].Stream[], ...), so every
// screen works unchanged with either server.
//
// Routes are the long-standing /Users/{userId}/... ones, which Jellyfin 10.8
// and every later version answer.
import { withQuery, HttpError, readJson, asTimeout, linkAbort, clientId, PRODUCT } from './client.js';
import { VERSION } from '../config.js';
import { isWebOS } from '../platform/tizen.js';
import { jellyfinTranscodeCodecs } from '../player/caps.js';
import * as store from '../util/store.js';
import { hasPlayableMedia, matchMedia, mediaKey, playbackState } from './availability.js';
import { asList, asObj } from '../util/shape.js';
import { listingFilter, read as readKids } from '../util/kids.js';
import { jellyfinListingParams } from './filters.js';
import { iso3 } from '../util/lang.js';
import { mapJellyfinSubtitleSearch, subtitleItemId } from './subtitles.js';

const TICKS = 10000; // Jellyfin counts time in 100 ns ticks; Plex in ms

function authHeader(token) {
  const device = isWebOS() ? 'LG TV' : 'Samsung TV';
  return 'MediaBrowser Client="' + PRODUCT + '", Device="' + device + '", DeviceId="' + clientId + '", Version="' + VERSION + '"' +
    (token ? ', Token="' + token + '"' : '');
}

// fetch with Jellyfin's auth header, a timeout, and JSON in/out.
export async function jfRequest(base, path, { method = 'GET', token, params, body, timeout = 15000, raw, signal } = {}) {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeout) : 0;
  const detach = linkAbort(ctrl, signal);
  const url = withQuery(base.replace(/\/+$/, '') + path, params);
  const auth = authHeader(token);
  // Jellyfin 12.4 accepts Authorization: MediaBrowser. Older servers still read X-Emby-Authorization.
  const headers = { Accept: 'application/json', Authorization: auth, 'X-Emby-Authorization': auth };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  try {
    const res = await fetch(url, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body),
      signal: ctrl ? ctrl.signal : undefined,
      redirect: 'error',
    });
    if (!res.ok) throw new HttpError(res.status, url);
    if (raw) return res;
    return readJson(await res.text(), url);
  } catch (e) {
    throw asTimeout(e);
  } finally {
    clearTimeout(timer);
    detach();
  }
}

// --- signing in --------------------------------------------------------------------

// "192.168.1.10" -> "http://192.168.1.10:8096"; keeps a given scheme and port.
export function normalizeAddress(input) {
  let u = String(input || '').trim().replace(/\/+$/, '');
  if (!u) return '';
  if (!/^https?:\/\//i.test(u)) u = 'http://' + u;
  if (!/:\d+$/.test(u.replace(/^https?:\/\//i, '').split('/')[0]) && /^http:/i.test(u)) u += ':8096';
  return u;
}

// { ServerName, Id, Version } or throws.
export function publicInfo(base) {
  return jfRequest(base, '/System/Info/Public', { timeout: 8000 });
}

export async function quickConnectEnabled(base) {
  try { return (await jfRequest(base, '/QuickConnect/Enabled', { timeout: 8000 })) === true; } catch (e) { return false; }
}

// { Code, Secret }
export function quickConnectStart(base) {
  return jfRequest(base, '/QuickConnect/Initiate', { method: 'POST' });
}

export async function quickConnectDone(base, secret) {
  const r = await jfRequest(base, '/QuickConnect/Connect', { params: { secret } });
  return !!r.Authenticated;
}

// Both return { AccessToken, User: { Id, Name, Policy: { IsAdministrator } }, ServerId }.
export function signInWithQuickConnect(base, secret) {
  return jfRequest(base, '/Users/AuthenticateWithQuickConnect', { method: 'POST', body: { Secret: secret } });
}

export function signInWithPassword(base, username, password) {
  return jfRequest(base, '/Users/AuthenticateByName', { method: 'POST', body: { Username: username, Pw: password || '' } });
}

export function userMe(base, token) {
  return jfRequest(base, '/Users/Me', { token, timeout: 8000 });
}

// Public profiles on a server: name, avatar, and whether a password is set.
// /Users/Public needs no token.
export function publicUserCards(base, list) {
  const root = String(base || '').replace(/\/+$/, '');
  return (Array.isArray(list) ? list : []).filter(u => u && u.Id).map(u => ({
    id: u.Id,
    title: u.Name || 'User',
    thumb: u.PrimaryImageTag
      ? root + '/Users/' + encodeURIComponent(u.Id) + '/Images/Primary?tag=' + encodeURIComponent(u.PrimaryImageTag) + '&maxWidth=400'
      : '',
    hasPassword: u.HasPassword !== false && u.HasConfiguredPassword !== false,
  }));
}

export function publicUsers(base) {
  return jfRequest(base, '/Users/Public', { timeout: 8000 }).then(list => publicUserCards(base, list));
}

// Tokens of users who have signed in on this TV, per server, so switching
// back doesn't ask again. Sign out forgets them all.
export function savedJellyfinUser(serverId, userId) {
  const all = store.get('jfUsers') || {};
  const hit = (all[serverId] || {})[userId];
  return hit && hit.token ? hit : null;
}

export function rememberJellyfinUser(serverId, auth) {
  const u = auth && auth.User;
  if (!serverId || !u || !u.Id || !auth.AccessToken) return;
  const all = store.get('jfUsers') || {};
  const bucket = Object.assign({}, all[serverId]);
  bucket[u.Id] = {
    token: auth.AccessToken,
    name: u.Name || '',
    admin: !!(u.Policy && u.Policy.IsAdministrator),
  };
  all[serverId] = bucket;
  store.set('jfUsers', all);
}

// --- translating items -------------------------------------------------------------

const TYPES = { Movie: 'movie', Series: 'show', Season: 'season', Episode: 'episode', Trailer: 'clip', Video: 'clip', Person: 'person', BoxSet: 'collection', Playlist: 'playlist' };
const ms = t => (t ? Math.round(t / TICKS) : 0);
const epoch = d => (d ? Math.floor(Date.parse(d) / 1000) : undefined);

function img(id, type, tag, index) {
  if (!id || !tag) return '';
  return '/Items/' + id + '/Images/' + type + (index != null ? '/' + index : '') + '?tag=' + encodeURIComponent(tag);
}

function resolution(w, h) {
  if (w >= 3200 || h >= 2000) return '4k';
  if (w >= 1800 || h >= 1000) return '1080';
  if (w >= 1200 || h >= 700) return '720';
  return w ? 'sd' : '';
}

function streamOf(itemId, src, s) {
  const type = { Video: 1, Audio: 2, Subtitle: 3 }[s.Type];
  if (!type) return null;
  const codec = String(s.Codec || '').toLowerCase();
  const out = {
    id: s.Index, index: s.Index, streamType: type, codec,
    displayTitle: s.DisplayTitle || '', title: s.Title || '',
    language: s.Language || '', languageCode: s.Language || '',
    selected: type === 2 ? s.Index === src.DefaultAudioStreamIndex : type === 3 ? s.Index === src.DefaultSubtitleStreamIndex : false,
    forced: !!s.IsForced, hearingImpaired: !!s.IsHearingImpaired,
  };
  if (type === 1) {
    out.width = s.Width; out.height = s.Height;
    // Dolby Vision details, named like Plex's (player/options.js dvWithoutFallback).
    out.videoRangeType = s.VideoRangeType || '';
    out.DOVIPresent = /dovi/i.test(out.videoRangeType);
    if (s.DvProfile != null) out.DOVIProfile = s.DvProfile;
    if (s.DvBlSignalCompatibilityId != null) out.DOVIBLCompatID = s.DvBlSignalCompatibilityId;
    if (s.VideoRangeType && !/sdr/i.test(s.VideoRangeType) && !/hdr|dolby|dovi/i.test(out.displayTitle)) {
      out.displayTitle += /dovi/i.test(s.VideoRangeType) ? ' Dolby Vision' : ' HDR';
    }
  }
  if (type === 2) { out.channels = s.Channels; out.audioChannelLayout = s.ChannelLayout; }
  // Text subtitles (embedded or not): Jellyfin hands them out as .srt, and Orama
  // draws them itself. Picture subtitles (PGS, VobSub) get burned in instead.
  // `external` stays separate: both kinds get an .srt key, and ranking needs the flag.
  if (type === 3) {
    out.external = !!s.IsExternal;
    if (s.Path) out.file = s.Path;
    if (s.IsTextSubtitleStream !== false && !/pgs|dvd|dvb|vobsub/.test(codec)) {
      out.key = '/Videos/' + itemId + '/' + src.Id + '/Subtitles/' + s.Index + '/Stream.srt';
      out.codec = 'srt';
    }
  }
  return out;
}

function mediaOf(it) {
  const sources = it.MediaSources || [];
  return sources.filter(src => src && src.Id).map(src => {
    // Multi-version items must not copy the primary file's streams onto a
    // secondary MediaSource that omitted MediaStreams.
    const fallback = sources.length <= 1 ? it.MediaStreams : null;
    const streams = (src.MediaStreams || fallback || []).map(s => s && streamOf(it.Id, src, s)).filter(Boolean);
    const v = streams.find(s => s.streamType === 1) || {};
    const container = String(src.Container || '').split(',')[0].toLowerCase();
    return {
      id: src.Id, container, videoCodec: v.codec || '', title: (it.MediaSources || []).length > 1 ? src.Name || '' : '', bitrate: src.Bitrate ? Math.round(src.Bitrate / 1000) : 0,
      width: v.width, height: v.height, videoResolution: resolution(v.width || 0, v.height || 0),
      Part: [{
        id: src.Id, itemId: it.Id, sourceItemId: src.Id || it.Id, container, size: src.Size, file: src.Path || '',
        trickplay: (it.Trickplay || {})[src.Id] || null,
        key: '/Videos/' + it.Id + '/stream?static=true&mediaSourceId=' + encodeURIComponent(src.Id),
        Stream: streams,
      }],
    };
  });
}

function playableJellyfin(raw) {
  const item = raw && toPlex(raw);
  return !!item && !['Virtual', 'Offline'].includes(raw.LocationType) &&
    (!raw.PlayAccess || raw.PlayAccess === 'Full') &&
    (raw.MediaSources || []).some(source => source && source.Id) && hasPlayableMedia(item);
}

export function toPlex(it) {
  if (!asObj(it) || it.Id == null || it.Id === '') return null;
  const ud = it.UserData || {};
  const type = TYPES[it.Type] || 'clip';
  const tags = it.ImageTags || {};
  const people = asList(it.People).filter(asObj);
  const ids = it.ProviderIds || {};
  const leaf = it.RecursiveItemCount || 0;
  const o = {
    ratingKey: it.Id, key: it.Id, type, title: it.Name || '', jellyfin: true,
    mediaType: it.MediaType || '',
    year: it.ProductionYear, summary: it.Overview || '', tagline: (it.Taglines || [])[0] || '',
    contentRating: it.OfficialRating || '', duration: ms(it.RunTimeTicks),
    viewOffset: ms(ud.PlaybackPositionTicks) || undefined, viewCount: ud.Played ? 1 : 0,
    lastViewedAt: epoch(ud.LastPlayedDate), addedAt: epoch(it.DateCreated),
    originallyAvailableAt: typeof it.PremiereDate === 'string' ? it.PremiereDate.slice(0, 10) : undefined,
    index: it.IndexNumber, parentIndex: it.ParentIndexNumber,
    thumb: img(it.Id, 'Primary', tags.Primary),
    art: img(it.Id, 'Backdrop', (it.BackdropImageTags || [])[0], 0) ||
      img(it.ParentBackdropItemId, 'Backdrop', (it.ParentBackdropImageTags || [])[0], 0),
    Guid: Object.keys(ids).filter(k => /^(tmdb|imdb|tvdb)$/i.test(k) && ids[k]).map(k => ({ id: k.toLowerCase() + '://' + ids[k] })),
    Genre: asList(it.Genres).filter(tag => typeof tag === 'string' && tag).map(tag => ({ tag })),
    Director: people.filter(p => p.Type === 'Director').map(p => ({ tag: p.Name })),
    Writer: people.filter(p => p.Type === 'Writer').map(p => ({ tag: p.Name })),
    Role: people.filter(p => p.Type === 'Actor' || p.Type === 'GuestStar').map(p => ({
      tag: p.Name, role: p.Role || '', id: p.Id, thumb: img(p.Id, 'Primary', p.PrimaryImageTag), filter: 'person=' + p.Id,
    })),
    studio: ((it.Studios || [])[0] || {}).Name,
    Rating: [],
  };
  if (it.CommunityRating) {
    o.audienceRating = Math.round(it.CommunityRating * 10) / 10;
    o.audienceRatingImage = 'themoviedb://image.rating';
    o.Rating.push({ image: 'themoviedb://image.rating', value: o.audienceRating, type: 'audience' });
  }
  if (it.CriticRating != null) {
    o.rating = it.CriticRating / 10;
    o.ratingImage = it.CriticRating >= 60 ? 'rottentomatoes://image.rating.ripe' : 'rottentomatoes://image.rating.rotten';
    o.Rating.push({ image: o.ratingImage, value: o.rating, type: 'critic' });
  }
  if (type === 'episode') {
    o.parentRatingKey = it.SeasonId; o.grandparentRatingKey = it.SeriesId;
    o.grandparentTitle = it.SeriesName || ''; o.parentTitle = it.SeasonName || '';
    o.grandparentThumb = img(it.SeriesId, 'Primary', it.SeriesPrimaryImageTag);
    o.parentThumb = o.grandparentThumb;
    o.grandparentArt = img(it.ParentBackdropItemId, 'Backdrop', (it.ParentBackdropImageTags || [])[0], 0);
  }
  if (type === 'season') {
    o.parentRatingKey = it.SeriesId || it.ParentId; o.parentTitle = it.SeriesName || '';
    o.parentThumb = img(it.SeriesId, 'Primary', it.SeriesPrimaryImageTag);
    if (!o.thumb) o.thumb = o.parentThumb;
    o.leafCount = leaf; o.viewedLeafCount = ud.Played ? leaf : Math.max(0, leaf - (ud.UnplayedItemCount || 0));
  }
  if (type === 'show') {
    o.childCount = it.ChildCount; o.leafCount = leaf;
    o.viewedLeafCount = ud.Played ? leaf : Math.max(0, leaf - (ud.UnplayedItemCount || 0));
  }
  if (type === 'clip' && it.Type === 'Trailer') { o.extraType = 1; o.subtype = 'trailer'; }
  if (Array.isArray(it.Chapters) && it.Chapters.length) {
    o.Chapter = it.Chapters.filter(c => c && c.StartPositionTicks != null).map((c, i) => ({
      tag: c.Name || ('Chapter ' + (i + 1)),
      startTimeOffset: Math.round(Number(c.StartPositionTicks) / 10000),
    }));
  }
  // An episode or season shows its series' logo, as on Plex.
  const logo = img(it.Id, 'Logo', tags.Logo) || img(it.ParentLogoItemId, 'Logo', it.ParentLogoImageTag);
  if (logo) o.Image = [{ type: 'clearLogo', url: logo }];
  if (it.MediaSources) o.Media = mediaOf(it);
  return o;
}

// A list, or a { Items } page. Drops entries the server left empty.
function plexList(list) {
  const rows = asList(Array.isArray(list) ? list : list && list.Items);
  const out = [];
  for (const raw of rows) {
    const item = toPlex(raw);
    if (item && item.ratingKey) out.push(item);
  }
  return out;
}

// --- the server ----------------------------------------------------------------------

const LIST_FIELDS = 'Overview,ProviderIds,PrimaryImageAspectRatio,ChildCount,RecursiveItemCount,DateCreated,PremiereDate,OfficialRating,CommunityRating,CriticRating';
const SORTS = {
  titleSort: ['SortName', 'Ascending'], 'addedAt:desc': ['DateCreated,SortName', 'Descending'],
  'originallyAvailableAt:desc': ['PremiereDate,ProductionYear,SortName', 'Descending'],
  'audienceRating:desc': ['CommunityRating,SortName', 'Descending'],
};

export class JellyfinServer {
  // rec: { kind: 'jellyfin', uri, token, name, id, userId, admin }
  constructor(rec) {
    this.kind = 'jellyfin';
    this.uri = rec.uri;
    this.token = rec.token;
    this.name = rec.name;
    this.id = rec.id;
    this.userId = rec.userId;
    this.owned = !!rec.admin; // only administrators may delete
    this.cache = new Map();
    this.acquisitionIndex = new Map();
    this.playing = {};        // itemId -> { session, method } while reporting progress
  }

  req(path, opts = {}) {
    return jfRequest(this.uri, path, Object.assign({ token: this.token }, opts));
  }

  async cached(key, maxAge, fn) {
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.t < maxAge) return hit.data;
    const data = await fn();
    this.cache.set(key, { t: Date.now(), data });
    return data;
  }

  invalidate() { this.cache.clear(); this.acquisitionIndex.clear(); }

  image(path, width, height, { blur = 0, quality = 85 } = {}) {
    if (!path) return '';
    if (/^https?:/i.test(path)) return path; // e.g. a TMDB poster from watchlist-sync
    return withQuery(this.uri + path, { maxWidth: width, maxHeight: height, quality, blur: blur || undefined });
  }

  url(path, params) {
    return withQuery(this.uri + path, Object.assign({ api_key: this.token }, params));
  }

  u(path) { return '/Users/' + this.userId + path; }

  // A few Plex paths the screens ask for directly.
  async get(path, params = {}) {
    if (path === '/identity') return this.req('/System/Info', { timeout: 8000 });
    let m = /^\/library\/sections\/([^/]+)\/firstCharacter$/.exec(path);
    if (m) return { Directory: await this.letters(m[1], params) };
    m = /^\/library\/sections\/([^/]+)\/all$/.exec(path);
    if (m && params.person) {
      const kid = listingFilter('jellyfin');
      const r = await this.req(this.u('/Items'), { params: {
        ParentId: m[1], PersonIds: params.person, Recursive: true, IncludeItemTypes: 'Movie,Series',
        SortBy: 'ProductionYear,SortName', SortOrder: 'Descending', Fields: LIST_FIELDS,
        MaxOfficialRating: kid ? kid.MaxOfficialRating : undefined,
      } });
      return { Metadata: plexList(r && r.Items) };
    }
    throw new Error('Not available on Jellyfin: ' + path);
  }

  async sectionFilters(sectionId) {
    const base = { UserId: this.userId, ParentId: sectionId, Recursive: true, EnableImages: false };
    const [genres, years] = await Promise.all([
      this.req('/Genres', { params: Object.assign({ SortBy: 'SortName' }, base) }).catch(() => ({})),
      this.req('/Years', { params: Object.assign({ SortBy: 'SortName', SortOrder: 'Descending' }, base) }).catch(() => ({})),
    ]);
    const yearOf = y => y && (y.Name || y.ProductionYear);
    return {
      genre: (genres.Items || []).map(g => (g && g.Name ? { key: g.Name, title: g.Name } : null)).filter(Boolean),
      year: (years.Items || []).map(y => (yearOf(y) ? { key: String(yearOf(y)), title: String(yearOf(y)) } : null)).filter(Boolean),
      decade: [],
      resolution: [
        { key: '4k', title: '4K' }, { key: '1080', title: '1080p' },
        { key: '720', title: '720p' }, { key: 'sd', title: 'SD' },
      ],
      contentRating: [],
    };
  }

  async sections() {
    return this.cached('views', 300000, async () => {
      const r = await this.req(this.u('/Views'));
      return (r.Items || []).filter(v => v.CollectionType === 'movies' || v.CollectionType === 'tvshows')
        .map(v => ({ key: v.Id, title: v.Name, type: v.CollectionType === 'movies' ? 'movie' : 'show' }));
    });
  }

  async hubs() {
    const views = await this.sections();
    const fields = { Fields: LIST_FIELDS, EnableImageTypes: 'Primary,Backdrop,Thumb,Logo' };
    const [resume, next, ...latest] = await Promise.all([
      this.req(this.u('/Items/Resume'), { params: Object.assign({ Limit: 24, MediaTypes: 'Video' }, fields) }).catch(() => ({})),
      this.req('/Shows/NextUp', { params: Object.assign({ UserId: this.userId, Limit: 24 }, fields) }).catch(() => ({})),
      ...views.map(v => this.req(this.u('/Items/Latest'), { params: Object.assign({ ParentId: v.key, Limit: 24 }, fields) }).catch(() => [])),
    ]);
    const hubs = [
      { hubIdentifier: 'home.continue', title: 'Continue Watching', type: 'mixed', Metadata: plexList(resume && resume.Items) },
      { hubIdentifier: 'home.ondeck', title: 'Next Up', type: 'episode', Metadata: plexList(next && next.Items) },
    ];
    views.forEach((v, i) => {
      const items = plexList(latest[i]);
      // Unrated titles in a marked kids library stay visible. Other hubs have no one library.
      items.forEach(it => { if (!it.librarySectionID) it.librarySectionID = v.key; });
      hubs.push({
        hubIdentifier: (v.type === 'movie' ? 'movie' : 'tv') + '.recentlyadded.' + v.key,
        title: 'Recently Added ' + v.title, type: v.type, Metadata: items,
      });
    });
    return hubs.map(hb => Object.assign(hb, { size: hb.Metadata.length })).filter(hb => hb.size);
  }

  async sectionHubs() { return []; }

  async items(sectionId, start, size, { sort = 'titleSort', type, unwatched = false, filters } = {}) {
    const [by, order] = SORTS[sort] || SORTS.titleSort;
    const kidsOn = !!listingFilter('jellyfin');
    const kid = listingFilter('jellyfin', sectionId);   // none for a kids library: keep its unrated titles
    const extra = jellyfinListingParams({ filters, unwatched, kids: kid });
    const r = await this.req(this.u('/Items'), { timeout: 40000, params: Object.assign({
      ParentId: sectionId, Recursive: true, IncludeItemTypes: type === 2 ? 'Series' : 'Movie',
      StartIndex: start, Limit: size, SortBy: by, SortOrder: order,
      Fields: 'ProviderIds,ChildCount,RecursiveItemCount,PremiereDate,CommunityRating' + (kidsOn ? ',OfficialRating' : ''),
      EnableTotalRecordCount: true,
    }, extra) });
    return { total: r.TotalRecordCount || 0, items: plexList(r && r.Items) };
  }

  async collections(sectionId) {
    const base = {
      Recursive: true, IncludeItemTypes: 'BoxSet', SortBy: 'SortName', SortOrder: 'Ascending', Fields: LIST_FIELDS,
    };
    const scoped = await this.req(this.u('/Items'), { params: Object.assign({ ParentId: sectionId }, base) });
    const items = plexList(scoped && scoped.Items);
    if (items.length) return items;
    // shortcut: a box set filed outside the library shows on every library, until the server says which one it belongs to
    const all = await this.req(this.u('/Items'), { params: base });
    return plexList(all && all.Items);
  }

  async playlists() {
    const r = await this.req(this.u('/Items'), { params: {
      Recursive: true, IncludeItemTypes: 'Playlist', MediaTypes: 'Video',
      SortBy: 'SortName', SortOrder: 'Ascending', Fields: LIST_FIELDS,
    } });
    return plexList(r && r.Items).filter(p => {
      const t = String(p.mediaType || '').toLowerCase();
      return !t || t === 'video';
    });
  }

  async playlistItems(id) {
    return this.children(id);
  }

  // Plex's "first character" index for the letter jump: titles in A–Z order,
  // grouped by first letter ('#' for anything else), in the order they appear.
  async letters(sectionId, params = {}) {
    const { type, unwatched, unwatchedLeaves } = params;
    const r = await this.req(this.u('/Items'), { timeout: 40000, params: {
      ParentId: sectionId, Recursive: true, IncludeItemTypes: String(type) === '2' ? 'Series' : 'Movie',
      SortBy: 'SortName', SortOrder: 'Ascending', Fields: 'SortName', EnableImages: false, EnableUserData: false,
      Filters: params.Filters || (unwatched || unwatchedLeaves ? 'IsUnplayed' : undefined),
      MaxOfficialRating: params.MaxOfficialRating,
      Genres: params.Genres, Years: params.Years, Is4K: params.Is4K, IsHD: params.IsHD,
      MinHeight: params.MinHeight, MaxHeight: params.MaxHeight,
    } });
    const dirs = [];
    (r.Items || []).forEach(it => {
      const c = String(it.SortName || it.Name || '').trim().normalize('NFD').charAt(0);
      const title = /^[A-Za-z]$/.test(c) ? c.toUpperCase() : '#';
      const last = dirs[dirs.length - 1];
      if (last && last.title === title) last.size++;
      else dirs.push({ title, size: 1 });
    });
    return dirs;
  }

  async mediaDetails(id) {
    const r = await this.req('/Items', { timeout: 8000, params: {
      UserId: this.userId, Ids: id, Fields: 'MediaSources,MediaStreams,ProviderIds', Limit: 1, EnableImages: false,
    } });
    const raw = ((r && r.Items) || []).find(it => it && String(it.Id) === String(id)) || ((r && r.Items) || [])[0];
    return raw ? toPlex(raw) : null;
  }

  async metadata(id) {
    const it = await this.req(this.u('/Items/' + id));
    const item = toPlex(it);
    if (!item) return null;
    const extras = [];
    if (item.type === 'show') {
      extras.push(this.req('/Shows/NextUp', { params: { UserId: this.userId, SeriesId: id, Limit: 1, Fields: LIST_FIELDS } })
        .then(r => { if (r.Items && r.Items[0]) item.onDeck = toPlex(r.Items[0]); }).catch(() => {}));
    }
    if (item.type === 'movie' || item.type === 'episode') {
      // Intro/credits ranges (Jellyfin 10.10+ media segments, e.g. from the
      // Intro Skipper plugin), for the player's skip button.
      extras.push(this.req('/MediaSegments/' + id, { timeout: 5000 }).then(r => {
        item.Marker = (r.Items || []).filter(s => s.Type === 'Intro' || s.Type === 'Outro').map(s => ({
          type: s.Type === 'Intro' ? 'intro' : 'credits', startTimeOffset: ms(s.StartTicks), endTimeOffset: ms(s.EndTicks),
          final: s.Type === 'Outro',
        }));
      }).catch(() => {}));
    }
    if (item.type !== 'clip') {
      extras.push(this.req('/Items/' + id + '/ThemeSongs', { params: { userId: this.userId, inheritFromParent: true }, timeout: 5000 })
        .then(r => { const s = (r.Items || [])[0]; if (s) item.theme = '/Audio/' + s.Id + '/stream?static=true'; }).catch(() => {}));
    }
    await Promise.all(extras);
    item._at = Date.now();   // when fetched: the player reuses fresh details
    return item;
  }

  async children(id) {
    const kid = listingFilter('jellyfin');
    const r = await this.req(this.u('/Items'), { params: {
      ParentId: id, SortBy: 'ParentIndexNumber,IndexNumber,SortName', SortOrder: 'Ascending',
      Fields: 'Overview,ProviderIds,ChildCount,RecursiveItemCount,PremiereDate' + (kid ? ',OfficialRating' : ''),
      MaxOfficialRating: kid ? kid.MaxOfficialRating : undefined,
    } });
    return plexList(r && r.Items);
  }

  // Every episode of a show, in season order. The detail screen sorts them.
  // shortcut: one page of 2000 — page with StartIndex if a show can pass that
  async episodes(id) {
    const kid = listingFilter('jellyfin');
    const r = await this.req(this.u('/Items'), { params: {
      ParentId: id, Recursive: true, IncludeItemTypes: 'Episode',
      SortBy: 'ParentIndexNumber,IndexNumber', SortOrder: 'Ascending',
      Fields: 'Overview,CommunityRating,CriticRating,PremiereDate' + (kid ? ',OfficialRating' : ''),
      Limit: 2000,
      MaxOfficialRating: kid ? kid.MaxOfficialRating : undefined,
    } });
    return plexList(r && r.Items);
  }

  async search(q) {
    const kid = listingFilter('jellyfin');
    const r = await this.req(this.u('/Items'), { params: {
      searchTerm: q, Recursive: true, IncludeItemTypes: 'Movie,Series,Episode', Limit: 60,
      Fields: 'ProviderIds,PremiereDate' + (kid ? ',OfficialRating' : ''),
      MaxOfficialRating: kid ? kid.MaxOfficialRating : undefined,
    } });
    const all = plexList(r && r.Items);
    return [['movie', 'Movies'], ['show', 'Shows'], ['episode', 'Episodes']]
      .map(([type, title]) => ({ type, title, hubIdentifier: 'search.' + type, Metadata: all.filter(x => x.type === type) }))
      .map(hb => Object.assign(hb, { size: hb.Metadata.length })).filter(hb => hb.size);
  }

  // Trailers and special features (behind the scenes, deleted scenes, ...),
  // trailers first. Theme songs and videos aren't extras to watch.
  // --- smart search (util/smart.js) ---

  async genreNames() {
    const r = await this.cached('genres', 600000, () => this.req('/Genres', { params: {
      UserId: this.userId, IncludeItemTypes: 'Movie,Series', Recursive: true, EnableImages: false,
    } }));
    return (r.Items || []).map(g => g.Name).filter(Boolean);
  }

  async findPerson(name) {
    const r = await this.req('/Persons', { params: { searchTerm: name, limit: 8, userId: this.userId, enableImages: false } });
    const want = String(name).toLowerCase();
    const p = (r.Items || []).find(x => {
      const t = String(x.Name || '').toLowerCase();
      return t === want || (want.length > 3 && (t.split(' ').pop() === want || t.indexOf(want) === 0));
    });
    return p ? { name: p.Name, id: p.Id } : null;
  }

  async smartSearch(f, person) {
    const SORT = { rating: ['CommunityRating,SortName', 'Descending'], newest: ['PremiereDate,SortName', 'Descending'], oldest: ['PremiereDate,SortName', 'Ascending'] };
    const [by, order] = SORT[f.sort] || SORT.rating;
    const params = {
      Recursive: true, IncludeItemTypes: f.type === 'show' ? 'Series' : f.type === 'movie' ? 'Movie' : 'Movie,Series',
      Genres: f.genres.length ? f.genres[0].join('|') : undefined,   // any of the first wish's; the rest checked on the TV
      MinPremiereDate: f.yearFrom ? f.yearFrom + '-01-01T00:00:00Z' : undefined,
      MaxPremiereDate: f.yearTo ? f.yearTo + '-12-31T23:59:59Z' : undefined,
      IsPlayed: f.watched === undefined ? undefined : f.watched,
      PersonIds: person && person.id ? person.id : undefined,
      PersonTypes: person && person.id && f.personRole === 'director' ? 'Director' : undefined,
      SortBy: by, SortOrder: order, Limit: f.limit || 300, Fields: LIST_FIELDS + ',Genres',
    };
    const query = async (parent, rating) => {
      const r = await this.req(this.u('/Items'), { timeout: 30000, params: {
        ...params, ParentId: parent, MaxOfficialRating: rating,
      } });
      const items = plexList(r && r.Items);
      if (parent) items.forEach(item => { item.librarySectionID = parent; });
      return items;
    };
    const kids = readKids();
    const rated = listingFilter('jellyfin');
    // The global rating query excludes unrated titles. Fetch marked libraries
    // separately so their unrated titles can pass the client's Kids filter.
    const scoped = kids.on && kids.libraries.length ? this.sections().then(sections => Promise.all(sections
      .filter(section => kids.libraries.includes(String(section.key)) && (!f.type || section.type === f.type))
      .map(section => query(section.key)))) : [];
    const [global, local] = await Promise.all([
      query(undefined, rated ? rated.MaxOfficialRating : undefined),
      scoped,
    ]);
    return global.concat(...local);
  }

  async extras(id) {
    const [trailers, features] = await Promise.all([
      this.req(this.u('/Items/' + id + '/LocalTrailers'), { timeout: 8000 }).catch(() => []),
      this.req(this.u('/Items/' + id + '/SpecialFeatures'), { timeout: 8000 }).catch(() => []),
    ]);
    const SUBTYPE = { Trailer: 'trailer', DeletedScene: 'deletedScene', BehindTheScenes: 'behindTheScenes', Featurette: 'featurette',
      Interview: 'interview', Scene: 'scene', Sample: 'scene', Short: 'short', Clip: 'clip', Unknown: 'clip' };
    const seen = new Set();
    const out = [];
    asList(trailers).forEach(it => {
      const item = toPlex(it);
      if (!item) return;
      seen.add(it.Id);
      out.push(Object.assign(item, { extraType: 1, subtype: 'trailer' }));
    });
    asList(features).forEach(it => {
      const item = toPlex(it);
      if (!item || seen.has(it.Id) || /^Theme/.test(it.ExtraType || '')) return;
      const subtype = SUBTYPE[it.ExtraType] || 'clip';
      out.push(Object.assign(item, { subtype, extraType: subtype === 'trailer' ? 1 : 0 }));
    });
    return out;
  }

  // Seek previews from Jellyfin's trickplay (10.9+): sheets of pictures, each
  // `cols` x `rows`, one picture every `interval` ms. null when there are none.
  async previewThumbs(part) {
    if (!part || !part.itemId) return null;
    let sizes = part.trickplay;
    if (!sizes) {
      const r = await this.req(this.u('/Items'), { params: { Ids: part.itemId, Fields: 'Trickplay', EnableImages: false }, timeout: 8000 });
      const it = (r.Items || [])[0] || {};
      const all = it.Trickplay || {};
      sizes = all[part.id] || all[Object.keys(all)[0]] || null;
    }
    const widths = Object.keys(sizes || {}).map(Number).filter(Boolean);
    if (!widths.length) return null;
    // The size closest to the 320 px the player shows.
    const w = widths.sort((a, b) => Math.abs(a - 320) - Math.abs(b - 320))[0];
    const t = sizes[w];
    const cols = t.TileWidth || 10;
    const rows = t.TileHeight || 10;
    const count = t.ThumbnailCount || 0;
    if (!count || !t.Interval) return null;
    return {
      sheets: Math.ceil(count / (cols * rows)), count, cols, rows, interval: t.Interval,
      url: i => this.url('/Videos/' + part.itemId + '/Trickplay/' + w + '/' + i + '.jpg', { mediaSourceId: part.id }),
    };
  }
  async ownedGuids() { return new Set(); }     // Plex's catalog only

  async findPlayable(item, { fresh = false } = {}) {
    const kind = item.kind || item.type;
    if (!mediaKey(item)) return { status: 'unknown' };
    try {
      let hit = this.acquisitionIndex.get(kind);
      if (!hit || (!hit.pending && Date.now() - hit.at >= (fresh ? 1000 : 20000))) {
        hit = { pending: true };
        hit.items = (async () => {
          const rows = [];
          let total;
          do {
            const page = await this.req(this.u('/Items'), { timeout: 6000, params: {
              Recursive: true, IncludeItemTypes: kind === 'show' ? 'Series' : 'Movie',
              StartIndex: rows.length, Limit: 300, Fields: 'ProviderIds',
              SortBy: 'SortName', EnableImages: false, EnableUserData: false, EnableTotalRecordCount: true,
            } });
            if (!Array.isArray(page.Items) || !Number.isInteger(page.TotalRecordCount)) throw new Error('Invalid library page');
            total = page.TotalRecordCount;
            if (!page.Items.length && total > rows.length) throw new Error('Incomplete library page');
            for (const raw of page.Items) {
              const item = toPlex(raw);
              if (!item) continue;
              const { ratingKey, type, title, year, Guid } = item;
              rows.push({ ratingKey, type, title, year, Guid });
            }
          } while (rows.length < total && rows.length < 50000);
          return { rows, complete: rows.length >= total };
        })().then(items => {
          hit.pending = false;
          hit.at = Date.now();
          return items;
        }, error => {
          if (this.acquisitionIndex.get(kind) === hit) this.acquisitionIndex.delete(kind);
          throw error;
        });
        this.acquisitionIndex.set(kind, hit);
      }
      const { rows, complete } = await hit.items;
      const matches = rows.filter(x => matchMedia(item, x) === true);
      for (const match of matches) {
        if (kind === 'show') {
          let start = 0;
          while (start < 5000) {
            const result = await this.req('/Shows/' + encodeURIComponent(match.ratingKey) + '/Episodes', {
              timeout: 6000, params: { UserId: this.userId, IsMissing: false, Fields: 'MediaSources', StartIndex: start, Limit: 50 },
            });
            const episodes = result.Items || [];
            if (episodes.some(playableJellyfin)) return { status: 'ready', item: { ...match, jellyfin: true } };
            start += episodes.length;
            if (!episodes.length || (result.TotalRecordCount != null ? start >= result.TotalRecordCount : episodes.length < 50)) break;
          }
        } else {
          const raw = await this.req(this.u('/Items/' + encodeURIComponent(match.ratingKey)), { timeout: 6000 });
          if (playableJellyfin(raw)) return { status: 'ready', item: toPlex(raw) };
        }
      }
      return playbackState(item, rows, complete);
    } catch (e) {
      return { status: 'unknown' };
    }
  }

  // --- watched state, progress ---

  scrobble(id) { return this.req(this.u('/PlayedItems/' + id), { method: 'POST' }); }
  unscrobble(id) { return this.req(this.u('/PlayedItems/' + id), { method: 'DELETE' }); }

  // Jellyfin has no "hide from Continue Watching": clearing the position does it.
  removeFromContinueWatching(id) {
    return this.req(this.u('/Items/' + id + '/UserData'), { method: 'POST', body: { PlaybackPositionTicks: 0 } });
  }

  // Plex-style timeline report: { ratingKey, state, time, duration }.
  timeline({ ratingKey, state, time }) {
    const p = this.playing[ratingKey] || {};
    const body = {
      ItemId: ratingKey, PositionTicks: Math.max(0, Math.floor(time || 0)) * TICKS, IsPaused: state === 'paused',
      PlaySessionId: p.session, MediaSourceId: p.source, PlayMethod: p.method || 'DirectPlay', CanSeek: true,
    };
    let path = '/Sessions/Playing/Progress';
    if (state === 'stopped') { path = '/Sessions/Playing/Stopped'; delete this.playing[ratingKey]; }
    else if (!p.started) { path = '/Sessions/Playing'; this.playing[ratingKey] = Object.assign(p, { started: true }); }
    return this.req(path, { method: 'POST', body, timeout: 8000 }).catch(() => {});
  }

  selectStreams() { return Promise.resolve(); }   // Jellyfin keeps no per-file choice

  // Remote subtitle providers (Open Subtitles and the like). The language is
  // the 3-letter code Jellyfin expects. Download is POST of the result id;
  // the caller re-reads the item for the new stream.
  searchSubtitles(item, language, opts) {
    const o = opts || {};
    const code = iso3(language);
    const itemId = o.itemId || subtitleItemId(item);
    return this.req('/Items/' + encodeURIComponent(itemId) + '/RemoteSearch/Subtitles/' + encodeURIComponent(code), { timeout: 25000, signal: o.signal })
      .then(mapJellyfinSubtitleSearch);
  }

  downloadSubtitle(item, result, opts) {
    const o = opts || {};
    const id = (result && (result.id || result.key)) || '';
    const itemId = o.itemId || subtitleItemId(item);
    return this.req('/Items/' + encodeURIComponent(itemId) + '/RemoteSearch/Subtitles/' + encodeURIComponent(id), {
      method: 'POST', timeout: 60000, signal: o.signal,
    });
  }

  // --- converting what the TV can't play ---

  // Ask Jellyfin how to convert, and return { url, decision } where decision
  // looks like the Plex transcode decision the player shows.
  async prepareTranscode(item, { session, offsetMs = 0, mediaSourceId, maxBitrate, audioStreamID, subtitleStreamID, forceVideo = false } = {}) {
    const codecs = jellyfinTranscodeCodecs();
    const profile = {
      MaxStreamingBitrate: maxBitrate ? maxBitrate * 1000 : 140000000,
      MaxStaticBitrate: 200000000,
      DirectPlayProfiles: [],
      TranscodingProfiles: [{
        Container: 'ts', Type: 'Video', Protocol: 'hls', Context: 'Streaming',
        VideoCodec: codecs.VideoCodec, AudioCodec: codecs.AudioCodec, MaxAudioChannels: '6', BreakOnNonKeyFrames: true,
      }],
      ContainerProfiles: [],
      // No Dolby Vision through this player (Samsung has none; webOS <video>
      // does not pass a Dolby Vision signal). Only Dolby Vision with an
      // HDR10/SDR/HLG picture underneath counts as playable, so profile 5
      // gets converted (tone mapped).
      CodecProfiles: [{ Type: 'Video', Codec: 'hevc', Conditions: [{ Condition: 'EqualsAny', Property: 'VideoRangeType',
        Value: 'SDR|HDR10|HDR10Plus|HLG|DOVIWithHDR10|DOVIWithHLG|DOVIWithSDR|DOVIWithHDR10Plus', IsRequired: false }] }],
      SubtitleProfiles: ['srt', 'subrip', 'ass', 'ssa', 'vtt', 'webvtt'].map(Format => ({ Format, Method: 'External' })),
    };
    const r = await this.req('/Items/' + item.ratingKey + '/PlaybackInfo', { method: 'POST', timeout: 30000, body: {
      UserId: this.userId, StartTimeTicks: Math.floor(offsetMs) * TICKS, MediaSourceId: mediaSourceId,
      // subtitleStreamID is set only for picture tracks (player.js). Text,
      // embedded or not, already has an .srt address and is drawn here, so
      // Jellyfin is not asked to burn it and the video can be copied.
      AudioStreamIndex: audioStreamID, SubtitleStreamIndex: subtitleStreamID != null ? subtitleStreamID : -1,
      MaxStreamingBitrate: profile.MaxStreamingBitrate, EnableDirectPlay: false, EnableDirectStream: false,
      EnableTranscoding: true, AllowVideoStreamCopy: !maxBitrate && !forceVideo, AllowAudioStreamCopy: true, DeviceProfile: profile,
    } });
    const src = (r.MediaSources || []).find(s => s.Id === mediaSourceId) || (r.MediaSources || [])[0];
    if (!src || !src.TranscodingUrl) throw new Error('Jellyfin couldn\'t convert this file');
    this.playing[item.ratingKey] = { session: r.PlaySessionId, source: src.Id, method: 'Transcode' };
    this.activeSession = r.PlaySessionId;
    const reasons = (src.TranscodeReasons || []).join(' ');
    const q = new URLSearchParams(src.TranscodingUrl.split('?')[1] || '');
    const videoCopied = !maxBitrate && !forceVideo && subtitleStreamID == null && !/Video|Resolution|Bitrate|Framerate|RefFrames|Level|Profile|Anamorphic|Interlaced|BitDepth|Subtitle|Range/i.test(reasons);
    const audioCopied = !/Audio/i.test(reasons);
    const decision = { Metadata: [{ Media: [{ videoResolution: '', bitrate: maxBitrate || 0, Part: [{ Stream: [
      { streamType: 1, decision: videoCopied ? 'copy' : 'transcode', codec: (q.get('VideoCodec') || 'h264').split(',')[0] },
      { streamType: 2, decision: audioCopied ? 'copy' : 'transcode', codec: (q.get('AudioCodec') || 'aac').split(',')[0] },
    ].concat(subtitleStreamID != null ? [{ streamType: 3, decision: 'burn' }] : []) }] }] }] };
    let url = this.uri + src.TranscodingUrl;
    if (!/[?&]api_key=/i.test(url)) url += (url.indexOf('?') < 0 ? '?' : '&') + 'api_key=' + encodeURIComponent(this.token);
    return { url, decision };
  }

  stopTranscode() {
    const s = this.activeSession;
    this.activeSession = null;
    if (!s) return Promise.resolve();
    return this.req('/Videos/ActiveEncodings', { method: 'DELETE', params: { deviceId: clientId, playSessionId: s }, timeout: 5000 }).catch(() => {});
  }

  // --- library maintenance ---

  deleteItem(id) { return this.req('/Items/' + id, { method: 'DELETE', timeout: 30000 }); }
  scanSection() { return this.req('/Library/Refresh', { method: 'POST' }).catch(() => {}); }
  refresh(id) {
    return this.req('/Items/' + id + '/Refresh', { method: 'POST', params: {
      metadataRefreshMode: 'Default', imageRefreshMode: 'Default', replaceAllMetadata: false, replaceAllImages: false,
    } }).catch(() => {});
  }
}
