// Detail page for a movie, show, season (opens its show) or episode.
import { h, setText, setTransform, toggleClass, show } from '../util/dom.js';
import { TitleArt } from '../ui/title-art.js';
import { Row } from '../ui/row.js';
import * as images from '../ui/images.js';
import { Picker } from '../ui/picker.js';
import { mountClock, mountCrumb } from '../ui/rail.js';
import { Episodes, seasonName } from '../ui/episodes.js';
import { session } from '../session.js';
import { metaParts, episodeLabel, detailEyebrow, playLabel, leftLine } from '../util/format.js';
import { byRating } from '../util/rated.js';
import { scores, scoresText } from '../util/ratings.js';

import { showLogo } from '../ui/logo.js';
import * as icons from '../ui/icons.js';
import * as router from '../router.js';
import { playItem, openPerson, openItem, openCatalogLookup } from '../nav.js';
import * as watchlist from '../plex/watchlist.js';
import * as together from '../plex/together.js';
import * as downloads from '../plex/downloads.js';
import * as themeMusic from '../ui/theme-music.js';
import { error } from '../util/log.js';
import {
  streamsOf, audioLabel, subtitleLabel, qualitiesFor, effectiveQuality, defaultQuality,
  versionTitle, versionRows, rememberedVersion, rememberVersion, forceDirect, directRefused,
} from '../player/options.js';
import { subtitleForcesConversion, remapStream, expectedPlaybackMode, conversionReason } from '../player/decide.js';
import { ConfirmScreen } from './confirm.js';
import { pickTracks, rememberShowTracks, showKeyOf, langsOf, rememberShowGenres, learnShowGenres, SUBTITLE_OFF, plexSubtitleId } from '../player/tracks.js';
import { ownsServer } from '../session.js';
import { removeFromWatchlist } from '../plex/discover.js';
import { notice, hideNotice } from '../ui/notice.js';
import { enabled as kidsOn, allows as ratingAllows, read as kidsState, filterItems } from '../util/kids.js';
import { pickRandom, shufflePool } from '../util/pick.js';
import { subLang } from '../player/subprefs.js';
import { openSubtitleSearch, cancelSubtitleSearch } from '../ui/subsearch.js';
import { newSubtitleStream, externalSubtitleKeys, subtitleDownloadUnconfirmed } from '../plex/subtitles.js';
import { libraryItem, openTitleMenu, holdHint } from '../ui/tilemenu.js';
import * as lang from '../util/lang.js';
import * as greek from '../plex/greek.js';

export function collectionTitle(c) {
  const title = (c && c.title) || 'Collection';
  const movies = (c && c.movies) || [];
  const total = c && c.total_count != null ? Number(c.total_count) : movies.length;
  const owned = c && c.owned_count != null ? Number(c.owned_count)
    : movies.filter(p => p && p.hasFile).length;
  const complete = (c && c.complete === true) || (total > 0 && owned >= total);
  if (complete) return title + ' · Complete';
  if (total) return title + ' · ' + owned + ' of ' + total + ' on your server';
  return title;
}

const PAGE_X = 80;       // --safe-x: the header column and every body row start here
const BODY_TOP = 820;    // body zones start here (the episodes section peeks)
const ZONE_TOP = 120;    // a focused body zone scrolls up to here
const HEADER_ACTIONS = 4;
const SEASON_REST = 200; // the episode list follows the season focus after this rest
const BODY_ZONES = ['episodes', 'collection', 'cast', 'extras'];

