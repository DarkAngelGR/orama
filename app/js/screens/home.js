// Home: hero for the focused item, nav bar, and Plex's home hubs as rows.
// The last hub payload is cached so a cold start paints instantly.
import { h, setText, setTransform, toggleClass } from '../util/dom.js';
import { BETA } from '../config.js';
import { Row } from '../ui/row.js';
import { useAmbience, HeroArt, legacyGradients } from '../ui/backdrop.js';
import { session, isJellyfin } from '../session.js';
import { confirmSavedServer } from '../plex/auth.js';
import { metaParts, techChips, duration } from '../util/format.js';
import { ratingLabel } from '../util/rated.js';
import { isFast } from '../input.js';
import * as store from '../util/store.js';
import { openItem, playItem, activateRail, openCatalogLookup, openCatalog } from '../nav.js';
import { error, log } from '../util/log.js';
import * as updates from '../plex/updates.js';
import * as notifications from '../plex/notifications.js';
import * as downloads from '../plex/downloads.js';
import { leftQueue, findReady, placeReady, queueId } from '../plex/ready.js';
import { notice } from '../ui/notice.js';
import { showLogo } from '../ui/logo.js';
import { Picker } from '../ui/picker.js';
import * as watchlist from '../plex/watchlist.js';
import * as mediadash from '../plex/mediadash.js';
import * as together from '../plex/together.js';
import { cwOpens } from '../player/options.js';
import { apertureImage } from '../ui/images.js';
import { activeTasteKey, discoverySections, prepareRecommendations, requestablePicks } from '../plex/recommendations.js';
import { readTaste, setFeedback } from '../util/taste.js';
import { currentRequests, describeRequest, subscribeRequests, tracked } from '../plex/requests.js';
import { arm, homeEnter, homeReady } from '../util/perf.js';
import { enabled as kidsOn, filterHubs, playbackBlocked } from '../util/kids.js';
import { libraryItem, openTitleMenu, holdHint as holdHintText } from '../ui/tilemenu.js';
import { Rail } from '../ui/rail.js';
import { dress, seasonOn } from '../ui/season.js';
import { isTizen } from '../platform/tizen.js';

// Once per app start, a few seconds after home appears: is there a newer
// Orama? Mentioned once per version.
let updateChecked = false;
function checkForUpdate() {
  if (BETA || kidsOn() || updateChecked) return;
  updateChecked = true;
  setTimeout(() => {
    updates.latest().then(l => {
      if (!l || !l.version) return;
      store.set('upLatest', l.version);
      if (updates.shouldNotify(l.version)) notice('Orama ' + l.version + ' is available  ·  Settings › Updates');
    }, () => {});
  }, 6000);
}

const TASTE_ROW = 'orama.for-you';

export { libraryItem };

function acquisitionHub(hub) {
  return /(?:^|[.])(?:discover|downloads|requests?|upcoming|worth-requesting|catalog)(?:[.]|$)/i.test(hub.hubIdentifier || '') ||
    /^(?:discover|downloads?|downloading|requests?|coming up|worth requesting|not on your server)$/i.test(hub.title || '');
}

function acquisitionItem(item) {
  return item.arr || item.catalog || item.request || item.download || item.upcoming;
}

function slimHub(hub) {
  // Keep the cache small: only fields the home screen renders.
  const keep = ['ratingKey', 'key', 'type', 'title', 'grandparentTitle', 'parentTitle', 'year', 'thumb', 'art',
    'grandparentThumb', 'grandparentArt', 'parentThumb', 'index', 'parentIndex', 'duration', 'viewOffset',
    'viewCount', 'leafCount', 'viewedLeafCount', 'childCount', 'contentRating', 'audienceRating', 'summary',
    'audienceRatingImage', 'rating', 'ratingImage', 'librarySectionID', 'Genre',
    'originallyAvailableAt', 'UltraBlurColors', 'grandparentRatingKey', 'parentRatingKey', 'Image', 'jellyfin'];
  return {
    hubIdentifier: hub.hubIdentifier, title: hub.title, type: hub.type,
    Metadata: hub.Metadata.map(m => {
      const o = {};
      for (const k of keep) if (m[k] !== undefined) o[k] = m[k];
      o.homeTech = techChips(m);
      return o;
    }),
  };
}

export function heroArtPath(item) {
  if (item.type === 'episode' || item.type === 'season') return item.grandparentArt || item.art;
  return item.art;
}

const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
function airLabel(iso) {
  const d = new Date(iso);
  if (isNaN(d)) return '';
  const days = Math.round((new Date(d.toDateString()) - new Date(new Date().toDateString())) / 86400000);
  const day = days <= 0 ? 'Today' : days === 1 ? 'Tomorrow' : WEEKDAY[d.getDay()];
  return day + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}

export function upcomingTile(u) {
  if (u && u.kind === 'movie') {
    const kindLabel = u.release_type === 'digital' ? 'Digital'
      : u.release_type === 'cinemas' ? 'Cinemas'
      : u.release_type === 'followed' ? 'Followed' : 'Release';
    return {
      ratingKey: 'up-m-' + (u.tmdb || u.title) + '-' + (u.air || ''),
      type: 'movie', title: u.title, year: u.year, thumb: u.poster || '', art: u.fanart || '',
      note: [kindLabel, airLabel(u.air)].filter(Boolean).join('  ·  '), upcoming: u,
    };
  }
  const se = 'S' + String(u.season).padStart(2, '0') + 'E' + String(u.episode).padStart(2, '0');
  return {
    ratingKey: 'up-' + (u.tvdb || u.show) + '-' + u.season + '-' + u.episode,
    type: 'show', title: u.show, year: u.year, thumb: u.poster || '', art: u.fanart || '',
    note: [se, airLabel(u.air)].filter(Boolean).join('  ·  '), upcoming: u,
  };
}

