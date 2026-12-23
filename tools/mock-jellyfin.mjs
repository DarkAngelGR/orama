// One origin for screenshots: Orama's app/ plus a fake Jellyfin library.
// node tools/mock-jellyfin.mjs [app-dir] [port]
// Prints "MOCK http://127.0.0.1:PORT" and serves until killed.
import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const APP = path.resolve(process.argv[2] || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'app'));
const PORT = Number(process.argv[3] || 0);
const U = 'u1';
const TICK = 10000;
const MIN = 60000 * TICK;
const DAY = 86400000;
const EPOCH = Date.UTC(2024, 2, 1);

const PAL = [['#3b2f7a', '#120d24'], ['#8a3b2f', '#1f0e0b'], ['#2f6a7a', '#0c1a1f'], ['#5c7a2f', '#121a0b'], ['#7a2f63', '#1c0b18'], ['#7a6a2f', '#1f1a0b'], ['#2f4a7a', '#0b111f'], ['#7a4a2f', '#1f130b']];
const MOVIES = ['Night Harbor', 'The Long Field', 'Paper Moons', 'Glass Orchard', 'Northbound', 'The Quiet Engine', 'Saltwater Kings', 'Ember Street', 'A Map of Rain', 'Hollow Bay', 'The Ninth Bell', 'Copper Sky', 'Low Tide', 'Winter Static', 'The Lantern House', 'Iron Meridian', 'Small Hours', 'Red Canyon Line', 'Second Light', 'The Archivist', 'Velvet Frontier', 'Distant Shore', 'Blue Hour', 'Stone Garden', 'Last Ferry', 'Silver Thread', 'The Cartographer', 'Midnight Relay'];
const SHOWS = ['Station Eleven North', 'The Orchard Years', 'Signal & Noise', 'Harbor Lights', 'Field Notes', 'The Long Way Home', 'Parallel Rooms', 'Coastline'];
const GENRES = [['Thriller', 'Mystery'], ['Drama'], ['Sci-Fi', 'Adventure'], ['Comedy', 'Drama'], ['Crime'], ['Romance', 'Drama']];
const SUMMARY = 'A harbour pilot finds a ship that isn\'t on any manifest, and a crew that insists it\'s still 1987. The closer she gets to the truth, the less the town wants it found.';