export function DetailScreen(initial, { autoplay = false } = {}) {
  const el = h('div', 'screen detail');
  const art = new TitleArt(el);
  const crumb = mountCrumb(el);
  const stopClock = mountClock(el);
  // Header, card and body zones scroll together; nothing else moves.
  const viewport = h('div', 'detail-viewport', el);
  const scroller = h('div', 'detail-scroll', viewport);
  const body = h('div', 'detail-body title-head', scroller);
  const eyebrow = h('div', 'detail-eyebrow', body);
  const titleBox = h('div', 'detail-titlebox', body);
  const logo = h('img', 'detail-logo', titleBox);
  logo.alt = '';
  const title = h('h1', 'detail-title', titleBox);
  const meta = h('div', 'detail-meta', body);
  const credits = h('div', 'detail-credits', body);
  const summary = h('p', 'detail-summary', body);
  const progWrap = h('div', 'detail-progress', body);
  const progFill = h('i', '', h('div', 'bar detail-progress-bar', progWrap));
  const progText = h('span', 'detail-progress-text', progWrap);
  const buttonsEl = h('div', 'detail-buttons', body);
  // How it plays on this TV: version, quality, audio, subtitles, and the verdict.
  const card = h('div', 'play-card', scroller);
  h('div', 'play-card-title', card).textContent = 'How it plays on this TV';
  const cardRowsEl = h('div', 'play-card-rows', card);
  const cardFoot = h('div', 'play-card-foot', card);
  const cardState = h('div', 'play-card-state', cardFoot);
  const cardReason = h('div', 'play-card-reason', cardFoot);
  const zonesEl = h('div', 'detail-zones', scroller);
  zonesEl.style.top = BODY_TOP + 'px';
  // A show's seasons and episodes: the first body zone.
  const epWrap = h('div', 'detail-episodes');
  let episodes = null;      // Episodes (ui/episodes.js), shows only
  // Cast with photos, under the collection (movies) or the episodes (shows).
  const castWrap = h('div', 'detail-cast');
  let cast = null;          // { row, items }
  // The rest of a movie's collection (e.g. the trilogy), owned or not, from
  // Radarr via watchlist-sync. Sits between the play options and the cast.
  const collWrap = h('div', 'detail-cast detail-collection');
  let coll = null;          // { row, items }
  let collFor = '';
  // Bonus material from the files: behind the scenes, deleted scenes,
  // featurettes, interviews, trailers. At the bottom of the page.
  const extrasWrap = h('div', 'detail-cast detail-extras');
  let extrasRow = null;     // { row, items }
  const picker = new Picker(el);

  let item = initial;
  let autoStart = autoplay ? 'pending' : '';
  let buttons = [];
  let buttonIndex = 0;
  let moreRows = [];        // header actions that didn't fit, offered first in ⋯
  let cardRows = [];        // { el, name, open } for every row; open only when actionable
  let cardIndex = 0;
  let cardOpen = false;
  const holdHintEl = h('div', 'detail-hold key-hint hidden', el);
  let seasons = [];
  let seasonIndex = 0;
  let seasonTimer = 0;      // the season focus rests before its episodes load
  let enterEpisodes = false; // Right on a season whose episodes are still loading
  const seasonEpisode = new Map();   // season key -> the episode last focused there
  let resolvingFirstEpisode = initial.type === 'show' || initial.type === 'season';
  let loadedOnce = false;   // load() ran before: a reload keeps your place
  let epItems = [];         // the selected season's episodes
  let zone = 'buttons';
  let opener = 'buttons';   // the header zone the body was entered from
  let alive = true;
  let viewGen = 0;   // reloads; a late reply must not paint the old page
  let greekGen = 0;
  let greekText = '';
  let greekWatch = null;
  let greekSubject = null;
  let epDone = 0;    // the epGen whose list is showing
  let epGen = 0;     // season changes; a late episode list must not replace the current season
  let shown = false;
  let shownNow = false;   // on top (not behind the player or another page)

  // Pre-play choices. Quality applies to anything played from this screen;
  // version and tracks belong to one title (`choice.key`), the Play target.
  let quality = defaultQuality();
  let choice = null; // { key, full, mediaIndex, audioId, subId }
  let choiceWant = null;     // the title whose options are loading
  let trackPickerOpts = null; // the options of the last Version/Audio/Subtitles picker
  let choiceReq = 0;          // the latest options request: only it may publish
  // Is the open picker one that edits the current choice's tracks?
  function trackPickerOpen() { return picker.isOpen && !!trackPickerOpts && picker.options === trackPickerOpts; }
  const fullCache = new Map();

  const isShowLike = () => item.type === 'show';

  // "Movie · Northlight Collection", "Harbor Lights · S1 · E3", "Series · 2 seasons".
  function eyebrowText() {
    if (item.type === 'episode') return [item.grandparentTitle, episodeLabel(item)].filter(Boolean).join(' · ');
    if (item.type === 'movie') {
      const coll = (item.Collection || []).map(c => c && c.tag).filter(Boolean)[0];
      return coll ? 'Movie · ' + coll : detailEyebrow(item).replace(/^Film\b/, 'Movie');
    }
    return detailEyebrow(item);
  }

  function renderHeader() {
    const server = session.server;
    toggleClass(el, 'show-like', isShowLike());
    setText(eyebrow, eyebrowText());
    // An episode page is titled by the episode; a movie or show may use its logo.
    if (item.type === 'episode') {
      setText(title, item.title || item.grandparentTitle);
      logo.style.display = 'none';
      title.style.display = '';
    } else {
      setText(title, item.title);
      showLogo(logo, title, item, p => server.image(p, 640, 140, { format: 'png' }));
      logo.onload = () => layoutTitle();
    }
    api.crumb = item.title || item.name || initial.title;
    layoutTitle();
    paintMeta();
    const people = (item.Director || []).slice(0, 1).map(d => 'Directed by ' + d.tag)
      .concat((item.Role || []).length ? ['Starring ' + item.Role.slice(0, 3).map(r => r.tag).join(', ')] : []);
    setText(credits, people.join(' · '));
    setText(summary, item.summary || '');
    if (shownNow) art.set(server, item);
  }

  function layoutTitle() {
    const tall = (title.offsetHeight || 80) > 88 || (logo.style.display !== 'none' && (logo.offsetHeight || 0) > 88);
    const shift = tall ? 0 : -80;
    titleBox.style.height = tall ? '160px' : '80px';
    meta.style.top = (220 + shift) + 'px';
    credits.style.top = (268 + shift) + 'px';
    summary.style.top = (316 + shift) + 'px';
    progWrap.style.top = (446 + shift) + 'px';
    buttonsEl.style.top = (506 + shift) + 'px';
  }

  function paintMeta() {
    meta.innerHTML = '';
    const parts = metaParts(item).filter(p => !(item.type === 'show' && / seasons?$/.test(p.text)));
    if (item.type === 'show' && item.leafCount) {
      const at = parts.findIndex(p => p.chip);
      const bit = { text: item.leafCount + (item.leafCount === 1 ? ' episode' : ' episodes'), chip: false };
      parts.splice(at < 0 ? parts.length : at, 0, bit);
    }
    const ratings = scores(item);
    const plainRating = ratings.length ? scoresText(item) : '';
    parts.filter(p => p.text !== plainRating).concat(ratings.map(r => ({
      text: r.label.replace('Rotten Tomatoes ', 'RT '), chip: false, score: true,
    }))).forEach(p => {
      const cert = !!(p.chip && item.contentRating && p.text === item.contentRating);
      const s = h('span', cert ? 'cert' : p.score ? 'meta-bit score' : 'meta-bit', meta);
      s.textContent = p.text;
    });
    if (greekText) {
      const s = h('span', 'meta-bit', meta);
      s.textContent = greekText;
    }
  }

  function greekStillCurrent(gen, who) {
    return alive && gen === greekGen && who === session.server && !kidsOn();
  }

  function selectedGreekIndex(subject) {
    if (!choice || !subject || String(choice.key) !== String(subject.ratingKey)) return null;
    const medias = (choice.full && choice.full.Media) || subject.Media || [];
    if (medias.length <= 1) return null;
    return choice.mediaIndex;
  }

  function sameGreekSubject(a, b) {
    if (!a || !b) return false;
    if (a.ratingKey != null && b.ratingKey != null) return String(a.ratingKey) === String(b.ratingKey);
    return a === b;
  }

  function paintGreek(versions, subject, watch) {
    if (!versions || !versions.length) {
      greekWatch = null;
      greekSubject = null;
    } else if (arguments.length > 2) {
      greekWatch = watch || null;
      greekSubject = subject || null;
    } else if (!sameGreekSubject(subject, greekSubject)) {
      greekWatch = null;
      greekSubject = subject || null;
    } else {
      greekSubject = subject || greekSubject;
    }
    const selected = selectedGreekIndex(subject);
    if (versions && versions.length && selected != null && versions[selected]) {
      greekText = greek.summary([versions[selected]], greekWatch);
    } else {
      greekText = versions && versions.length ? greek.summary(versions, greekWatch) : '';
    }
    paintMeta();
  }

  async function episodeShowLookup(subject, gen, who) {
    // Only a show page's `item` carries the series TVDB/Guid. A standalone
    // episode has its own episode tvdb:// in Guid, so skip those and fall
    // through to grandparentTvdb or the parent series metadata.
    let showTvdb = (item.type === 'show' ? (guidOf(item, 'tvdb') || item.tvdb) : 0) || subject.grandparentTvdb;
    let showGuid = item.type === 'show' ? item.Guid : undefined;
    if (subject.type === 'episode' && !showTvdb && subject.grandparentRatingKey && session.server.metadata) {
      const parent = await session.server.metadata(subject.grandparentRatingKey);
      if (!greekStillCurrent(gen, who)) return null;
      if (parent) {
        showTvdb = guidOf(parent, 'tvdb') || parent.tvdb;
        showGuid = parent.Guid;
      }
    }
    return { showTvdb: showTvdb, showGuid: showGuid };
  }

  function refreshGreekForChoice() {
    if (choice && choice.full) loadGreek(choice.full);
  }

  async function nativeGreekPayload(subject, gen, who) {
    let showTvdb = 0;
    let showGuid;
    if (subject.type === 'episode') {
      const lookup = await episodeShowLookup(subject, gen, who);
      if (!lookup) return null;
      showTvdb = lookup.showTvdb;
      showGuid = lookup.showGuid;
    }
    return watchlist.nativeSubtitles(
      subject.type === 'episode' ? { type: 'show', tvdb: showTvdb, title: subject.grandparentTitle, Guid: showGuid } : subject,
      subject.type === 'episode' ? subject : null,
    );
  }

  async function loadGreek(targetItem) {
    if (!session.server || session.server.kind !== 'jellyfin' || kidsOn()) {
      paintGreek([]);
      return;
    }
    const gen = ++greekGen;
    const who = session.server;
    const subject = targetItem || item;
    try {
      let full = subject;
      if (subject && (subject.type === 'movie' || subject.type === 'episode') && session.server.mediaDetails) {
        if (!subject.Media || !subject.Media.length) {
          const detailed = await session.server.mediaDetails(subject.ratingKey);
          if (!greekStillCurrent(gen, who)) return;
          if (detailed) full = detailed;
        }
      }
      if (full && (full.type === 'movie' || full.type === 'episode') && full.Media && full.Media.length) {
        if (!greekStillCurrent(gen, who)) return;
        const versions = greek.versionsFromItem(full);
        paintGreek(versions, full);
        if (!versions.some(v => v.greek === 'full') && watchlist.jellyfinTrusted()) {
          try {
            const payload = await nativeGreekPayload(full, gen, who);
            if (!payload || !greekStillCurrent(gen, who)) return;
            paintGreek(versions, full, payload.watch);
          } catch (e) { /* Jellyfin status is already painted */ }
        }
        return;
      }
      if (watchlist.jellyfinTrusted() && subject) {
        const payload = await nativeGreekPayload(subject, gen, who);
        if (!payload) return;
        if (!greekStillCurrent(gen, who)) return;
        paintGreek(greek.versionsFromPayload(payload), full || subject, payload.watch);
        return;
      }
      if (!greekStillCurrent(gen, who)) return;
      paintGreek(greek.versionsFromItem(full || subject), full || subject);
    } catch (e) {
      if (!greekStillCurrent(gen, who)) return;
      paintGreek([{ index: 1, label: 'Version 1', greek: 'unknown' }], subject);
    }
  }

  function target() {
    // What Play acts on: the item itself, or for a show the next episode.
    // Top rated is sorted for browsing. Play still follows season and episode order.
    if (item.type === 'season') return null;
    if (!isShowLike()) return item;
    if (item.onDeck && (initial.type !== 'season' || String(item.onDeck.parentRatingKey) === String(initial.ratingKey))) return item.onDeck;
    if (!episodes || epDone !== epGen) return null;
    let eps = epItems;
    if (seasons[seasonIndex] && seasons[seasonIndex].topRated) {
      eps = eps.slice().sort((a, b) =>
        (Number(a.parentIndex) || 0) - (Number(b.parentIndex) || 0) ||
        (Number(a.index) || 0) - (Number(b.index) || 0));
    }
    return eps.find(e => e.viewOffset) || eps.find(e => !e.viewCount) || eps[0] || null;
  }

  // Player options for `t`: the picked quality always, the picked version and
  // tracks only when `t` is the title they were picked for.
  function playOpts(t, offset) {
    const opts = { offset, quality };
    if (choice && t && t.ratingKey === choice.key) {
      opts.mediaIndex = choice.mediaIndex;
      opts.audioStreamID = choice.audioId;
      opts.subtitleStreamID = choice.subId;
      opts.full = choice.full;   // already loaded: the player needn't ask again
    }
    return opts;
  }

  function play(t, offset) {
    if (t) return playItem(t, playOpts(t, offset));
  }

  async function shuffleShow() {
    const key = item.ratingKey;
    if (!key || !session.server) return;
    notice('Shuffling…', 1500);
    try {
      const eps = await session.server.episodes(key);
      if (!alive) return;
      const all = filterItems(eps, item.librarySectionID).filter(e => e && e.type === 'episode' && e.ratingKey);
      const rewatch = all.every(e => e.viewCount);
      const pick = pickRandom(shufflePool(all, [], rewatch));
      if (!pick) { notice('No episodes to shuffle'); return; }
      playItem(pick, Object.assign(playOpts(pick, 0), {
        shuffle: { showKey: String(key), played: [String(pick.ratingKey)], rewatch },
      }));
    } catch (e) {
      if (alive) notice('Couldn\'t shuffle (' + (e.message || e) + ')');
    }
  }

  function syncOpts(groupId, extra) {
    return {
      syncplay: true, joined: true, groupId,
      room: { title: (extra && extra.title) || 'Watch together', users: [] },
      host: !!(extra && extra.host),
      itemId: extra && extra.itemId,
      playlistItemId: extra && extra.playlistItemId,
      queue: (extra && extra.queue) || null,
      startMs: extra && extra.startMs || 0,
    };
  }

  // Jellyfin SyncPlay: a new group plays this title, or join one already playing.
  async function watchSync(t) {
    let sync;
    let groups = [];
    try {
      notice('Looking up Watch Together…', 3000);
      sync = await import('../plex/syncplay.js');
      groups = await sync.listGroups();
    } catch (e) {
      notice('Couldn\'t reach SyncPlay (' + e.message + ')', 5000);
      return;
    }
    hideNotice();
    if (!alive) return;
    const opts = [{ label: 'Start a new group', value: 'new' }].concat(groups.map(g => ({
      label: 'Join ' + (g.GroupName || 'group'), value: g.GroupId,
    })));
    picker.open('Watch together', opts, async id => {
      const title = t.type === 'episode'
        ? (t.grandparentTitle || '') + ' – S' + (t.parentIndex || 0) + ' • E' + (t.index || 0) + ' – ' + t.title : t.title;
      try {
        if (id === 'new') {
          notice('Starting Watch Together…', 4000);
          const group = await sync.createGroup(title);
          hideNotice();
          if (!alive) return;
          playItem(t, Object.assign(playOpts(t, t.viewOffset || 0), {
            together: syncOpts(group.GroupId, { host: true, title, itemId: t.ratingKey, startMs: t.viewOffset || 0 }),
          }));
          return;
        }
        notice('Joining…', 4000);
        const play = await sync.waitForQueue(id);
        hideNotice();
        if (!alive) return;
        if (play && play.itemId) {
          const meta = play.itemId === t.ratingKey ? t : await session.server.metadata(play.itemId);
          if (!alive) return;
          playItem(meta, {
            offset: play.startMs || 0,
            together: syncOpts(id, { title, itemId: play.itemId, playlistItemId: play.playlistItemId, queue: play.queue, startMs: play.startMs || 0 }),
          });
          return;
        }
        // Nobody is playing yet: this title becomes the group's queue.
        playItem(t, Object.assign(playOpts(t, t.viewOffset || 0), {
          together: syncOpts(id, { host: true, title, itemId: t.ratingKey, startMs: t.viewOffset || 0 }),
        }));
      } catch (e) {
        notice('Couldn\'t start Watch Together (' + e.message + ')', 6000);
      }
    });
  }

  // Plex Watch Together: pick a friend, start a session, and play paused until
  // they join (they get an invite in Plex, e.g. Plex Web on a PC).
  async function watchTogether(t) {
    if (session.server && session.server.kind === 'jellyfin') { watchSync(t); return; }
    let people;
    try {
      notice('Looking up your Plex friends…', 3000);
      people = await together.friends();
    } catch (e) {
      notice('Couldn\'t reach plex.tv (' + e.message + ')', 5000);
      return;
    }
    hideNotice();
    if (!alive) return;
    if (!people.length) { notice('Add them as a friend on Plex first (plex.tv › Friends)', 6000); return; }
    picker.open('Watch together with', people.map(p => ({ label: p.title, value: p.id })), async id => {
      notice('Starting Watch Together…', 4000);
      try {
        const title = t.type === 'episode'
          ? (t.grandparentTitle || '') + ' – S' + (t.parentIndex || 0) + ' • E' + (t.index || 0) + ' – ' + t.title : t.title;
        const room = await together.createRoom(t, title);
        const invited = await together.invite(room.id, [id]).catch(() => room);
        hideNotice();
        if (!alive) return;
        playItem(t, Object.assign(playOpts(t, t.viewOffset || 0), {
          together: { room: Object.assign({}, room, invited && invited.users ? { users: invited.users } : {}), uri: together.sourceUriOf(t), host: true },
        }));
      } catch (e) {
        notice('Couldn\'t start Watch Together (' + e.message + ')', 6000);
      }
    });
  }

  async function markSeason(watched) {
    const season = seasons[seasonIndex];
    if (!season || !season.ratingKey) return;
    try {
      if (watched) await session.server.scrobble(season.ratingKey);
      else await session.server.unscrobble(season.ratingKey);
      session.server.invalidate();
      await load();
    } catch (e) {
      error('season watched failed', e);
      notice('The server didn\'t accept that (' + e.message + ')', 5000);
    }
  }

  function openEpisodeMenu() {
    const ep = episodes && episodes.current();
    if (!libraryItem(ep)) return;
    openTitleMenu(picker, ep, { kids: kidsOn(), playback: true, onShow: true }, {
      open: openItem,
      play: (it, opts) => play(it, opts && opts.offset != null ? opts.offset : 0),
      server: session.server,
      notice,
      refresh: () => load(),
      onError: e => error('tile action failed', e),
    });
  }

  function openSeasonMenu() {
    const season = seasons[seasonIndex];
    if (!season || !season.ratingKey) return;
    const done = season.leafCount > 0 && season.viewedLeafCount >= season.leafCount;
    picker.open(season.title || 'Season', [
      { label: done ? 'Mark season unwatched' : 'Mark season watched', value: done ? 'unwatched' : 'watched' },
    ], v => { markSeason(v === 'watched'); });
  }

  // At most four header actions: Play/Resume · From the start / Shuffle · Trailer · ⋯.
  // From the start moves into ⋯ when the header is full.
  function renderButtons() {
    // Buttons can appear late (Trailer, availability): stay on the same button, not index.
    const keep = buttons[buttonIndex] && buttons[buttonIndex].key;
    buttonsEl.innerHTML = '';
    buttons = [];
    const t = target();
    const wanted = [];
    if (t) wanted.push({ key: 'play', icon: icons.play, label: playLabel(t, isShowLike()), run: () => play(t, t.viewOffset || 0), primary: true });
    // Reserve Play while episodes load. Otherwise Shuffle takes initial focus
    // and stays selected after Play appears.
    else if (resolvingFirstEpisode || epDone !== epGen) {
      wanted.push({ key: 'play', icon: icons.play, label: 'Loading…', run: () => {}, primary: true });
    }
    const restart = t && t.viewOffset ? { key: 'restart', icon: icons.restart, label: 'From the start', run: () => play(t, 0) } : null;
    if (restart) wanted.push(restart);
    if (isShowLike()) wanted.push({ key: 'shuffle', icon: icons.shuffle, label: 'Shuffle', run: () => { shuffleShow(); } });
    if (trailer) wanted.push({ key: 'trailer', icon: icons.film, label: 'Trailer', run: () => playItem(trailer, { offset: 0 }) });
    moreRows = [];
    if (restart && wanted.length > HEADER_ACTIONS - 1) {
      wanted.splice(wanted.indexOf(restart), 1);
      moreRows.push(restart);
    }
    wanted.forEach(a => {
      const b = h('div', 'btn' + (a.primary ? ' primary' : ''), buttonsEl);
      b.innerHTML = a.icon;
      h('span', '', b).textContent = a.label;
      b.dataset.action = a.key;
      buttons.push({ el: b, run: a.run, key: a.key });
    });
    const more = h('div', 'btn icon', buttonsEl);
    setText(more, '⋯');
    more.dataset.action = 'more';
    more.setAttribute('aria-label', 'More');
    buttons.push({ el: more, run: openMore, key: 'more' });
    const kept = keep ? buttons.findIndex(b => b.key === keep) : -1;
    if (kept >= 0) buttonIndex = kept;
    buttonIndex = Math.min(buttonIndex, Math.max(0, buttons.length - 1));
    const left = leftLine(t);
    toggleClass(progWrap, 'off', !left);
    if (left) {
      const p = Math.min(1, t.viewOffset / t.duration);
      setTransform(progFill, 'scaleX(' + p.toFixed(3) + ')');
      setText(progText, isShowLike() ? episodeLabel(t) + ' · ' + left : left);
    }
    renderCard();
    renderFocus();
    // Play moved to another title (a season change): Audio and Subtitles must
    // follow it, never edit the previous episode's file.
    const want = t && t.ratingKey || null;
    const have = choice ? choice.key : choiceWant;
    if (shownNow && loadedOnce && !autoStart && want !== have) {
      if (choice) {
        cancelSubtitleSearch('replaced');
        if (trackPickerOpen()) picker.close();
        choice = null;
        renderCard();
      }
      prepareChoice().catch(e => error('play options failed', e));
    }
  }

  // Less-used actions stay reachable from ⋯. Hold OK on a season or episode
  // still opens that item's own menu.
  function openMore() {
    const overflow = moreRows;
    const rows = overflow.map((a, i) => ({ label: a.label, value: 'header-' + i }));
    const watched = isShowLike() ? item.viewedLeafCount >= item.leafCount : !!item.viewCount;
    rows.push({ label: watched ? 'Mark as unwatched' : 'Mark as watched', value: 'watched' });
    const season = isShowLike() ? seasons[seasonIndex] : null;
    if (season && season.ratingKey) {
      const done = season.leafCount > 0 && season.viewedLeafCount >= season.leafCount;
      rows.push({ label: done ? 'Mark season unwatched' : 'Mark season watched', value: 'season' });
    }
    if (item.type === 'episode' && item.grandparentRatingKey) rows.push({ label: 'Go to show', value: 'show' });
    const t = target();
    if (t && (together.available() || (session.server && session.server.kind === 'jellyfin'))) {
      rows.push({ label: 'Watch together', value: 'together' });
    }
    rows.push({ label: 'More info', value: 'info' });
    if (!kidsOn() && (item.type === 'movie' || item.type === 'show') && session.server && session.server.owned !== false) {
      rows.push({ label: 'Delete', value: 'delete', danger: true });
    }
    picker.open('More', rows, v => {
      if (String(v).indexOf('header-') === 0) { const a = overflow[Number(String(v).slice(7))]; if (a) a.run(); }
      else if (v === 'watched') toggleWatched();
      else if (v === 'season') {
        const s = seasons[seasonIndex];
        const done = s && s.leafCount > 0 && s.viewedLeafCount >= s.leafCount;
        markSeason(!done);
      } else if (v === 'show') {
        router.push(DetailScreen({ ratingKey: item.grandparentRatingKey, type: 'show', title: item.grandparentTitle }));
      } else if (v === 'together') watchTogether(target());
      else if (v === 'info') openInfo();
      else if (v === 'delete') askDelete();
    });
  }

  // --- Quality / audio / subtitles, picked before playing ------------------

  function hasStreams(it) {
    const m = it && it.Media && it.Media[0];
    return !!(m && m.Part && m.Part[0] && m.Part[0].Stream);
  }

  function currentMedia() {
    const medias = choice.full.Media || [];
    return medias[choice.mediaIndex] || medias[0];
  }

  function currentPart() {
    const m = currentMedia();
    return m && m.Part && m.Part[0];
  }

  // Start from the same tracks the player would pick: this show's remembered
  // languages, else the server's selection, with audio the TV can play.
  function resetStreams() {
    const picked = pickTracks(choice.full, currentPart());
    choice.audioId = picked.audio ? picked.audio.id : undefined;
    choice.subId = picked.sub ? picked.sub.id : SUBTITLE_OFF;
  }

  function chosenSub(part) {
    if (!part || choice.subId === SUBTITLE_OFF) return null;
    return streamsOf(part, 3).find(x => x.id === choice.subId) || null;
  }

  function rememberPick() {
    const part = currentPart();
    const a = streamsOf(part, 2).find(x => x.id === choice.audioId);
    rememberShowTracks(showKeyOf(choice.full), langsOf(a, chosenSub(part)));
  }

  async function prepareChoice(refresh) {
    const t = target();
    if (!t || !t.ratingKey || (t.type !== 'movie' && t.type !== 'episode')) {
      choice = null;
      choiceWant = null;
      choiceReq++;   // nothing to prepare: a request still loading is stale
      renderCard();
      return;
    }
    if (!refresh && choice && choice.key === t.ratingKey) { renderCard(); return; }
    if (choiceWant === t.ratingKey) return;   // already loading this one
    const key = t.ratingKey;
    const req = ++choiceReq;
    choiceWant = key;
    let full;
    try {
      full = t === item && hasStreams(item) ? item : fullCache.get(key);
      if (!full) {
        // A show's next episode comes from a list without stream details.
        full = await session.server.metadata(key);
        if (full && choiceReq === req) fullCache.set(key, full);   // a stale request must not refill the cache
      }
      if (full) await learnShowGenres(full, session.server);
    } catch (e) {
      if (choiceReq === req) choiceWant = null;   // free to try again
      throw e;
    }
    // A newer title took over while this loaded: its own request handles it.
    if (!alive || choiceReq !== req) return;
    choiceWant = null;
    if (!full) return;
    const now = target();
    if (!now || now.ratingKey !== key) return prepareChoice();
    choice = { key: t.ratingKey, full, mediaIndex: rememberedVersion(full), audioId: undefined, subId: SUBTITLE_OFF };
    if (!currentPart()) { choice = null; renderCard(); return; }
    resetStreams();
    renderCard();
    // Greek status is painted before `choice` exists, so a multi-version title
    // would otherwise keep showing every version until the user changes one.
    // Skip a show if focus has already moved to a different episode.
    if (session.server && session.server.kind === 'jellyfin' && !kidsOn()
        && (item.type !== 'show' || (episodes && episodes.current() && String(episodes.current().ratingKey) === String(choice.key)))) {
      refreshGreekForChoice();
    }
  }

  // Collapsed: one plain line about how it will play. OK opens the details.
  function renderCard() {
    const t = target();
    const pending = resolvingFirstEpisode || !loadedOnce || (isShowLike() && epDone !== epGen);
    show(card, !!t || pending);
    toggleClass(card, 'short', !cardOpen);
    const keep = cardRows[cardIndex] && cardRows[cardIndex].name;
    cardRowsEl.innerHTML = '';
    cardRows = [];
    const add = (name, value, open) => {
      const row = h('div', 'play-card-row' + (open ? ' can' : ''), cardRowsEl);
      row.dataset.option = name.toLowerCase();
      h('span', 'play-card-name', row).textContent = name;
      h('span', 'play-card-value', row).textContent = value;
      if (open) h('span', 'play-card-chev', row).textContent = '›';
      cardRows.push({ el: row, name, open });
    };
    if (!choice) {
      add('How it plays', 'Checking…', null);
      setText(cardState, '');
      cardState.className = 'play-card-state';
      setText(cardReason, '');
    } else if (!cardOpen) {
      const media = currentMedia();
      const part = currentPart();
      const q = effectiveQuality(quality, media);
      const audios = streamsOf(part, 2);
      const a = audios.find(s => s.id === choice.audioId);
      const sub = chosenSub(part);
      const ctx = {
        quality: q, media, audio: a || null, sub,
        forced: forceDirect(), refused: !!(part && directRefused(part.id)),
      };
      const expected = expectedPlaybackMode(ctx);
      const line = !expected ? 'Checking…'
        : expected === 'direct' ? 'This TV can play the file as it is'
        : 'The server will convert this';
      add('How it plays', line, () => { cardOpen = true; renderCard(); });
      setText(cardState, '');
      cardState.className = 'play-card-state';
      setText(cardReason, '');
    } else {
      const media = currentMedia();
      const part = currentPart();
      const count = (choice.full.Media || []).length;
      const q = effectiveQuality(quality, media);
      add('Version', versionTitle(media) + (count > 1 ? '  (' + (choice.mediaIndex + 1) + ' of ' + count + ')' : ''), count > 1 ? pickVersion : null);
      if (count < 2 && cardRows.length) toggleClass(cardRows[cardRows.length - 1].el, 'plain', true);
      add('Quality', q.kbps ? q.label : 'Original', qualitiesFor(media).length > 1 ? pickQuality : null);
      const audios = streamsOf(part, 2);
      const a = audios.find(s => s.id === choice.audioId);
      add('Audio', a ? audioLabel(a) : audios.length ? '—' : 'None', audios.length > 1 ? pickAudio : null);
      const sub = chosenSub(part);
      add('Subtitles', sub ? subtitleLabel(sub) : 'Off', pickSubtitles);
      const ctx = {
        quality: q, media, audio: a || null, sub,
        forced: forceDirect(), refused: !!(part && directRefused(part.id)),
      };
      const forced = ctx.forced ? 'Force direct play prefers the original file even if this TV may struggle.' : '';
      const expected = expectedPlaybackMode(ctx);
      if (!expected) {
        setText(cardState, 'Checking…');
        cardState.className = 'play-card-state';
        setText(cardReason, '');
      } else {
        const direct = expected === 'direct';
        setText(cardState, direct ? 'Plays as it is' : 'Needs conversion');
        cardState.className = 'play-card-state ' + (direct ? 'ok' : 'warn');
        setText(cardReason, [direct ? '' : conversionReason(ctx), forced].filter(Boolean).join(' '));
      }
    }
    const kept = keep ? cardRows.findIndex(r => r.name === keep && r.open) : -1;
    cardIndex = kept >= 0 ? kept : firstCardRow();
    if (zone === 'card' && cardIndex < 0) zone = 'buttons';
    renderFocus();
  }

  function firstCardRow() { return cardRows.findIndex(r => r.open); }

  // The next actionable row from cardIndex in direction dir, or -1.
  function stepCard(dir) {
    for (let i = cardIndex + dir; i >= 0 && i < cardRows.length; i += dir) if (cardRows[i].open) return i;
    return -1;
  }

  function focusCardRow(name) {
    const i = cardRows.findIndex(r => r.name === name && r.open);
    if (i < 0) return;
    zone = 'card';
    cardIndex = i;
    renderFocus();
  }

  // Remember track picks on the server, like the in-player picker does, so
  // they stick for this title in every Plex app.
  function saveStreams() {
    const part = currentPart();
    if (!part || part.id == null) return;
    session.server.selectStreams(part.id, { audioStreamID: choice.audioId, subtitleStreamID: plexSubtitleId(choice.subId) });
  }

  // Which file to play, when the server has more than one.
  function pickVersion() {
    const opts = versionRows(choice.full.Media).map((r, i) => ({
      label: r.label, detail: r.detail, on: i === choice.mediaIndex, value: i,
    }));
    const c = choice;
    trackPickerOpts = opts;
    picker.open('Version', opts, i => {
      if (choice !== c) return;   // Play moved to another title meanwhile
      if (i === choice.mediaIndex) return;
      cancelSubtitleSearch('replaced');
      choice.mediaIndex = i;
      rememberVersion(choice.full, i);
      resetStreams();
      renderCard();
      refreshGreekForChoice();
    });
  }

  // Original, or converted down to a cap.
  function pickQuality() {
    const media = currentMedia();
    const cur = effectiveQuality(quality, media);
    const opts = qualitiesFor(media).map(x => ({ label: x.label, on: cur.id === x.id, value: x.id }));
    picker.open('Quality', opts, id => { quality = id; renderCard(); });
  }

  function pickAudio() {
    const opts = streamsOf(currentPart(), 2).map(s => ({ label: audioLabel(s), on: s.id === choice.audioId, value: s.id }));
    const c = choice;
    trackPickerOpts = opts;
    picker.open('Audio', opts, id => {
      if (choice !== c) return;   // Play moved to another title meanwhile
      cancelSubtitleSearch('replaced');
      choice.audioId = id; saveStreams(); rememberPick(); renderCard();
    });
  }

  function subConverts(s) {
    const media = currentMedia();
    const part = currentPart();
    const audios = streamsOf(part, 2);
    return subtitleForcesConversion(s, {
      quality: effectiveQuality(quality, media), media,
      audio: audios.find(a => a.id === choice.audioId) || audios[0] || null,
      forced: forceDirect(), refused: !!(part && directRefused(part.id)),
    });
  }

  function pickSubtitles(focus) {
    const opts = [{ label: 'Off', on: choice.subId === SUBTITLE_OFF, value: SUBTITLE_OFF }]
      .concat(streamsOf(currentPart(), 3).map(s => ({
        label: subtitleLabel(s) + (subConverts(s) ? ' · converts' : ''),
        on: s.id === choice.subId, value: s.id, focus: s === focus,
      })));
    if (watchlist.baseUrl() && (choice.full.type === 'movie' || choice.full.type === 'episode')) {
      opts.push({ label: 'Find more subtitles (Bazarr)…', value: 'bazarr' });
    }
    const greekVersions = greek.versionsFromItem(choice.full);
    const selectedGreek = greekVersions[choice.mediaIndex] || greekVersions[0];
    if (session.server && session.server.kind === 'jellyfin' && watchlist.jellyfinTrusted() && !kidsOn()
        && (choice.full.type === 'movie' || choice.full.type === 'episode')
        && !(selectedGreek && selectedGreek.greek === 'full')) {
      opts.push({ label: 'Retry Greek subtitles (Orama Server)', value: 'greek-retry' });
    }
    opts.push({ label: 'Search subtitles…', value: 'search' });
    const c = choice;
    trackPickerOpts = opts;
    picker.open('Subtitles', opts, id => {
      if (choice !== c) return;   // Play moved to another title meanwhile
      if (id === 'bazarr') { findSubtitles(); return; }
      if (id === 'greek-retry') { retryGreekSubtitles(); return; }
      if (id === 'search') { searchServerSubtitles(); return; }
      cancelSubtitleSearch('replaced');
      choice.subId = id; saveStreams(); rememberPick(); renderCard();
    });
  }

  function retryNotice(res) {
    if (res && res.downloaded) return 'Greek subtitles added';
    if (res && res.dry_run) return 'Dry run: retry queued';
    const watch = res && res.watch;
    if (watch && watch.status === 'searching') {
      const attempt = greek.watchAttempt(watch);
      const max = greek.watchMax(watch);
      if (attempt != null && max != null) return 'Searching for Greek subtitles (' + attempt + '/' + max + ')';
      return 'Searching for Greek subtitles';
    }
    if (watch && watch.status === 'unavailable') return 'Greek subtitles unavailable';
    if (watch && watch.status === 'ready') return 'Greek subtitles ready';
    return 'Greek subtitle retry finished';
  }

  async function retryGreekSubtitles() {
    const server = session.server;
    const gen = ++greekGen;
    const targetItem = choice && choice.full;
    const retrySubject = targetItem
      || (item.type === 'episode' ? item : null)
      || (episodes && episodes.current())
      || greekSubject
      || item;
    if (!retrySubject || !server || server.kind !== 'jellyfin' || !watchlist.jellyfinTrusted() || kidsOn()) return;
    notice('Checking & retrying Greek subtitles…', 65000);
    try {
      const episode = retrySubject.type === 'episode' ? retrySubject : null;
      let lookupItem = retrySubject;
      if (episode) {
        const lookup = await episodeShowLookup(episode, gen, server);
        if (!lookup) { hideNotice(); return; }
        lookupItem = {
          type: 'show', tvdb: lookup.showTvdb, title: episode.grandparentTitle || item.title,
          year: item.year, Guid: lookup.showGuid,
        };
      }
      const res = await watchlist.nativeRetrySubtitles(lookupItem, episode);
      if (!greekStillCurrent(gen, server)) { hideNotice(); return; }
      paintGreek(greek.versionsFromPayload(res), retrySubject, res && res.watch);
      notice(retryNotice(res), 6000);
      if (res && res.downloaded) {
        if (session.server.invalidate) session.server.invalidate();
        let refreshed = null;
        try {
          refreshed = await session.server.metadata(retrySubject.ratingKey);
        } catch (e) {
          refreshed = null;
        }
        if (!greekStillCurrent(gen, server)) { hideNotice(); return; }
        if (refreshed) {
          fullCache.set(retrySubject.ratingKey, refreshed);
          if (choice && String(choice.key) === String(retrySubject.ratingKey)) {
            choice.full = refreshed;
            renderCard();
          }
          const versions = greek.versionsFromItem(refreshed);
          const sel = selectedGreekIndex(refreshed);
          const targetVer = sel != null ? versions[sel] : null;
          const hasFull = targetVer ? targetVer.greek === 'full' : versions.some(v => v.greek === 'full');
          if (hasFull) {
            paintGreek(versions, refreshed, res.watch);
          }
        }
      }
    } catch (e) {
      if (!greekStillCurrent(gen, server)) { hideNotice(); return; }
      notice((e && e.message) || 'Greek subtitle retry failed', 8000);
    }
  }

  function searchServerSubtitles() {
    const t = choice && choice.full;
    if (!t) return;
    const part = currentPart();
    const audios = streamsOf(part, 2);
    const audio = audios.find(a => a.id === choice.audioId) || audios[0];
    const subtitle = streamsOf(part, 3).find(s => s.id === choice.subId);
    const media = currentMedia();
    openSubtitleSearch({
      picker, server: session.server, item: t, mediaId: media && media.id,
      audioLang: lang.ofStream(audio),
      alive: () => alive && !!choice && choice.full && choice.full.ratingKey === t.ratingKey,
      onCancel() { focusCardRow('Subtitles'); },
      onAdded(found) {
        const idx = media && media.id != null
          ? (found.item.Media || []).findIndex(m => String(m.id) === String(media.id))
          : choice.mediaIndex;
        if (idx < 0) return false;
        choice.mediaIndex = idx;
        fullCache.set(t.ratingKey, found.item);
        choice.full = found.item;
        const freshAudios = streamsOf(currentPart(), 2);
        const kept = remapStream(freshAudios, audio, { jellyfin: !!found.item.jellyfin });
        choice.audioId = (kept || freshAudios[0] || {}).id;
        if (!found.stream) {
          const current = remapStream(streamsOf(currentPart(), 3), subtitle, { jellyfin: !!found.item.jellyfin });
          if (current) choice.subId = current.id;
          renderCard();
          refreshGreekForChoice();
          pickSubtitles(found.focus);
          return true;
        }
        choice.subId = found.stream.id;
        saveStreams();
        rememberPick();
        renderCard();
        refreshGreekForChoice();
        return true;
      },
    });
  }

  // --- More subtitles through Bazarr (via watchlist-sync) ---------------------

  const LANG_NAMES = { el: 'Greek', en: 'English', es: 'Spanish', fr: 'French', de: 'German', it: 'Italian',
    pt: 'Portuguese', nl: 'Dutch', ru: 'Russian', tr: 'Turkish' };
  const langName = c => LANG_NAMES[c] || String(c || '?').toUpperCase();
  let searching = false;

  async function subtitleQuery(t) {
    if (t.type === 'movie') return { kind: 'movie', tmdb: Number(guidOf(t, 'tmdb')) || 0, imdb: guidOf(t, 'imdb') };
    const show = await session.server.metadata(t.grandparentRatingKey);
    return { kind: 'episode', tvdb: Number(guidOf(show || {}, 'tvdb')) || 0, imdb: guidOf(show || {}, 'imdb'),
      season: t.parentIndex, episode: t.index };
  }

  async function findSubtitles() {
    if (searching || !choice) return;
    const t = choice.full;
    const pref = subLang().id;
    const want = pref === 'auto' || pref === 'off' ? '' : pref;
    searching = true;
    notice('Searching for ' + (want ? langName(want) + ' ' : '') + 'subtitles… this can take a minute', 170000);
    try {
      const q = Object.assign(await subtitleQuery(t), { lang: want });
      const r = await watchlist.searchSubtitles(q);
      if (!alive || !choice || choice.full !== t) return;
      hideNotice();
      if (!r.results.length) {
        notice('Bazarr found no ' + (want ? langName(want) + ' ' : '') + 'subtitles for this', 6000);
        return;
      }
      const opts = r.results.map((x, i) => ({
        value: i,
        label: x.score + '%' + (x.match_reason ? '  ·  ' + x.match_reason : '') +
          '  ·  ' + langName(x.language) + (x.hi ? ' (HI)' : '') + (x.forced ? ' (forced)' : '') +
          '  ·  ' + x.provider + (x.release ? '  ·  ' + x.release : ''),
      }));
      picker.open((want ? langName(want) + ' ' : '') + 'subtitles · Bazarr', opts, i => getSubtitle(t, r.token, i, r.results[i]));
    } catch (e) {
      error('subtitle search failed', e);
      notice(e.message || 'Subtitle search failed', 8000);
    } finally {
      searching = false;
    }
  }

  // Download it, then wait for Plex to see the new file and select it.
  async function getSubtitle(t, token, index, result) {
    const server = session.server;
    notice('Downloading ' + langName(result.language) + ' subtitles…', 60000);
    try {
      const before = externalSubtitleKeys(streamsOf(currentPart(), 3));
      await watchlist.downloadSubtitle(token, index);
      await server.refresh(t.ratingKey);
      for (let tries = 0; tries < 10 && alive; tries++) {
        await new Promise(res => setTimeout(res, 3000));
        server.invalidate();
        const full = await server.metadata(t.ratingKey);
        if (!alive || !choice || choice.key !== t.ratingKey || !full) return;
        const media = (full.Media || [])[choice.mediaIndex] || (full.Media || [])[0];
        const part = media && media.Part && media.Part[0];
        const fresh = newSubtitleStream(streamsOf(part, 3), before, result.language);
        if (fresh) {
          fullCache.set(t.ratingKey, full);
          choice.full = full;
          choice.subId = fresh.id;
          saveStreams();
          rememberPick();
          renderCard();
          loadGreek(full);
          notice(langName(result.language) + ' subtitles added and selected', 5000);
          return;
        }
      }
      notice(subtitleDownloadUnconfirmed(), 8000);
    } catch (e) {
      error('subtitle download failed', e);
      notice(e.message || 'Download failed', 8000);
    }
  }

  // --------------------------------------------------------------------------

  // Specials and Top rated sit after the numbered seasons.
  function orderSeasons(list) {
    const specials = list.filter(x => Number(x.index) === 0);
    return list.filter(x => Number(x.index) !== 0).sort((a, b) => a.index - b.index).concat(specials);
  }

  function ensureEpisodes() {
    if (episodes) return;
    episodes = new Episodes(epWrap, { image: (p, w, hh) => session.server.image(p, w, hh) });
  }

  function renderSeasons() {
    ensureEpisodes();
    episodes.setSeasons(seasons, seasonIndex);
    placeZones();
  }

  function seasonLabel(season, count) {
    const name = seasonName(season);
    return name + ' · ' + count + (count === 1 ? ' episode' : ' episodes');
  }

  // The title's theme song (a show's for its seasons and episodes too).
  function themeUrl() {
    const path = item.theme || item.parentTheme || item.grandparentTheme;
    return path ? session.server.url(path) : '';
  }

  function playTheme() {
    // Nothing known yet (details still loading): leave a playing theme alone.
    const url = themeUrl();
    if (shownNow && url) themeMusic.play(url);
  }

  // --- Deleting the movie/show: Radarr/Sonarr first (through watchlist-sync),
  // so it isn't downloaded again, then Plex, then the Watchlist.

  function guidOf(it, scheme) {
    const re = new RegExp('^' + scheme + '://(\\w+)');
    const g = (it.Guid || []).map(x => re.exec(x.id || '')).find(Boolean);
    return g ? g[1] : '';
  }

  function askDelete() {
    const show = item.type === 'show';
    const svc = show ? 'Sonarr' : 'Radarr';
    router.push(ConfirmScreen({
      title: 'Delete ' + item.title + '?',
      message: (show ? 'Every season and episode of this show' : 'This movie') + ' and its files will be deleted from your server. '
        + (watchlist.baseUrl() ? 'If ' + svc + ' has it, it\'s removed there too, so it won\'t download again. ' : '')
        + 'This can\'t be undone.',
      run: runDelete,
    }));
  }

  async function runDelete(say) {
    const server = session.server;
    const kind = item.type === 'show' ? 'show' : 'movie';
    const title = item.title;
    say('Checking…');
    const owned = await ownsServer();
    const jf = server.kind === 'jellyfin';
    const app = jf ? 'Jellyfin' : 'Plex';
    if (owned === false) throw new Error(jf ? 'Only a Jellyfin administrator can delete. Sign in as one first.' : 'Only the server owner can delete. Switch to their profile first.');
    if (owned === null) throw new Error('Couldn\'t check with plex.tv who owns this server. Nothing was deleted.');
    let full = item;
    if (!full.Guid) full = (await server.metadata(item.ratingKey)) || item;

    let arr = null;
    if (watchlist.baseUrl()) {
      const svc = kind === 'show' ? 'Sonarr' : 'Radarr';
      say('Removing from ' + svc + '…');
      try {
        arr = await watchlist.deleteTitle({ kind, title, tmdb: Number(guidOf(full, 'tmdb')) || 0,
          tvdb: Number(guidOf(full, 'tvdb')) || 0, imdb: guidOf(full, 'imdb') });
      } catch (e) {
        // Automatic mode only guesses watchlist-sync runs next to Plex: nothing
        // answering there means it isn't installed, so Plex alone deletes.
        const absent = e.status === 0 && watchlist.mode() === 'auto' && !/in time/.test(e.message);
        if (!absent) {
          if (e.status === 404) throw new Error('Update Orama Server to delete from ' + svc + '. Nothing was deleted.');
          if (e.status === 403) throw new Error('Delete from the dashboard.');
          throw new Error(e.message + '. Nothing was deleted: removing it from ' + app + ' alone would make ' + svc + ' download it again.');
        }
      }
      if (arr && arr.dry_run) throw new Error('Orama Server is in dry-run mode, so ' + svc + ' would download it again. Nothing was deleted.');
    }

    say('Removing from ' + app + '…');
    let after = '';
    try {
      await server.deleteItem(item.ratingKey);
    } catch (e) {
      if (arr && arr.deleted) {
        // The files are gone already; a scan lets Plex notice.
        if (full.librarySectionID) server.scanSection(full.librarySectionID);
        after = ' ' + app + ' will drop it after its scan.';
      } else if (e.status === 401 || e.status === 403) {
        throw new Error(jf ? 'Jellyfin refused: give your user "Allow media deletion" in Jellyfin › Dashboard › Users.' : 'Plex refused: turn on "Allow media deletion" in Plex › Settings › Library.');
      } else {
        throw new Error(app + ' couldn\'t delete it (' + e.message + ').');
      }
    }
    const catalogId = (/^plex:\/\/\w+\/(\w+)/.exec(full.guid || '') || [])[1];
    if (catalogId && !jf) removeFromWatchlist(catalogId).catch(() => {});
    server.invalidate();

    router.back(); // the confirmation
    router.back(); // this page
    notice('Deleted ' + title + (arr && arr.deleted ? ' (and from ' + (kind === 'show' ? 'Sonarr' : 'Radarr') + ')' : '') + '.' + after);
  }

  function tmdbOf(it) {
    const g = (it.Guid || []).map(x => /^tmdb:\/\/(\d+)/.exec(x.id || '')).find(Boolean);
    return g ? Number(g[1]) : 0;
  }

  // Library items for the parts we own (by title and year), so they open
  // their own page; the rest open the catalog page with Add to Watchlist.
  async function libraryMatch(part) {
    try {
      const hubs = await session.server.search(part.title);
      const all = [].concat(...hubs.map(hb => hb.Metadata || []));
      return all.find(m => m.type === 'movie' && (!part.year || Math.abs((m.year || 0) - part.year) <= 1)) || null;
    } catch (e) {
      return null;
    }
  }

  function partNote(p) {
    const d = downloads.current().find(x => x.kind === 'movie' && x.tmdb === p.tmdb);
    if (d) return downloads.describe(d).split('  ·  ').slice(0, 2).join(' · ');
    if (p.inRadarr && p.monitored) return 'Wanted · on its way';
    return 'Not in your library';
  }

  async function renderCollection() {
    if (item.type !== 'movie' || !watchlist.baseUrl()) return;
    const tmdb = tmdbOf(item);
    if (!tmdb || collFor === String(tmdb)) return;
    const mine = String(tmdb);
    collFor = mine;
    let c;
    try { c = await watchlist.collection(tmdb); }
    catch (e) {
      // Remembering the failure blocks every later visit to this page.
      if (collFor === mine) collFor = '';
      return;
    }
    if (!alive || collFor !== mine) return;
    if (!c || !c.movies) {
      if (collFor === mine) collFor = '';
      return;
    }
    const others = c.movies.filter(p => p.tmdb !== tmdb);
    if (!others.length) return;
    let items = await Promise.all(others.map(async p => {
      if (p.hasFile) {
        const m = await libraryMatch(p);
        if (m) return m;
      }
      return { ratingKey: 'coll-' + p.tmdb, type: 'movie', title: p.title, year: p.year, thumb: p.poster || '',
        note: partNote(p), lookup: { title: p.title, year: p.year, kind: 'movie', id: p.tmdb } };
    }));
    if (!alive || collFor !== mine) return;
    if (kidsOn()) items = items.filter(it => {
      if (!it.lookup && item.librarySectionID && !it.librarySectionID) it.librarySectionID = item.librarySectionID;
      return ratingAllows(it, kidsState());
    });
    if (!items.length) return;
    const onSelect = it => {
      if (!it.lookup) { openItem(it); return; }
      openCatalogLookup(it.lookup);
    };
    const rowTitle = collectionTitle(c);
    if (!coll) {
      const row = new Row({ title: rowTitle, kind: 'poster', caption: true, inset: PAGE_X, items, onSelect });
      collWrap.appendChild(row.el);
      collWrap.style.height = row.height + 'px';
      coll = { row, items };
      placeZones();
    } else {
      coll.items = items;
      coll.row.setTitle(rowTitle);
      coll.row.setItems(items, coll.row.current() && coll.row.current().ratingKey);
    }
  }

  function renderCast() {
    const roles = (item.Role || []).filter(r => r.tag).slice(0, 30);
    if (!roles.length) {
      cast = null;
      placeZones();
      return;
    }
    const people = roles.map((r, i) => ({
      ratingKey: 'person-' + (r.id || i), type: 'person', title: r.tag, role: r.role || '',
      thumb: r.thumb || '', filter: r.filter || (r.id ? 'actor=' + r.id : ''), id: r.id, tagKey: r.tagKey || '',
    }));
    if (!cast) {
      castWrap.innerHTML = '';
      const row = new Row({ title: 'Cast', kind: 'person', caption: true, inset: PAGE_X, items: people, onSelect: p => openPerson(p) });
      row.el.classList.add('row-person');
      castWrap.appendChild(row.el);
      castWrap.style.height = row.height + 'px'; // rows are absolutely positioned
      cast = { row, items: people };
      placeZones();
    } else {
      cast.items = people;
      cast.row.setItems(people, cast.row.current() && cast.row.current().ratingKey);
    }
  }

  // Body zones in D-pad order: the show's episodes, then what detail.js
  // has always shown (collection for movies, cast, extras).
  function bodyZones() {
    const z = [];
    if (episodes && seasons.length) z.push('episodes');
    if (coll) z.push('collection');
    if (cast) z.push('cast');
    if (extrasRow) z.push('extras');
    return z;
  }

  function wrapOf(z) {
    return z === 'episodes' || z === 'seasons' ? epWrap : z === 'collection' ? collWrap : z === 'cast' ? castWrap : z === 'extras' ? extrasWrap : null;
  }

  // Stack the zones in order under the header. Called when one appears or goes.
  function placeZones() {
    const available = bodyZones();
    BODY_ZONES.forEach(z => {
      const w = wrapOf(z);
      if (available.includes(z)) zonesEl.appendChild(w);
      else if (w.parentNode) w.parentNode.removeChild(w);
    });
    renderFocus();
  }

  function renderFocus() {
    // A list that came back empty (kids filter, emptied season) can't hold focus.
    if (zone === 'episodes' && !(episodes && epItems.length)) zone = episodes && seasons.length ? 'seasons' : opener;
    if (zone === 'seasons' && !(episodes && seasons.length)) zone = opener;
    // A row the server dropped on refresh can't hold focus either.
    if (zone === 'cast' && !cast || zone === 'collection' && !coll || zone === 'extras' && !extrasRow) {
      const available = bodyZones();
      zone = BODY_ZONES.slice(BODY_ZONES.indexOf(zone) + 1).find(z => available.includes(z)) || opener;
    }
    if (zone === 'card' && !(cardRows[cardIndex] && cardRows[cardIndex].open)) zone = 'buttons';
    buttons.forEach((b, i) => toggleClass(b.el, 'focus', zone === 'buttons' && i === buttonIndex));
    cardRows.forEach((r, i) => toggleClass(r.el, 'focus', zone === 'card' && i === cardIndex));
    const ep = zone === 'episodes' && episodes && episodes.current();
    const showHold = !!(ep && libraryItem(ep));
    toggleClass(holdHintEl, 'hidden', !showHold);
    setText(holdHintEl, showHold ? holdHint(ep, 'Play') : '');
    if (episodes) episodes.setZone(zone === 'seasons' || zone === 'episodes' ? zone : '');
    if (cast) cast.row.setActive(zone === 'cast');
    if (coll) coll.row.setActive(zone === 'collection');
    if (extrasRow) extrasRow.row.setActive(zone === 'extras');
    // One layout read per focus change, only for the zone that has to move.
    const w = zone === 'buttons' || zone === 'card' ? null : wrapOf(zone);
    const shift = w ? Math.max(0, BODY_TOP + w.offsetTop - ZONE_TOP) : 0;
    setTransform(scroller, 'translateY(' + (-shift) + 'px)');
    toggleClass(el, 'shifted', shift > 0);
  }

  // Into the body from the header (dir 1), or along it. Returns false at an end.
  function enterZone(z) {
    if (z === 'episodes') {
      zone = epItems.length && epDone === epGen ? 'episodes' : 'seasons';
    } else zone = z;
    renderFocus();
  }

  function stepBody(dir) {
    const order = bodyZones();
    const at = order.indexOf(zone === 'seasons' ? 'episodes' : zone);
    // The season just changed and its episodes aren't in: the list still shows the old ones.
    if ((zone === 'seasons' || zone === 'episodes') && dir > 0 && epDone !== epGen) return;
    const next = at + dir;
    if (next < 0) { zone = opener; renderFocus(); return; }
    if (next >= order.length) return;
    enterZone(order[next]);
  }

  function intoBody() {
    const order = bodyZones();
    if (!order.length) return;
    opener = zone;
    enterZone(order[0]);
  }

  // The summary of the focused episode. Season listings normally include it;
  // if not, fetch that one episode (after a short pause, so holding Down
  // doesn't fire a request per episode).
  const epFull = new Map();
  let epTimer = 0;
  function showEpisode(ep) {
    clearTimeout(epTimer);
    greekGen++;
    if (!ep) {
      paintGreek([]);
      return;
    }
    const season = seasons[seasonIndex];
    if (season) seasonEpisode.set(String(season.ratingKey || 'top'), ep.ratingKey);
    // Debounce Greek lookup with the same rest as the summary fetch so holding
    // Down does not fire a companion request per episode.
    epTimer = setTimeout(() => {
      loadGreek(ep);
      if (ep.summary || epFull.has(ep.ratingKey)) return;
      session.server.metadata(ep.ratingKey).then(full => {
        epFull.set(ep.ratingKey, full || {});
        if (alive && episodes) episodes.setSummary(ep, (full && full.summary) || '');
      }, () => epFull.set(ep.ratingKey, {}));
    }, 350);
  }

  // Up/Down on seasons: the gold bar moves now, the episodes after a rest.
  function moveSeason(dir) {
    const next = seasonIndex + dir;
    if (next < 0) { zone = opener; renderFocus(); return; }
    if (next >= seasons.length) { stepBody(1); return; }
    greekGen++;
    seasonIndex = next;
    episodes.selectSeason(seasonIndex);
    clearTimeout(seasonTimer);
    epGen++;   // the list on screen is no longer the selected season's
    renderButtons();
    seasonTimer = setTimeout(() => {
      seasonTimer = 0;
      loadEpisodes(seasons[seasonIndex]).catch(e => error('episodes failed', e));
    }, SEASON_REST);
  }

  function seasonRight() {
    if (seasonTimer) {
      clearTimeout(seasonTimer);
      seasonTimer = 0;
      enterEpisodes = true;
      loadEpisodes(seasons[seasonIndex]).catch(e => error('episodes failed', e));
      return;
    }
    if (epDone !== epGen) { enterEpisodes = true; return; }
    if (epItems.length) { zone = 'episodes'; renderFocus(); }
  }

  // focus: { key, next } lands on that episode (or the one after it); without
  // it, on the one last focused in that season, else the first unwatched one.
  // Top rated lands on the first item.
  // Returns 'past-end' when the one after is in the next season.
  async function loadEpisodes(season, focus) {
    const gen = ++epGen;
    const top = !!season.topRated;
    let eps;
    try {
      eps = top
        ? await session.server.episodes(item.ratingKey)
        : await session.server.children(season.ratingKey);
    } catch (e) {
      if (gen === epGen) {
        epDone = gen;
        enterEpisodes = false;
        // The old season's episodes must not sit under the new season's name.
        epItems = [];
        if (episodes) { episodes.setEpisodes([], 0); episodes.setLabel(seasonLabel(season, 0)); }
        greekGen++;
        paintGreek([]);   // a failed season load must not keep the previous season's Greek status
        renderButtons();   // Play must not keep the previous season's episode
        renderFocus();   // focus leaves the emptied list
      }
      throw e;
    }
    if (!alive || gen !== epGen) return;
    epDone = gen;
    if (kidsOn()) {
      if (item.librarySectionID) eps.forEach(ep => { if (!ep.librarySectionID) ep.librarySectionID = item.librarySectionID; });
      eps = eps.filter(ep => ratingAllows(ep, kidsState()));
    }
    if (top) eps = byRating(eps).map(ep => Object.assign({}, ep, { showRating: true }));
    ensureEpisodes();
    epItems = eps;
    const remembered = seasonEpisode.get(String(season.ratingKey || 'top'));
    if (!(focus && focus.key) && remembered) focus = { key: remembered };
    const at = focus && focus.key ? eps.findIndex(k => String(k.ratingKey) === String(focus.key)) : -1;
    let index;
    let result = '';
    // Top rated has no following season, so finishing its last row stays put.
    if (at >= 0 && focus.next && at === eps.length - 1 && season.ratingKey) {
      index = at;
      result = 'past-end';
    } else if (at >= 0) {
      index = focus.next ? at + 1 : at;
    } else if (focus && focus.index != null) {
      index = Math.min(focus.index, eps.length - 1);
    } else if (top) {
      index = 0;
    } else {
      // Land on the first unwatched episode.
      const next = eps.findIndex(k => !k.viewCount || k.viewOffset);
      index = next >= 0 ? next : 0;
    }
    episodes.setEpisodes(eps, index, top);
    episodes.setLabel(seasonLabel(season, eps.length));
    showEpisode(episodes.current());
    if (!eps.length) {
      greekGen++;
      paintGreek([]);
    }
    if (enterEpisodes) {
      enterEpisodes = false;
      if (eps.length && zone === 'seasons') zone = 'episodes';
    }
    renderButtons();
    return result;
  }

  // The title's extras: the first trailer gets a button, and all of them a row.
  let trailer = null;
  async function loadTrailer(gen) {
    if (item.type !== 'movie' && item.type !== 'show') return;
    try {
      const extras = await session.server.extras(item.ratingKey);
      if (!alive || gen !== viewGen) return;
      renderExtras(extras);
      const t = extras.find(x => x.extraType === 1 || x.subtype === 'trailer' || x.extraType === '1') || null;
      if (t && trailer && t.ratingKey === trailer.ratingKey) return;
      trailer = t;
      renderButtons();
    } catch (e) { /* no extras: no button, no row */ }
  }

  const EXTRA_LABELS = {
    trailer: 'Trailer', deletedScene: 'Deleted scene', behindTheScenes: 'Behind the scenes', featurette: 'Featurette',
    interview: 'Interview', sceneOrSample: 'Scene', scene: 'Scene', short: 'Short', clip: 'Clip',
  };
  const EXTRA_BY_NUMBER = { 1: 'trailer', 2: 'deletedScene', 3: 'interview', 5: 'behindTheScenes', 6: 'sceneOrSample', 10: 'featurette', 11: 'short' };   // Plex's extraType numbers

  function renderExtras(extras) {
    const list = (extras || []).filter(x => x && x.ratingKey && (!kidsOn() || ratingAllows(x, kidsState(), item.librarySectionID))).map(x => {
      const kind = x.subtype || EXTRA_BY_NUMBER[x.extraType] || 'clip';
      return Object.assign({}, x, { extraLabel: EXTRA_LABELS[kind] || 'Extra' });
    });
    if (!list.length) {
      extrasRow = null;
      placeZones();
      return;
    }
    if (!extrasRow) {
      extrasWrap.innerHTML = '';
      const row = new Row({ title: 'Extras', kind: 'episode', caption: true, inset: PAGE_X, items: list, onSelect: x => playItem(x) });
      extrasWrap.appendChild(row.el);
      extrasWrap.style.height = row.height + 'px';
      extrasRow = { row, items: list };
      placeZones();
    } else {
      extrasRow.items = list;
      extrasRow.row.setItems(list, extrasRow.row.current() && extrasRow.row.current().ratingKey);
    }
  }

  async function load() {
    const gen = ++viewGen;
    art.cancelSample();
    try {
      // Coming back (from the player, an episode's page…): keep your place in
      // the seasons and episodes instead of starting over at season 1.
      const reloading = loadedOnce;
      const seasonGen = epGen;
      const startEpisode = episodes && episodes.current();
      let key = item.ratingKey;
      let preferSeason = null;
      if (item.type === 'season') { preferSeason = item.ratingKey; key = item.parentRatingKey; }
      const full = await session.server.metadata(key);
      if (!alive || gen !== viewGen) return;
      if (!full) throw new Error('No metadata');
      item = full;
      rememberShowGenres(full);   // anime? decides the default audio/subtitles
      // Fresh metadata carries the server's current track selection (which
      // the player may have changed), so rebuild the choices from it.
      // The old options (and a picker editing them) can't outlive the old choice.
      if (trackPickerOpen()) picker.close();
      choiceWant = null;   // an older load's options are stale
      choiceReq++;
      renderCard();
      fullCache.clear();
      renderHeader();
      // A show's Greek status belongs to the focused episode, which is not
      // loaded yet. Movies and episode pages can look it up immediately.
      if (item.type === 'show') {
        greekGen++;
        paintGreek([]);
      } else loadGreek(item);
      renderCast();
      renderCollection();
      loadTrailer(gen);
      playTheme();
      loadedOnce = true;
      if (isShowLike()) {
        const nextSeasons = orderSeasons((await session.server.children(item.ratingKey)).filter(s => s.type === 'season'));
        if (!alive || gen !== viewGen) return;
        const kept = reloading ? seasons[seasonIndex] : null;
        const keepTop = !!(kept && kept.topRated);
        const keepSeason = kept && kept.ratingKey;
        const keepSeasonIndex = seasonIndex;
        const currentEpisode = episodes && episodes.current();
        const keepEp = epDone === epGen && currentEpisode && currentEpisode.ratingKey;
        const keepIndex = keepEp ? episodes.index : undefined;
        clearTimeout(seasonTimer);
        seasonTimer = 0;
        seasons = nextSeasons.length
          ? nextSeasons.concat({ title: 'Top rated', topRated: true })
          : nextSeasons;
        const deckSeason = item.onDeck ? seasons.findIndex(s => String(s.ratingKey) === String(item.onDeck.parentRatingKey)) : -1;
        const pref = preferSeason ? seasons.findIndex(s => String(s.ratingKey) === String(preferSeason)) : -1;
        // Back from playing an episode of this show: that episode (or the next
        // one, if you finished it). Otherwise where you were.
        const lp = session.lastPlayed;
        const cameFromPlayer = reloading && lp && String(lp.show) === String(item.ratingKey);
        const moved = epGen !== seasonGen || currentEpisode !== startEpisode;
        const fromPlayer = cameFromPlayer && !moved ? lp : null;
        if (cameFromPlayer) session.lastPlayed = null;
        const placeSeason = fromPlayer ? fromPlayer.season : keepSeason;
        const place = placeSeason ? seasons.findIndex(s => String(s.ratingKey) === String(placeSeason)) : -1;
        const topAt = seasons.findIndex(s => s.topRated);
        // Top rated has no ratingKey. Stay on it across reloads, including the player.
        const onTop = keepTop && topAt >= 0;
        if (onTop) seasonIndex = topAt;
        else if (place >= 0) seasonIndex = place;
        else if (kept) seasonIndex = Math.max(0, Math.min(keepSeasonIndex, seasons.length - 1));
        else seasonIndex = pref >= 0 ? pref : Math.max(0, deckSeason);
        renderSeasons();
        if (!seasons[seasonIndex]) {
          greekGen++;
          paintGreek([]);
        }
        if (seasons[seasonIndex]) {
          const focus = fromPlayer
            ? (onTop || place >= 0 ? { key: fromPlayer.key, next: fromPlayer.finished } : null)
            : (place >= 0 || onTop ? { key: keepEp, index: keepIndex } : null);
          const landed = await loadEpisodes(seasons[seasonIndex], focus);
          if (!alive || gen !== viewGen) return;
          // Top rated is not a season: finishing the last real season stays there.
          if (landed === 'past-end' && seasons[seasonIndex + 1] && seasons[seasonIndex + 1].ratingKey) {
            seasonIndex++;
            renderSeasons();
            await loadEpisodes(seasons[seasonIndex]);
          }
        }
      }
      if (!alive || gen !== viewGen) return;
      resolvingFirstEpisode = false;
      renderButtons();
      if (autoStart === 'pending') {
        autoStart = 'opening';
        const t = target();
        const opened = t && await play(t, t.viewOffset || 0);
        autoStart = '';
        if (opened) return;
        // The player may fail to open or be canceled. Populate the card if
        // this title remains visible, including after a Back during loading.
        if (!alive || gen !== viewGen) return;
      }
      if (shownNow) prepareChoice(true).catch(e => error('play options failed', e));
    } catch (e) {
      if (!alive || gen !== viewGen) return;
      autoStart = '';
      if (shownNow) art.set(session.server, item);
      if (resolvingFirstEpisode) {
        resolvingFirstEpisode = false;
        renderButtons();
      }
      error('detail load failed', e);
      setText(summary, 'Couldn\'t load details.');
    }
  }

  function openInfo() {
    router.open(() => import('./info.js').then(m => () => m.InfoScreen(item)));
  }

  async function toggleWatched() {
    const server = session.server;
    const watched = isShowLike() ? item.viewedLeafCount >= item.leafCount : !!item.viewCount;
    try {
      if (watched) await server.unscrobble(item.ratingKey);
      else await server.scrobble(item.ratingKey);
      server.invalidate();
      await load();
    } catch (e) {
      error('toggle watched failed', e);
    }
  }

  const api = {
    el,
    name: 'detail',
    crumb: initial.title || initial.name || '',
    wantsHold() {
      if (picker.isOpen) return false;
      if (zone === 'episodes' && episodes && libraryItem(episodes.current())) return true;
      if (zone === 'seasons' && seasons[seasonIndex] && seasons[seasonIndex].ratingKey) return true;
      return false;
    },
    onShow(screen) {
      shownNow = true;
      crumb.set(screen && screen.from);
      playTheme();
      // Back from the player: refresh resume points and watched state.
      if (shown) {
        art.showBackdrop(session.server, item);
        session.server.invalidate();
        load();
      } else art.set(session.server, item);
      shown = true;
    },
    onKey(action) {
      if (picker.isOpen) return picker.onKey(action);
      if (action === 'hold') {
        if (zone === 'seasons') openSeasonMenu();
        else openEpisodeMenu();
        return true;
      }
      if ((action === 'play' || action === 'playpause') && zone === 'extras') { extrasRow.row.select(); return true; }
      if ((action === 'play' || action === 'playpause') && zone === 'collection') {
        const c = coll.row.current();
        if (c && !c.lookup) playItem(c);
        return true;
      }
      if (action === 'play' || action === 'playpause') {
        const t = zone === 'episodes' ? episodes.current() : target();
        if (t) play(t, t.viewOffset || 0);
        return true;
      }
      if (zone === 'buttons') {
        if (action === 'left') { buttonIndex = Math.max(0, buttonIndex - 1); renderFocus(); return true; }
        if (action === 'right') {
          if (buttonIndex < buttons.length - 1) buttonIndex++;
          else if (firstCardRow() >= 0) { zone = 'card'; cardIndex = firstCardRow(); }
          renderFocus();
          return true;
        }
        if (action === 'down') { intoBody(); return true; }
        if (action === 'up') return true;
        if (action === 'enter' && buttons[buttonIndex]) { buttons[buttonIndex].run(); return true; }
        if (action === 'info') { openInfo(); return true; }
      } else if (zone === 'card') {
        if (action === 'left' || (action === 'back' && cardOpen)) {
          if (action === 'back' && cardOpen) { cardOpen = false; renderCard(); return true; }
          zone = 'buttons'; buttonIndex = buttons.length - 1; renderFocus(); return true;
        }
        if (action === 'up' || action === 'down') {
          const next = stepCard(action === 'down' ? 1 : -1);
          if (next >= 0) { cardIndex = next; renderFocus(); }
          else if (action === 'down') intoBody();
          return true;
        }
        if (action === 'enter' && cardRows[cardIndex] && cardRows[cardIndex].open) { cardRows[cardIndex].open(); return true; }
        if (action === 'right') return true;
        if (action === 'info') { openInfo(); return true; }
      } else if (zone === 'seasons') {
        if (action === 'up' || action === 'down') { moveSeason(action === 'down' ? 1 : -1); return true; }
        if (action === 'right' || action === 'enter') { seasonRight(); return true; }
        if (action === 'left') return true;
      } else if (zone === 'episodes') {
        if (action === 'up' || action === 'down') {
          const dir = action === 'down' ? 1 : -1;
          if (episodes.moveEpisode(dir)) showEpisode(episodes.current());
          else if (dir < 0) { zone = opener; renderFocus(); }
          else stepBody(1);
          return true;
        }
        if (action === 'left') { zone = 'seasons'; renderFocus(); return true; }
        if (action === 'right') return true;
        if (action === 'enter') {
          const ep = episodes.current();
          if (ep) play(ep, ep.viewOffset || 0);
          return true;
        }
        if (action === 'info') {
          const ep = episodes.current();
          if (ep) router.push(DetailScreen(ep));
          return true;
        }
      } else {
        // collection, cast, extras: horizontal rows
        const r = zone === 'collection' ? coll : zone === 'cast' ? cast : extrasRow;
        if (action === 'up') { stepBody(-1); return true; }
        if (action === 'down') { stepBody(1); return true; }
        if (action === 'left') { r.row.move(-1); return true; }
        if (action === 'right') { r.row.move(1); return true; }
        if (action === 'enter') { r.row.select(); return true; }
      }
      return false;
    },
    onHide() {
      shownNow = false;
      art.clear();
      clearTimeout(epTimer);
      themeMusic.stopSoon();
      cancelSubtitleSearch('hide');
    },
    destroy() {
      alive = false; viewGen++;
      clearTimeout(epTimer); clearTimeout(seasonTimer);
      stopClock(); art.clear();
      themeMusic.stopSoon(); cancelSubtitleSearch('hide');
    },
  };

  if (item.title) renderHeader();
  renderButtons();
  load();
  return api;
}