export function HomeScreen() {
  homeEnter();
  const el = h('div', isTizen ? 'screen home home-tizen' : 'screen home');
  const ambience = useAmbience();
  const hero = new HeroArt(el, { mode: 'aperture', crossfade: !isTizen });

  const info = h('div', 'slate', el);
  const heroEye = h('div', 'home-eyebrow', info);
  const heroName = h('div', 'home-name', info);
  const heroLogo = h('img', 'home-logo', heroName);
  const heroTitle = h('h1', 'home-title', heroName);
  const heroMeta = h('div', 'home-meta', info);
  const heroSummary = h('p', 'home-summary', info);
  const holdHint = h('div', 'home-hint key-hint hidden', el);

  const rowsClip = h('div', 'home-rows', el);
  // Moving the whole shelf layer can leave double images on Samsung TVs.
  const track = isTizen ? rowsClip : h('div', 'rows-track', rowsClip);
  const empty = h('div', 'home-empty', el);
  const emptyText = h('div', '', empty);
  const retryButton = h('div', 'btn focus', empty);
  retryButton.textContent = 'Retry';
  let loading = true;
  let loadError = '';
  let retryTimer = 0;
  let retryWait = 1000;
  function plexUnverified() {
    const server = session.server;
    return !isJellyfin() && session.token !== 'lan-dev' && server
      && (session.verified === false || server.verified === false);
  }
  function scheduleReload() {
    clearTimeout(retryTimer);
    retryTimer = setTimeout(() => {
      retryTimer = 0;
      if (visible) load();
    }, retryWait);
    retryWait = Math.min(retryWait * 2, 30000);
  }
  function emptyState(message, canRetry) {
    setText(emptyText, message);
    toggleClass(empty, 'hidden', !message);
    toggleClass(retryButton, 'hidden', !canRetry);
  }
  emptyState('Loading Home…');
  const picker = new Picker(el);

  let rows = [];
  let offsets = [];
  let rowIndex = 0;
  let loadedAt = 0;
  let heroTimer = 0;
  let reportedPaint = false;
  let moved = false;
  let visible = true;
  let stale = false;       // the library changed while another screen was on top
  let plexHubs = [];       // the server's hubs, before the Downloading row is added
  let dlItems = [];        // downloads in progress, as tiles
  let queueSnap = null;    // last queue, so a title leaving it can be announced
  let waitingReady = [];   // left the queue, not in the library yet
  let readyItems = [];     // library items to pin at the front of Recently Added
  const readyTold = new Set();
  let upItems = [];        // episodes and movies coming up, as tiles
  let upLoadedAt = 0;
  let upcomingGen = 0;
  let togetherItems = [];  // Watch Together sessions you're invited to, at the top
  let togetherTimer = 0;
  let togetherGen = 0;
  let serverTimer = 0;
  let serverGen = 0;
  let serverAccount = '';
  let serverKids = false;
  let syncItems = [];      // Jellyfin SyncPlay groups, same row
  let syncTimer = 0;
  let syncGen = 0;
  let discoverHubs = [];   // titles you don't have yet (watchlist-sync), at the bottom
  let discoverLoadedAt = 0;
  let discoverLoadedEpoch = -1;
  let discoverGen = 0;
  let tasteItems = [];
  let worthItems = [];
  let requestItems = [];
  let shownTasteKey = '';
  let tasteRequest = 0;
  let loadGen = 0;
  let worthSignature = '';

  const rail = Rail(el, { current: 'home', onActivate: activateRail });
  let kidsWas = kidsOn();

  function paintMeta(parts) {
    heroMeta.textContent = '';
    parts.forEach(p => {
      if (!p || !p.text) return;
      const s = h('span', p.chip ? 'chip' : p.title ? 'meta-bit meta-title' : 'meta-bit', heroMeta);
      s.textContent = p.text;
    });
  }

  function festiveEye(eye) {
    return seasonOn() && eye ? 'Merry Christmas · ' + eye : eye;
  }

  function slateMeta(item) {
    const tech = item.homeTech || techChips(item);
    const detail = Object.assign({}, item, {
      duration: undefined, contentRating: undefined,
      Rating: [], rating: undefined, audienceRating: undefined, Media: undefined,
    });
    const parts = metaParts(detail);
    if (item.duration && !(item.type === 'show' && item.childCount)) parts.push({ text: duration(item.duration) });
    if (item.contentRating) parts.push({ text: item.contentRating, chip: true });
    tech.filter(t => /4K|HDR|Dolby Vision/i.test(t)).forEach(text => parts.push({ text, chip: true }));
    parts.push({ text: ratingLabel(item) });
    return parts;
  }

  function showHero(item) {
    if (!item) return;
    const server = session.server;
    ambience.set(legacyGradients() ? item.UltraBlurColors : null);
    const row = rows[rowIndex];
    setText(heroEye, festiveEye(row && row.title));
    setText(heroTitle, item.type === 'episode' ? item.grandparentTitle || item.title : item.title);
    showLogo(heroLogo, heroTitle, item, p => server.image(p, 600, 104, { format: 'png' }));
    if (kidsOn()) {
      const parts = slateMeta({ ...item, contentRating: undefined, rating: undefined, audienceRating: undefined, Rating: [] });
      if (item.type === 'episode' && item.title) parts.unshift({ text: item.title, title: true });
      paintMeta(parts);
      setText(heroSummary, '');
    } else if (item.request) {
      paintMeta([{ text: describeRequest(item.request) }]);
      setText(heroSummary, '');
    } else if (item.download) {
      paintMeta([{ text: (item.year ? item.year + '  ·  ' : '') + downloads.describe(item.download) }]);
      setText(heroSummary, '');
    } else if (item.upcoming) {
      const u = item.upcoming;
      if (u.kind === 'movie') paintMeta([{ text: item.note + (u.year ? '  ·  ' + u.year : '') }]);
      else paintMeta([{ text: item.note + (u.title ? '  ·  ' + u.title : '') }]);
      setText(heroSummary, u.overview || '');
    } else if (item.tasteReason) {
      paintMeta([{ text: item.tasteReason }].concat(slateMeta(item)));
      setText(heroSummary, item.summary || '');
    } else {
      const parts = slateMeta(item);
      if (item.type === 'episode' && item.title) parts.unshift({ text: item.title, title: true });
      paintMeta(parts);
      setText(heroSummary, item.summary || '');
    }
  }

  function onFocusItem(item) {
    clearTimeout(heroTimer);
    if (!visible || !item) return;
    updateHint();
    const url = apertureImage(session.server, heroArtPath(item));
    const fast = isFast();
    if (isTizen && fast) {
      // Discard different art now. Load it after the new slate is shown.
      if (url !== hero.url) hero.clear();
    } else hero.set(url);
    // Skip slate text churn while a directional key is held.
    if (fast) heroTimer = setTimeout(() => onFocusItem(item), 80);
    else showHero(item);
  }

  function layoutRows() {
    offsets = [];
    let y = 0;
    rows.forEach(r => {
      offsets.push(y);
      if (!isTizen) setTransform(r.el, 'translateY(' + y + 'px)');
      y += r.height;
    });
  }

  function renderRows() {
    const clipHeight = rowsClip.clientHeight || 532;
    const last = rows.length ? rows[rows.length - 1] : null;
    const total = last ? (offsets[rows.length - 1] || 0) + last.height : 0;
    const maxOff = Math.max(0, total - clipHeight);
    const offset = Math.min(offsets[rowIndex] || 0, maxOff);
    rows.forEach((r, i) => {
      r.setActive(i === rowIndex);
      if (isTizen) {
        const top = offsets[i] - offset;
        const inView = top + r.height > 0 && top < clipHeight;
        if (inView) r.el.style.top = top + 'px';
        toggleClass(r.el, 'hidden', !inView);
      }
    });
    if (!isTizen) setTransform(track, 'translateY(' + (-offset) + 'px)');
    updateHint();
  }

  // The server's rows plus, when something is downloading, a "Downloading"
  // row right after Continue Watching.
  // and a "Coming up" row after the recently added ones.
  function composed() {
    const kids = kidsOn();
    let hubs = placeReady(plexHubs, readyItems);
    if (kids) {
      hubs = hubs.filter(hub => !acquisitionHub(hub)).map(hub => ({
        ...hub, Metadata: (hub.Metadata || []).filter(item => item && !acquisitionItem(item)),
      }));
    }
    if (togetherItems.length) {
      hubs = [{ hubIdentifier: 'flexplex.together', title: 'Watch Together', type: 'movie', size: togetherItems.length, Metadata: togetherItems }].concat(hubs);
    }
    if (syncItems.length) {
      hubs = [{ hubIdentifier: 'orama.syncplay', title: 'Watch Together', type: 'movie', size: syncItems.length, Metadata: syncItems }].concat(hubs);
    }
    const downloads = kids ? [] : dlItems.filter(item => !tracked(item.download));
    if (downloads.length) {
      const at = hubs.findIndex(hb => !/continue|ondeck/i.test(hb.hubIdentifier));
      const i = at < 0 ? hubs.length : at;
      const row = { hubIdentifier: 'flexplex.downloads', title: 'Downloading', type: 'movie', size: downloads.length, Metadata: downloads };
      hubs = hubs.slice(0, i).concat([row], hubs.slice(i));
    }
    if (!kids && requestItems.length) {
      const at = hubs.findIndex(hb => !/continue|ondeck|downloads/i.test(hb.hubIdentifier));
      const i = at < 0 ? hubs.length : at;
      const row = { hubIdentifier: 'orama.requests', title: 'Requests', type: 'movie', size: requestItems.length, Metadata: requestItems };
      hubs = hubs.slice(0, i).concat([row], hubs.slice(i));
    }
    if (!kids && upItems.length) {
      let last = -1;
      hubs.forEach((hb, i) => { if (/recentlyadded|downloads|continue|ondeck/i.test(hb.hubIdentifier)) last = i; });
      const row = { hubIdentifier: 'flexplex.upcoming', title: 'Coming up', type: 'show', size: upItems.length, Metadata: upItems };
      hubs = hubs.slice(0, last + 1).concat([row], hubs.slice(last + 1));
    }
    if (!kids && discoverHubs.length && watchlist.discoverEnabled()) hubs = hubs.concat(discoverHubs);
    if (tasteItems.length) {
      hubs = hubs.concat([{ hubIdentifier: TASTE_ROW, title: 'For you', type: 'movie', size: tasteItems.length, Metadata: tasteItems }]);
    }
    const worth = !kids && watchlist.discoverEnabled() ? worthItems.filter(item => !tracked(item)) : [];
    if (worth.length) {
      hubs = hubs.concat([{ hubIdentifier: 'orama.worth-requesting', title: 'Worth requesting', type: 'movie', size: worth.length, Metadata: worth }]);
    }
    return filterHubs(hubs);
  }

  async function loadTaste() {
    const key = activeTasteKey();
    const profile = readTaste(key);
    const request = ++tasteRequest;
    const kids = kidsOn();
    try {
      if (key !== shownTasteKey) {
        shownTasteKey = key;
        if (tasteItems.length || worthItems.length) { tasteItems = []; worthItems = []; setHubs(composed()); }
      }
      if (!profile.length) {
        worthSignature = '';
        if (tasteItems.length || worthItems.length) { tasteItems = []; worthItems = []; setHubs(composed()); }
        return;
      }
      const picks = await prepareRecommendations(null, plexHubs).picks({ waitForAI: true });
      if (request !== tasteRequest || key !== activeTasteKey() || kids !== kidsOn()) return;
      tasteItems = picks.slice(0, 12).map(({ item, reason }) => ({ ...item, tasteReason: reason }));
      setHubs(composed());
      loadWorthRequesting();
    } catch (e) {
      if (request === tasteRequest) error('for you row failed', e);
    }
  }

  async function loadWorthRequesting() {
    if (kidsOn()) return;
    const key = activeTasteKey();
    const profile = readTaste(key);
    if (!profile.length || !discoverHubs.length || !watchlist.discoverEnabled()) return;
    const signature = JSON.stringify([key, profile, watchlist.baseUrl(), discoverLoadedAt, Math.floor(Date.now() / 60000)]);
    if (signature === worthSignature) return;
    worthSignature = signature;
    try {
      const picks = await requestablePicks(discoverHubs.map(hub => ({ items: hub.Metadata })));
      if (kidsOn() || signature !== worthSignature || key !== activeTasteKey() || !readTaste(key).length) return;
      worthItems = picks.slice(0, 8).map(({ item, reason }) => ({ ...item, tasteReason: reason }));
      setHubs(composed());
    } catch (e) {
      if (signature === worthSignature) worthSignature = '';
    }
  }

  // MediaDash, for the owner: once when Home is shown, then at most every 5 minutes
  // per MediaDash origin. An unreachable dashboard is a quiet skip. The rail dot
  // uses the level stored for the origin that's current when the reply lands.
  // A poll that finishes after Home is hidden, or the profile, origin or Kids mode changed, is dropped.
  async function noteServer() {
    clearTimeout(serverTimer);
    serverTimer = 0;
    const origin = mediadash.originOf(mediadash.baseUrl());
    const started = { gen: serverGen, account: mediadash.accountKey(), kids: kidsOn(), origin };
    if (!visible) return;
    const now = () => ({
      gen: serverGen, account: mediadash.accountKey(), kids: kidsOn(),
      origin: mediadash.originOf(mediadash.baseUrl()), visible, allowed: mediadash.allowed(),
    });
    const still = () => mediadash.pollCurrent(started, now());
    try {
      const shown = await mediadash.ensureShown();
      if (!still()) return;
      if (shown && mediadash.pollDue(origin, 5 * 60 * 1000)) {
        const hit = await mediadash.homeNotice();
        if (!still()) return;
        mediadash.notePolled(origin);
        if (hit && hit.data) mediadash.acceptLevel(hit.data, started, now());
        if (hit && hit.problem) mediadash.rememberProblem(hit.problem);
      }
    } catch (e) { /* stay quiet */ }
    if (started.gen !== serverGen || !visible) return;
    rail.paintServer();
    serverTimer = setTimeout(noteServer, 5 * 60 * 1000);
  }

  // Watch Together invitations (Plex): checked now and every minute while Home is up.
  const togetherMeta = new Map();
  const togetherSeen = new Set();
  async function loadTogether() {
    clearTimeout(togetherTimer);
    togetherTimer = 0;
    if (!together.available() || session.verified === false) return;
    const gen = ++togetherGen;
    try {
      const rooms = await together.rooms();
      if (gen !== togetherGen) return;
      const acct = await together.myAccount().catch(() => null);
      if (gen !== togetherGen) return;
      const items = [];
      for (const room of rooms) {
        const rk = together.ratingKeyOf(room.sourceUri);
        if (!rk) continue;                      // on someone else's server
        let meta = togetherMeta.get(rk);
        if (!meta) {
          meta = await session.server.metadata(rk).catch(() => null);
          if (gen !== togetherGen) return;
          if (!meta) continue;
          togetherMeta.set(rk, meta);
        }
        const host = (room.users || []).find(u => u.id === room.createdBy);
        const mine = acct && room.createdBy === acct.id;
        items.push(Object.assign({}, meta, {
          ratingKey: 'together-' + room.id, together: room, togetherItem: meta,
          note: mine ? 'Your session' : 'From ' + ((host && (host.title || host.username)) || 'a friend'),
        }));
      }
      if (gen !== togetherGen) return;
      // A new invitation: say so (it's in the Watch Together row at the top).
      const fresh = items.find(i => !togetherSeen.has(i.ratingKey) && !/^Your/.test(i.note));
      items.forEach(i => togetherSeen.add(i.ratingKey));
      if (fresh && visible) notice(fresh.note.replace(/^From /, '') + ' invited you to watch ' + (fresh.together.title || fresh.title) + ' together · it\'s at the top of Home', 8000);
      const changed = items.map(i => i.ratingKey).join() !== togetherItems.map(i => i.ratingKey).join();
      togetherItems = items;
      if (changed) setHubs(composed());
    } catch (e) { /* plex.tv unreachable: try again next minute */ }
    // Hide clears the timer started at the top, so a quick trip off Home
    // used to stop the minute poll until the next full reload.
    if (gen === togetherGen && visible) togetherTimer = setTimeout(loadTogether, 60000);
  }

  // Jellyfin SyncPlay groups, same minute cadence as Plex Watch Together.
  async function loadSync() {
    clearTimeout(syncTimer);
    syncTimer = 0;
    if (!isJellyfin()) return;
    const gen = ++syncGen;
    try {
      const sync = await import('../plex/syncplay.js');
      const groups = await sync.listGroups();
      if (gen !== syncGen) return;
      const items = groups.map(sync.groupTile);
      const changed = items.map(i => i.ratingKey).join() !== syncItems.map(i => i.ratingKey).join();
      syncItems = items;
      if (changed) setHubs(composed());
    } catch (e) { /* this Jellyfin has no SyncPlay, or it is unreachable */ }
    if (gen === syncGen && visible) syncTimer = setTimeout(loadSync, 60000);
  }

  async function joinSyncGroup(group) {
    notice('Joining ' + (group.name || 'Watch together') + '…', 8000);
    try {
      const sync = await import('../plex/syncplay.js');
      const play = await sync.waitForQueue(group.groupId);
      if (!visible) return;
      if (!play || !play.itemId) { notice('That group isn\'t playing anything yet', 5000); return; }
      const meta = await session.server.metadata(play.itemId);
      if (!visible) return;
      if (playbackBlocked(meta)) {
        notice('Kids mode is on. This is above the rating.', 5000);
        sync.leaveGroup();
        return;
      }
      playItem(meta, {
        offset: play.startMs || 0,
        together: {
          syncplay: true, host: false, joined: true, groupId: group.groupId,
          itemId: play.itemId, playlistItemId: play.playlistItemId, queue: play.queue || null, startMs: play.startMs || 0,
          room: { title: group.name || 'Watch together', users: [] },
        },
      });
    } catch (e) {
      if (visible) notice('Couldn\'t join (' + e.message + ')', 6000);
    }
  }

  function dropDiscover() {
    discoverLoadedAt = 0;
    if (!discoverHubs.length && !worthItems.length) return;
    discoverHubs = [];
    worthItems = [];
    worthSignature = '';
    setHubs(composed());
  }

  // Trending and recommended titles you don't have, from Radarr/Sonarr via
  // watchlist-sync; OK opens their page with Request. Every 3 hours at most.
  async function loadDiscover() {
    if (kidsOn() || !watchlist.baseUrl() || !watchlist.discoverEnabled()) return;
    if (Date.now() - discoverLoadedAt < 3 * 3600000 && discoverLoadedEpoch === watchlist.recommendationEpoch()) {
      // Cached picks still obey a parental limit added since they were fetched.
      if (discoverHubs.length && !(await watchlist.aiAllowed())) dropDiscover();
      return;
    }
    const gen = ++discoverGen;
    const epoch = watchlist.recommendationEpoch();
    const user = session.user;
    const token = session.token;
    discoverLoadedAt = Date.now();
    discoverLoadedEpoch = epoch;
    try {
      if (!(await watchlist.aiAllowed())) {
        if (gen === discoverGen) dropDiscover();
        return;
      }
      const sections = await discoverySections();
      if (gen !== discoverGen || kidsOn() || epoch !== watchlist.recommendationEpoch() ||
          session.user !== user || session.token !== token) return;
      discoverHubs = sections.filter(s => s.items.length).map(s => ({
        hubIdentifier: 'flexplex.discover.' + s.id, title: s.title, type: 'movie', size: s.items.length,
        Metadata: s.items.map(item => Object.assign({}, item, { recommendationSource: s.id })),
      }));
      setHubs(composed());
      loadWorthRequesting();
      // These counts represent delivered tiles, not guaranteed visible cards.
      sections.filter(s => s.items.length && ['recommended', 'hidden-gems', 'trending', 'popular'].includes(s.id))
        .forEach(s => watchlist.aiEvent('served', s.id, Math.min(120, s.items.length)).catch(() => {}));
    } catch (e) {
      if (gen === discoverGen) discoverLoadedAt = 0; /* watchlist-sync not there right now */
    }
  }

  function dropUpcoming() {
    upcomingGen++;
    upLoadedAt = 0;
    if (!upItems.length) return;
    upItems = [];
    setHubs(composed());
  }

  // Once at start and every 30 minutes; quietly nothing without watchlist-sync.
  async function loadUpcoming() {
    if (!watchlist.baseUrl()) return;
    if (kidsOn() || !(await watchlist.aiAllowed())) {
      dropUpcoming();
      return;
    }
    if (Date.now() - upLoadedAt < 30 * 60000) return;
    const gen = ++upcomingGen;
    upLoadedAt = Date.now();
    try {
      const r = await watchlist.upcoming(14, { includeAll: true });
      if (gen !== upcomingGen) return;
      upItems = r && r.items ? r.items.map(upcomingTile) : [];
      setHubs(composed());
    } catch (e) {
      // The stamp was taken before the request. Leaving it set hides the row
      // for half an hour after a blip, including the next time Home is shown.
      if (gen === upcomingGen) upLoadedAt = 0;
    }
  }

  function quickPlay(item) {
    return cwOpens() === 'play' && isContinueRow(rows[rowIndex]) && (item.type === 'episode' || item.type === 'movie');
  }

  function selectItem(item) {
    if (item.request) {
      if (item.request.state.playable) openItem(item.request.state.playable);
      else openCatalog(item.request.item);
      return;
    }
    if (item.upcoming) {
      const u = item.upcoming;
      if (u.kind === 'movie') {
        openCatalogLookup({ title: u.title, year: u.year, kind: 'movie', id: u.tmdb });
        return;
      }
      openCatalogLookup({ title: item.title, year: item.year, kind: 'show', id: u.tvdb });
      return;
    }
    if (item.arr) { openCatalog(item); return; }
    if (item.syncplay) { joinSyncGroup(item.syncplay); return; }
    if (item.together) {
      const room = item.together;
      playItem(item.togetherItem, { offset: 0, together: { room, uri: room.sourceUri, host: false } });
      return;
    }
    if (item.download) openDownload(item.download);
    // Settings › OK on Continue Watching: resume straight away.
    else if (quickPlay(item)) playItem(item);
    else openItem(item);
  }

  // A download's catalog page (details, Watchlist), found by title and year.
  function openDownload(d) {
    openCatalogLookup({ title: d.title, year: d.year, kind: d.kind, id: d.kind === 'show' ? d.tvdb : d.tmdb });
  }

  function setHubs(hubs, fromCache) {
    hubs = hubs.filter(hb => hb.Metadata && hb.Metadata.length);
    const previous = new Map(rows.map(row => [row.hubId, row]));
    const focused = rows[rowIndex];
    const first = !focused;
    rows = hubs.map(hb => {
      const kind = /continue|ondeck/i.test(hb.hubIdentifier) && !/^next up$/i.test(hb.title) ? 'wide'
        : hb.type === 'episode' || hb.Metadata.some(item => item.art || item.grandparentArt) ? 'land' : 'poster';
      const old = previous.get(hb.hubIdentifier);
      previous.delete(hb.hubIdentifier);
      if (old && old.kind === kind) {
        old.setTitle(hb.title);
        const item = old.current();
        old.setItems(hb.Metadata, item && item.ratingKey);
        return old;
      }
      if (old) old.el.remove();
      const row = new Row({ title: hb.title, kind, caption: true, items: hb.Metadata, onFocus: onFocusItem, onSelect: selectItem });
      row.hubId = hb.hubIdentifier;
      track.appendChild(row.el);
      if (old) {
        const item = old.current();
        row.index = old.index;
        row.setItems(hb.Metadata, item && item.ratingKey);
      }
      return row;
    });
    previous.forEach(row => row.el.remove());
    const cw = !moved ? rows.findIndex(isContinueRow) : -1;
    const kept = cw >= 0 || first ? cw : rows.findIndex(row => row.hubId === focused.hubId);
    rowIndex = kept >= 0 ? kept : Math.min(rowIndex, Math.max(0, rows.length - 1));
    layoutRows();
    renderRows();
    if (rows.length) emptyState('');
    else if (loading) emptyState('Loading Home…');
    else emptyState(loadError || 'Nothing here yet. Add some media to your server.', true);
    toggleClass(info, 'hidden', !rows.length);
    toggleClass(holdHint, 'hidden', !rows.length);
    const cur = rows[rowIndex] && rows[rowIndex].current();
    if (cur) onFocusItem(cur);
    else { clearTimeout(heroTimer); hero.clear(); }
    if (!reportedPaint && rows.length) {
      reportedPaint = true;
      log('home rows ready at ' + Math.round(performance.now()) + 'ms after page start');
      homeReady(fromCache);
    }
  }

  async function load() {
    const server = session.server;
    const user = session.user;
    const gen = ++loadGen;
    loadedAt = Date.now();
    loading = true;
    loadError = '';
    if (!rows.length) emptyState('Loading Home…');
    if (!server) {
      loading = false;
      loadError = 'Couldn\'t load your library. Press OK to retry.';
      if (!rows.length) emptyState(loadError, true);
      return;
    }
    if (plexUnverified()) {
      try {
        await confirmSavedServer(server);
        if (gen !== loadGen || session.server !== server || session.user !== user) return;
        session.verified = true;
        server.verified = true;
        retryWait = 1000;
        notifications.refresh();
      } catch (e) {
        if (gen !== loadGen) return;
        loading = false;
        loadError = 'Couldn\'t load from ' + (server.name || 'the server') + '. Press OK to retry.';
        if (!rows.length) emptyState(loadError, true);
        scheduleReload();
        return;
      }
    }
    try {
      const [sections, hubs] = await Promise.all([server.sections(), server.hubs()]);
      if (gen !== loadGen || session.server !== server || session.user !== user) return;
      loading = false;
      rail.setSections(sections);
      plexHubs = hubs;
      if (!kidsOn()) absorbReady();
      setHubs(composed());
      const cacheHubs = hubs.filter(hub => !acquisitionHub(hub)).map(hub => slimHub({
        ...hub, Metadata: (hub.Metadata || []).filter(item => item && !acquisitionItem(item)),
      }));
      store.set('homeCache', { server: server.id, sections, hubs: cacheHubs });
      retryWait = 1000;
      loadTaste();
      loadUpcoming();
      loadDiscover();
      loadTogether();
      loadSync();
    } catch (e) {
      error('home load failed', e);
      if (gen !== loadGen) return;
      loading = false;
      loadError = 'Couldn\'t load from ' + (server.name || 'the server') + '. Press OK to retry.';
      if (!rows.length) emptyState(loadError, true);
      scheduleReload();
    }
  }

  function showStatus() {
    const list = notifications.current();
    const a = list[0];
    let text = a ? a.title || 'Updating library' : '';
    if (a && a.progress >= 0) text += ' · ' + Math.round(a.progress) + '%';
    if (list.length > 1) text += ' · +' + (list.length - 1);
    // A scan takes priority. Resume showing downloads as soon as it ends.
    if (!text && !kidsOn()) {
      const active = downloads.current().filter(d => d.status === 'downloading' || d.status === 'importing');
      if (active.length > 1) text = active.length + ' active downloads';
      else if (active.length) text = active[0].status === 'importing'
        ? 'Importing' : 'Downloading · ' + Math.floor(active[0].progress || 0) + '%';
    }
    rail.setStatus(text);
  }

  // New or removed media shows up by itself: reload the rows (keeping focus)
  // when the server says the library changed.
  const unsubscribe = notifications.subscribe(ev => {
    if (ev.activities) showStatus();
    if (ev.changed) {
      session.server.invalidate();
      if (visible) load();
      else stale = true;
    }
  });

  // The queue poll already running for the Downloading row. A title that
  // leaves it is remembered until a library refresh shows it in Recently Added.
  function noteQueue(list) {
    if (queueSnap) {
      leftQueue(queueSnap, list).forEach(d => {
        const id = queueId(d);
        if (id && !waitingReady.some(w => queueId(w) === id)) waitingReady.push(d);
      });
    }
    queueSnap = list.slice();
  }

  function absorbReady() {
    if (waitingReady.length) {
      const done = new Set();
      findReady(waitingReady, plexHubs).forEach(hit => {
        const id = queueId(hit.download);
        done.add(id);
        if (!readyTold.has(id)) {
          readyTold.add(id);
          if (visible) notice((hit.download.title || hit.item.title) + ' is ready to watch');
        }
        readyItems = [hit.item].concat(readyItems.filter(it => it.ratingKey !== hit.item.ratingKey));
      });
      if (done.size) waitingReady = waitingReady.filter(d => !done.has(queueId(d)));
    }
    // Drop a pin once that title is no longer in Recently Added.
    const still = new Set();
    plexHubs.forEach(h => {
      if (!/recentlyadded/i.test(h.hubIdentifier || '')) return;
      (h.Metadata || []).forEach(it => { if (it && it.ratingKey) still.add(it.ratingKey); });
    });
    readyItems = readyItems.filter(it => still.has(it.ratingKey)).slice(0, 12);
  }

  function onDownloads(list) {
    showStatus();
    if (kidsOn()) return;
    noteQueue(list);
    absorbReady();
    dlItems = list.map(d => Object.assign(downloads.asItem(d), { note: downloads.describe(d) }));
    setHubs(composed());
  }
  let unsubDownloads = kidsWas ? null : downloads.subscribe(onDownloads);
  function onRequests() {
    if (kidsOn()) return;
    requestItems = currentRequests().map(row => ({ ...row.item, ratingKey: 'request-' + row.key, request: row, note: describeRequest(row) }));
    setHubs(composed());
  }
  let unsubRequests = kidsWas ? null : subscribeRequests(onRequests);

  const cached = store.get('homeCache');
  if (cached && session.server && cached.server === session.server.id) {
    rail.setSections(cached.sections || []);
    plexHubs = cached.hubs || [];
    setHubs(composed(), true);
  }
  load();

  // --- Hold OK on a tile: remove from Continue Watching, watched / unwatched ---
  function isContinueRow(row) {
    return !!row && /continue|ondeck/i.test(row.hubId || '');
  }

  function updateHint() {
    const row = rows[rowIndex];
    const item = row && row.current();
    if (!item) { setText(holdHint, ''); return; }
    const label = item.together || item.syncplay ? 'Join'
      : item.upcoming ? (item.upcoming.kind === 'movie' ? 'Open movie' : 'Open show')
      : item.download ? 'Open download'
      : item.request && !item.request.state.playable ? 'Open request'
      : quickPlay(item) ? (item.viewOffset ? 'Resume' : 'Play') : 'Open page';
    setText(holdHint, holdHintText(item, label));
  }

  function openTileMenu() {
    const row = rows[rowIndex];
    const it = row && row.current();
    if (!libraryItem(it)) return;
    const tasteKey = row.hubId === TASTE_ROW ? activeTasteKey() : '';
    const extra = tasteKey ? [{ label: 'More like this', value: 'more' }, { label: 'Not for me', value: 'less' }] : [];
    openTitleMenu(picker, it, { playback: true, continueRow: isContinueRow(row), kids: kidsOn(), extra }, {
      select: selectItem,
      open: openItem,
      play: playItem,
      server: session.server,
      notice,
      refresh: () => load(),
      onError: e => error('tile action failed', e),
      onExtra: v => {
        if (v !== 'more' && v !== 'less') return false;
        setFeedback(tasteKey, it, v);
        if (v === 'less') {
          tasteItems = tasteItems.filter(item => item.ratingKey !== it.ratingKey);
          setHubs(composed());
        }
        loadTaste();
        updateHint();
        return true;
      },
    });
  }

  function openRail() {
    rail.openRail();
    toggleClass(el, 'rail-open', true);
    updateHint();
  }

  return {
    el,
    name: 'home',
    crumb: 'Home',
    onShow() {
      arm();
      const returning = !visible;
      visible = true;
      const account = mediadash.accountKey();
      const kids = kidsOn();
      if (account !== serverAccount || kids !== serverKids) {
        serverGen++;
        serverAccount = account;
        serverKids = kids;
      }
      if (kids !== kidsWas) {
        kidsWas = kids;
        stale = true;
        tasteItems = [];
        queueSnap = null;
        setHubs(composed());
      }
      if (!kids) {
        if (!unsubDownloads) unsubDownloads = downloads.subscribe(onDownloads);
        if (!unsubRequests) unsubRequests = subscribeRequests(onRequests);
      }
      ambience.restore();
      checkForUpdate();
      noteServer();
      rail.syncServer();
      rail.paintWho();
      showStatus();
      dress(el);
      // Cached hubs can be laid out before Home is mounted or while hidden.
      if (isTizen) renderRows();
      if (rows[rowIndex]) onFocusItem(rows[rowIndex].current());
      const profile = readTaste(activeTasteKey());
      if (!profile.length && (tasteItems.length || worthItems.length)) loadTaste();
      // Coming back from playback: progress and Continue Watching changed.
      if (stale || Date.now() - loadedAt > 5000 || (returning && profile.length)) { stale = false; load(); }
      else if (returning) { loadTogether(); loadSync(); }
      // Cached Coming up still obeys a parental limit added since it was fetched.
      loadUpcoming();
      // A feedback action or exploration change invalidates Discover immediately.
      loadDiscover();
    },
    onHide() {
      visible = false;
      clearTimeout(heroTimer);
      hero.clear();
      serverGen++;
      if (unsubDownloads) { unsubDownloads(); unsubDownloads = null; } // no polling behind other screens
      if (unsubRequests) { unsubRequests(); unsubRequests = null; }
      clearTimeout(togetherTimer);
      togetherTimer = 0;
      clearTimeout(syncTimer);
      syncTimer = 0;
      clearTimeout(serverTimer);
      serverTimer = 0;
      clearTimeout(retryTimer);
      retryTimer = 0;
    },
    destroy() {
      tasteRequest++;
      loadGen++;
      discoverGen++;
      upcomingGen++;
      togetherGen++;
      syncGen++;
      worthSignature = '';
      hero.clear();
      clearTimeout(heroTimer);
      clearTimeout(togetherTimer);
      clearTimeout(syncTimer);
      clearTimeout(serverTimer);
      clearTimeout(retryTimer);
      retryTimer = 0;
      serverGen++;
      rail.destroy();
      unsubscribe();
      if (unsubDownloads) unsubDownloads();
      if (unsubRequests) unsubRequests();
    },
    wantsHold() {
      return !picker.isOpen && !rail.isOpen() && libraryItem(rows[rowIndex] && rows[rowIndex].current());
    },
    onKey(action) {
      if (picker.isOpen) {
        const handled = picker.onKey(action);
        if (!picker.isOpen) updateHint();
        return handled;
      }
      // The rail first: a held OK there must not open the hidden tile's menu.
      if (rail.isOpen()) {
        const handled = rail.onKey(action);
        toggleClass(el, 'rail-open', rail.isOpen());
        updateHint();
        return handled !== false;
      }
      if (action === 'hold') { openTileMenu(); return true; }
      const row = rows[rowIndex];
      // Cached rows stay on screen while the saved address is unverified.
      // OK retries the tokenless check even then, and never opens a title yet.
      if (action === 'enter' && (plexUnverified() || loadError)) {
        if (!loading) load();
        return true;
      }
      if (!row) {
        if (action === 'up') { openRail(); return true; }
        if (action === 'enter') { if (!loading) load(); return true; }
        return false;
      }
      if (['left', 'right', 'up', 'down', 'enter'].includes(action)) moved = true;
      switch (action) {
        case 'left':
          row.move(-1);
          return true;
        case 'right': row.move(1); return true;
        case 'up':
          if (rowIndex === 0) {
            openRail();
            return true;
          }
          rowIndex--; renderRows(); onFocusItem(rows[rowIndex].current()); return true;
        case 'down':
          if (rowIndex < rows.length - 1) { rowIndex++; renderRows(); onFocusItem(rows[rowIndex].current()); }
          return true;
        case 'enter': row.select(); return true;
        case 'play': case 'playpause': if (row.current()) playItem(row.current()); return true;

      }
      return false;
    },
  };
}