const movie = (name, i) => ({
  Id: 'm' + i, Name: name, Type: 'Movie', ProductionYear: 2014 + (i % 11), Overview: SUMMARY,
  RunTimeTicks: (88 + (i * 7) % 60) * MIN, OfficialRating: ['PG-13', 'R', '12', '16'][i % 4],
  CommunityRating: 6.4 + (i % 9) * 0.3, CriticRating: 60 + (i * 5) % 40, Genres: GENRES[i % GENRES.length],
  ImageTags: { Primary: 'p' }, BackdropImageTags: ['b'],
  DateCreated: new Date(EPOCH - i * DAY).toISOString(),
  PremiereDate: (2014 + (i % 11)) + '-03-14T00:00:00Z',
  UserData: i < 5 ? { PlaybackPositionTicks: (20 + i * 9) * MIN, Played: false } : { Played: i % 3 === 0 },
  People: [{ Name: 'M. Lindqvist', Type: 'Director' }, { Name: 'Ana Ferreira', Type: 'Actor', Role: 'Ines', Id: 'pa' }, { Name: process.env.MOCK_LONG_NAMES === '1' ? 'Jonah Reyes With A Very Long Professional Name That Should Wrap' : 'Jonah Reyes', Type: 'Actor', Role: 'Cole', Id: 'pb' }],
  Studios: [{ Name: 'Northlight Pictures' }],
});
const show = (name, i) => ({
  Id: 's' + i, Name: name, Type: 'Series', ProductionYear: 2018 + (i % 6), Overview: SUMMARY, OfficialRating: 'TV-14',
  CommunityRating: 7.2 + (i % 5) * 0.3, Genres: GENRES[(i + 2) % GENRES.length], ImageTags: { Primary: 'p' }, BackdropImageTags: ['b'],
  ChildCount: 3, RecursiveItemCount: 24, UserData: { UnplayedItemCount: 10 },
  DateCreated: new Date(EPOCH - i * DAY / 2).toISOString(),
});
const episode = (s, n, season = 1) => ({
  Id: 'e' + s.Id + 's' + season + 'e' + n, Name: ['Pilot', 'The Crossing', 'Low Water', 'Undertow'][n % 4], Type: 'Episode', SeriesId: s.Id, SeriesName: s.Name,
  SeasonId: s.Id + 'x' + season, SeasonName: 'Season ' + season, IndexNumber: n, ParentIndexNumber: season, Overview: SUMMARY, RunTimeTicks: 48 * MIN,
  ImageTags: { Primary: 'p' }, SeriesPrimaryImageTag: 'p', ParentBackdropItemId: s.Id, ParentBackdropImageTags: ['b'],
  UserData: { PlaybackPositionTicks: n === 2 ? 14 * MIN : 0 },
});
const movies = MOVIES.map(movie);
const shows = SHOWS.map(show);
const all = new Map([...movies, ...shows].map(x => [x.Id, x]));
all.set('box1', { Id: 'box1', Name: 'Harbor Stories' });
all.set('box2', { Id: 'box2', Name: 'Signal Collection' });
all.set('pl1', { Id: 'pl1', Name: 'Late Night' });
const LONG_BIO = 'Ana Ferreira grew up beside the harbour and spent thirty years playing women who keep other people\'s secrets. '.repeat(18);
const PEOPLE = {
  pa: {
    Id: 'pa', Name: 'Ana Ferreira', Type: 'Person', Overview: LONG_BIO,
    PremiereDate: '1974-06-12T00:00:00.0000000Z', ProductionLocations: ['Lisbon, Portugal'],
    ProviderIds: { Tmdb: '9001' }, ImageTags: { Primary: 'p' },
  },
  pb: {
    Id: 'pb', Name: 'Jonah Reyes With A Very Long Professional Name That Should Wrap', Type: 'Person',
    Overview: 'A supporting actor.', PremiereDate: '1988-01-20T00:00:00.0000000Z',
    ProductionLocations: ['Valparaíso'], ProviderIds: { Tmdb: '9002' }, ImageTags: { Primary: 'p' },
  },
};
const addedSubs = new Map();
const plexSubs = new Map();
const sources = id => [{
  Id: id, Container: 'mkv', Bitrate: 18000000, Size: 9e9, Path: '/media/x.mkv', DefaultAudioStreamIndex: 1, DefaultSubtitleStreamIndex: -1,
  MediaStreams: [
    { Type: 'Video', Index: 0, Codec: 'hevc', Width: 3840, Height: 2160, DisplayTitle: '4K HEVC', VideoRangeType: 'HDR10' },
    { Type: 'Audio', Index: 1, Codec: 'eac3', Channels: 6, Language: 'eng', DisplayTitle: 'English EAC3 5.1' },
    { Type: 'Audio', Index: 2, Codec: 'aac', Channels: 2, Language: 'ell', DisplayTitle: 'Greek AAC Stereo' },
    { Type: 'Subtitle', Index: 3, Codec: 'subrip', Language: 'eng', DisplayTitle: 'English', IsTextSubtitleStream: true },
    { Type: 'Subtitle', Index: 4, Codec: 'subrip', Language: 'ell', DisplayTitle: 'Greek', IsTextSubtitleStream: true },
  ].concat(addedSubs.get(id) || []),
}];

function svg(id, kind) {
  const it = all.get(id) || all.get(String(id).replace(/^e(s\d+)s\d+e\d+$/, '$1')) || { Name: '' };
  let h = 0;
  for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const [a, b] = PAL[h % PAL.length];
  const [w, ht] = kind === 'Backdrop' ? [1920, 1080] : kind === 'Thumb' ? [1280, 720] : [600, 900];
  const fs = kind === 'Backdrop' ? 0 : 54;
  const words = String(it.Name).split(' ');
  const lines = [];
  let cur = '';
  for (const wd of words) {
    if ((cur + ' ' + wd).trim().length > 12) { if (cur) lines.push(cur); cur = wd; }
    else cur = (cur + ' ' + wd).trim();
  }
  if (cur) lines.push(cur);
  const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const text = fs ? lines.map((l, i) => `<text x="44" y="${ht - 60 - (lines.length - 1 - i) * 64}" font-family="'Liberation Serif',serif" font-size="${fs}" font-weight="700" fill="#fff" fill-opacity=".92">${esc(l)}</text>`).join('') : '';
  const orb = kind === 'Backdrop'
    ? `<circle cx="1400" cy="380" r="520" fill="${a}" fill-opacity=".9"/><circle cx="1650" cy="760" r="300" fill="${PAL[(h + 3) % PAL.length][0]}" fill-opacity=".55"/>`
    : `<circle cx="${w * 0.7}" cy="${ht * 0.3}" r="${w * 0.55}" fill="${a}" fill-opacity=".85"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${ht}" viewBox="0 0 ${w} ${ht}"><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${b}" stop-opacity="0"/><stop offset="1" stop-color="${b}"/></linearGradient><rect width="100%" height="100%" fill="${b}"/>${orb}<rect width="100%" height="100%" fill="url(#g)"/>${text}</svg>`;
}

const TYPES = { css: 'text/css', js: 'text/javascript', html: 'text/html', png: 'image/png', woff2: 'font/woff2', svg: 'image/svg+xml', json: 'application/json' };

function json(res, body) {
  res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

function fileFor(urlPath) {
  const rel = decodeURIComponent(urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, ''));
  const f = path.resolve(APP, rel);
  const inside = path.relative(APP, f);
  if (!inside || inside.startsWith('..') || path.isAbsolute(inside)) return null;
  if (!existsSync(f) || !statSync(f).isFile()) return null;
  return f;
}

createServer((req, res) => {
  let url;
  try { url = new URL(req.url, 'http://127.0.0.1'); }
  catch (e) { res.writeHead(400); res.end(); return; }
  const p = url.pathname;
  const q = url.searchParams;
  let m;
  if (p === '/seed') {
    res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' });
    res.end(`<!DOCTYPE html><meta charset="utf-8"><script>
if (location.search !== '?fresh') localStorage.clear();
const S=(k,v)=>localStorage.setItem('ss.'+k,JSON.stringify(v));
if (location.search === '?page') {S('cwOpens','page');S('cwResumeDefault',true);}
S('season','off');
S('token','demo');
S('user',{title:'Alex',uuid:'${U}'});
S('server',{kind:'jellyfin',uri:location.origin,token:'demo',name:'Living room',id:'demo',userId:'${U}',admin:true});
S('animations',false);
S('upMode','off');
location.href='/index.html';
</script>`);
    return;
  }
  if (p.includes('webapis.js')) {
    res.writeHead(200, { 'Content-Type': 'text/javascript', 'Cache-Control': 'no-store' });
    res.end('/* tv stub */');
    return;
  }
  if ((m = /^\/Items\/([^/]+)\/Images\/(\w+)/.exec(p))) {
    res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'no-store' });
    res.end(svg(m[1], m[2]));
    return;
  }
  if (p === '/System/Info' || p === '/System/Info/Public') return json(res, { ServerName: 'Living room', Id: 'demo', Version: '10.10.0' });
  if (p === '/SyncPlay/List') return json(res, []);
  if (p === `/Users/${U}/Views`) return json(res, { Items: [{ Id: 'lib-m', Name: 'Movies', CollectionType: 'movies' }, { Id: 'lib-s', Name: 'Shows', CollectionType: 'tvshows' }] });
  if (p === `/Users/${U}/Items/Resume`) return json(res, { Items: [movies[0], episode(shows[0], 2), movies[1], movies[2], episode(shows[3], 5), movies[3], movies[4]] });
  if (p === '/Shows/NextUp') return json(res, { Items: shows.slice(0, 6).map((s, i) => episode(s, i + 1)) });
  if (p === `/Users/${U}/Items/Latest`) return json(res, q.get('ParentId') === 'lib-s' ? shows : movies.slice(6, 20));
  if (p === `/Users/${U}/Items`) {
    const pid = q.get('ParentId') || '';
    const types = q.get('IncludeItemTypes') || '';
    if (q.get('PersonIds')) {
      const pid = q.get('PersonIds');
      const pool = (pid === 'lib-s' || q.get('ParentId') === 'lib-s' ? shows : movies)
        .filter(item => (item.People || []).some(p => p.Id === pid) || pid === 'pa' || pid === 'pb');
      const list = q.get('ParentId') === 'lib-s' ? shows.filter((_, i) => i < 3) : movies.filter((_, i) => i < 6);
      const items = pool.length ? pool : list;
      return json(res, { Items: items, TotalRecordCount: items.length });
    }
    if (q.get('searchTerm')) {
      const term = q.get('searchTerm').toLowerCase();
      const results = [...movies, ...shows].filter(item => item.Name.toLowerCase().includes(term));
      return json(res, { Items: results, TotalRecordCount: results.length });
    }
    if (types === 'BoxSet') {
      const sets = [
        { Id: 'box1', Name: 'Harbor Stories', Type: 'BoxSet', ProductionYear: 2018, ParentId: 'lib-m', ChildCount: 3, ImageTags: { Primary: 'p' }, Overview: SUMMARY },
        { Id: 'box2', Name: 'Signal Collection', Type: 'BoxSet', ProductionYear: 2020, ParentId: 'lib-s', ChildCount: 2, ImageTags: { Primary: 'p' }, Overview: SUMMARY },
      ];
      const items = pid ? sets.filter(b => b.ParentId === pid) : sets;
      return json(res, { Items: items, TotalRecordCount: items.length });
    }
    if (types === 'Playlist') {
      const media = q.get('MediaTypes') || '';
      const lists = [{ Id: 'pl1', Name: 'Late Night', Type: 'Playlist', MediaType: 'Video', ChildCount: 4, ImageTags: { Primary: 'p' }, Overview: SUMMARY }];
      const items = media && media !== 'Video' ? [] : lists;
      return json(res, { Items: items, TotalRecordCount: items.length });
    }
    if (pid === 'box1') return json(res, { Items: movies.slice(0, 3), TotalRecordCount: 3 });
    if (pid === 'box2') return json(res, { Items: shows.slice(0, 2), TotalRecordCount: 2 });
    if (pid === 'pl1') return json(res, { Items: movies.slice(3, 7), TotalRecordCount: 4 });
    // Detail → Top rated: every episode of the show, with a few scores.
    if (q.get('IncludeItemTypes') === 'Episode' && q.get('Recursive') === 'true' && /^s\d+$/.test(pid)) {
      const s = all.get(pid);
      if (!s) return json(res, { Items: [], TotalRecordCount: 0 });
      const items = [];
      for (let season = 1; season <= 3; season++) {
        for (let n = 1; n <= 8; n++) {
          const ep = episode(s, n, season);
          if (n === 5) ep.CriticRating = 62 + season * 10;
          else if (n !== 8) ep.CommunityRating = Math.round((6 + ((season + n) % 4) * 0.8) * 10) / 10;
          items.push(ep);
        }
      }
      return json(res, { Items: items, TotalRecordCount: items.length });
    }
    if (/^s\d+$/.test(pid)) return json(res, { Items: [1, 2, 3].map(n => ({ Id: pid + 'x' + n, Name: 'Season ' + n, Type: 'Season', IndexNumber: n, SeriesId: pid, RecursiveItemCount: 8, ImageTags: { Primary: 'p' }, UserData: { UnplayedItemCount: 8 } })) });
    if (/x\d+$/.test(pid)) {
      const [id, season] = pid.split('x');
      return json(res, { Items: [1, 2, 3, 4, 5, 6, 7, 8].map(n => episode(all.get(id), n, Number(season))) });
    }
    const list = (pid === 'lib-s' ? shows : movies).slice();
    if (q.get('SortBy') === 'SortName') {
      list.sort((a, b) => a.Name.localeCompare(b.Name, 'en'));
      if (q.get('SortOrder') === 'Descending') list.reverse();
    }
    const start = Number(q.get('StartIndex') || 0);
    const lim = Number(q.get('Limit') || 100);
    return json(res, { Items: list.slice(start, start + lim), TotalRecordCount: list.length });
  }
  if ((m = new RegExp('^/Users/' + U + '/Items/([^/]+)$').exec(p))) {
    const epId = /^e(s\d+)s(\d+)e(\d+)$/.exec(m[1]);
    if (epId) {
      const s = all.get(epId[1]);
      if (!s) { res.writeHead(404); res.end(); return; }
      const ep = episode(s, Number(epId[3]), Number(epId[2]));
      return json(res, Object.assign({}, ep, { MediaSources: sources(ep.Id) }));
    }
    const person = PEOPLE[m[1]];
    if (person) return json(res, person);
    const it = all.get(m[1]);
    if (!it) { res.writeHead(404); res.end(); return; }
    return json(res, Object.assign({}, it, it.Type === 'Movie' ? { MediaSources: sources(it.Id), Taglines: ['Some ships never left port.'] } : {}));
  }
  if ((m = /^\/Items\/([^/]+)\/RemoteSearch\/Subtitles\/([^/]+)$/.exec(p))) {
    const itemId = m[1];
    const code = decodeURIComponent(m[2]);
    if (req.method === 'POST') {
      if (code === 'nope') { res.writeHead(403); res.end(); return; }
      const list = addedSubs.get(itemId) || [];
      const index = 20 + list.length;
      list.push({
        Type: 'Subtitle', Index: index, Codec: 'subrip', Language: 'eng', DisplayTitle: 'English',
        Title: 'downloaded', IsTextSubtitleStream: true, IsExternal: true,
      });
      addedSubs.set(itemId, list);
      res.writeHead(204); res.end(); return;
    }
    if (code === 'zzz') return json(res, []);
    if (code === 'nope') { res.writeHead(403); res.end(); return; }
    return json(res, [
      { Id: 'sub-' + code + '-1', ProviderName: 'Open Subtitles', Name: 'Movie.2020.1080p.BluRay', Format: 'srt', Author: 'demo', Comment: '', DownloadCount: 1200, CommunityRating: 8.2, IsHashMatch: true },
      { Id: 'sub-' + code + '-2', ProviderName: 'Podnapisi', Name: 'Movie.2020.WEBRip', Format: 'srt', DownloadCount: 40, IsHashMatch: false },
    ]);
  }
  if ((m = /^\/library\/metadata\/([^/]+)\/subtitles$/.exec(p))) {
    const id = m[1];
    if (req.method === 'PUT') {
      const key = q.get('key') || '';
      const list = plexSubs.get(id) || [];
      list.push({ id: 900 + list.length, streamType: 3, codec: q.get('codec') || 'srt', key: '/library/streams/' + (900 + list.length), language: 'English', languageCode: q.get('language') || 'en', displayTitle: 'English', title: 'downloaded' });
      plexSubs.set(id, list);
      return json(res, {});
    }
    const language = q.get('language') || 'en';
    if (language === 'zzz') return json(res, { MediaContainer: { size: 0, Stream: [] } });
    return json(res, { MediaContainer: { size: 1, Stream: [
      { streamType: 3, codec: 'srt', key: '/library/streams/ondemand-' + language, language: 'English', languageCode: language, providerTitle: 'OpenSubtitles', displayTitle: 'English', title: 'Movie.2020.1080p', score: 240, hearingImpaired: 0, forced: 0 },
    ] } });
  }
  if ((m = /^\/library\/metadata\/([^/]+)$/.exec(p))) {
    const extra = plexSubs.get(m[1]) || [];
    return json(res, { MediaContainer: { Metadata: [{ ratingKey: m[1], type: 'movie', title: 'Mock', Media: [{ id: 'src' + m[1], Part: [{ id: 'part' + m[1], Stream: [
      { id: 1, streamType: 1, codec: 'hevc' },
      { id: 2, streamType: 2, codec: 'aac', languageCode: 'eng' },
    ].concat(extra) }] }] }] } });
  }
  if (p === '/video/:/transcode/universal/subtitles' || /^\/library\/streams\//.test(p)) {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end('1\n00:00:01,000 --> 00:00:02,000\nHello\n\n');
    return;
  }
  if (p.startsWith('/MediaSegments') || /ThemeSongs|Similar|SpecialFeatures|LocalTrailers/.test(p)) return json(res, { Items: [] });
  if (p.startsWith('/Sessions') || p.startsWith('/Users/' + U + '/PlayingItems')) { res.writeHead(204); res.end(); return; }

  const f = fileFor(p);
  if (f) {
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(f).slice(1)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(readFileSync(f));
    return;
  }
  if ((m = /^\/Persons\/([^/]+)$/.exec(p))) {
    const person = PEOPLE[decodeURIComponent(m[1])] || Object.values(PEOPLE).find(x => x.Name === decodeURIComponent(m[1]));
    return json(res, person || { Items: [] });
  }
  if (/^\/(Users|Shows|Items|Videos|Audio|Genres|Persons)/.test(p)) return json(res, { Items: [] });
  res.writeHead(404);
  res.end();
}).listen(PORT, '127.0.0.1', function () {
  process.stdout.write('MOCK http://127.0.0.1:' + this.address().port + '\n');
});

// Fake MediaDash for the Server screen. Jellyfin above already signs in an admin,
// which is who Orama treats as the server owner.
if (process.env.MOCK_MEDIADASH === '1') {
  let wrong = 0;
  const readJson = req => new Promise(resolve => {
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      try { resolve(raw ? JSON.parse(raw) : {}); } catch (e) { resolve({}); }
    });
  });
  const dash = () => {
    const now = Date.now() / 1000;
    return {
      product: 'mediadash', version: '1.4.0', title: 'dagrhome', host: 'DXP4800Plus',
      level: 'bad', headline: 'Radarr is down', playing: 2,
      system: {
        cpu: 24, mem: 30, temp: 61, uptime_s: 2030400,
        disks: [{ name: 'Media · /volume1', free: 12094627905536, used_pct: 38.5 }],
      },
      problems: [
        { id: 'radarr', name: 'Radarr', status: 'down', text: 'Not reachable', note: 'Container exited', since: now - 20 * 60 },
        { id: 'sonarr', name: 'Sonarr', status: 'warn', text: 'Indexers failing', note: '2 of 6', since: now - 3 * 60 },
      ],
      services: [
        { id: 'radarr', name: 'Radarr', group: 'Automation', status: 'down', text: 'Not reachable', note: 'Container exited', uptime_24h: 0.12, update: 'available', version_from: '5.14.0', version_to: '5.15.1', actions: ['restart', 'update', 'test_indexers'] },
        { id: 'sonarr', name: 'Sonarr', group: 'Automation', status: 'warn', text: 'Indexers failing', note: '2 of 6', uptime_24h: 0.99, update: null, actions: ['restart', 'test_indexers'] },
        { id: 'bazarr', name: 'Bazarr', group: 'Automation', status: 'updating', text: 'Pulling update', note: null, uptime_24h: null, update: 'pulling', version_from: '1.4.2', version_to: '1.5.0', actions: [] },
        { id: 'plex', name: 'Plex', group: 'Media', status: 'ok', text: 'Running', note: null, uptime_24h: 0.998, update: 'current', actions: ['restart'] },
        { id: 'jellyfin', name: 'Jellyfin', group: 'Media', status: 'ok', text: 'Running', note: null, uptime_24h: 0.997, update: 'available', version_from: '10.10.7', version_to: '10.11.0', actions: ['restart', 'update'] },
        { id: 'tailscale', name: 'Tailscale', group: 'Network', status: 'ok', text: 'Connected', note: null, uptime_24h: 1, update: 'available', version_from: '1.70.0', version_to: '1.72.1', actions: ['restart', 'update'] },
      ],
      downloads: [
        { id: 'dl-long-field', title: 'The Long Field', client: 'qBittorrent', progress: 0.42, eta_s: 1800, state: 'downloading' },
        { id: 'dl-harbor', title: 'Harbor Lights S02E04', client: 'SABnzbd', progress: 0.81, eta_s: 240, state: 'downloading' },
        { id: 'dl-harbor-2', title: 'Harbor Lights S02E04', client: 'SABnzbd', progress: 0.15, eta_s: 3600, state: 'downloading' },
      ],
      updates: { available: ['tailscale', 'radarr'], running: 'bazarr', checked: now },
      actions_enabled: true,
    };
  };
  const send = (res, status, body) => {
    const payload = JSON.stringify(body);
    res.writeHead(status, {
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(payload),
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Private-Network': 'true',
    });
    res.end(payload);
  };
  const presentedPassword = req => {
    const m = /^Basic\s+([A-Za-z0-9+/]+=*)$/i.exec(String(req.headers.authorization || ''));
    if (!m) return '';
    const raw = Buffer.from(m[1], 'base64').toString('utf8');
    return raw.startsWith('orama:') ? raw.slice('orama:'.length) : '';
  };
  const md = createServer(async (req, res) => {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Private-Network': 'true',
        'Access-Control-Max-Age': '600',
      });
      res.end();
      return;
    }
    const pathOnly = (req.url || '').split('?')[0];
    if (req.method === 'GET' && pathOnly === '/api/tv/server') { send(res, 200, dash()); return; }
    if (req.method === 'POST' && pathOnly === '/api/tv/action') {
      const body = await readJson(req);
      if (!/application\/json/i.test(req.headers['content-type'] || '')) {
        send(res, 415, { error: 'Send JSON', code: 'content_type' });
        return;
      }
      const pw = presentedPassword(req);
      if (pw !== 'test') {
        wrong += 1;
        if (wrong >= 5) send(res, 429, { error: 'locked', code: 'lockout' });
        else send(res, 401, { error: 'password required', code: 'auth' });
        return;
      }
      wrong = 0;
      const action = body.action || '';
      const known = ['restart', 'update', 'update_all', 'check_updates', 'test_indexers'];
      if (!known.includes(action)) { send(res, 400, { error: 'Unknown action', code: 'bad_request' }); return; }
      if (!body.force && (action === 'restart' || action === 'update' || action === 'update_all')) {
        if (body.id === 'jellyfin' && action !== 'update_all') {
          send(res, 409, { error: 'Someone is watching on Jellyfin', code: 'playing', watching: ['Jellyfin'] });
          return;
        }
        if (action === 'restart' && body.id === 'plex') {
          send(res, 409, { error: 'Someone is watching on Plex', code: 'playing', watching: ['Plex'] });
          return;
        }
      }
      if (action === 'test_indexers') {
        send(res, 429, { error: 'Indexers were tested a moment ago. Try again in a minute.', code: 'cooldown' });
        return;
      }
      const name = body.id ? body.id.charAt(0).toUpperCase() + body.id.slice(1) : '';
      const message = action === 'restart' ? 'Restarting ' + (name || 'it') + '…'
        : action === 'update' ? 'Updating ' + (name || 'it') + '…'
        : action === 'update_all' ? 'Updating 2 services. Jellyfin waits until playback ends.'
        : action === 'check_updates' ? 'Checking for updates…'
        : 'Testing indexers…';
      send(res, 200, { ok: true, message, queued: true });
      return;
    }
    send(res, 404, { error: 'Not found' });
  });
  md.on('error', e => { console.error('mediadash mock ' + e.message); });
  md.listen(8765, '127.0.0.1', () => process.stdout.write('MEDIADASH http://127.0.0.1:8765\n'));
}
