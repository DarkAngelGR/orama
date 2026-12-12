// Detail page for a movie, show, season (opens its show) or episode.
import { h, setText, setTransform, toggleClass, show } from '../util/dom.js';
import { useAmbience, HeroArt } from '../ui/backdrop.js';
import { Row } from '../ui/row.js';
import { Picker } from '../ui/picker.js';
import { session } from '../session.js';
import { metaParts, episodeLabel, episodeStatus, detailEyebrow, playLabel, leftLine } from '../util/format.js';
import { byRating, ratingLabel } from '../util/rated.js';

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
import { subtitleForcesConversion, remapStream } from '../player/decide.js';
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
import { libraryItem, openTitleMenu } from '../ui/tilemenu.js';
import * as lang from '../util/lang.js';

const PAGE_X = 120; // hero text inset; rows use the same inset inside a full-bleed wrap

export function DetailScreen(initial, { autoplay = false } = {}) {
  const el = h('div', 'screen detail');
  const ambience = useAmbience(initial.UltraBlurColors);
  const art = new HeroArt(el, 'hero-art detail-art');
  const body = h('div', 'detail-body', el);
  const eyebrow = h('div', 'detail-eyebrow', body);
  const logo = h('img', 'detail-logo', body);
  const title = h('h1', 'detail-title', body);
  const sub = h('div', 'detail-sub', body);
  const meta = h('div', 'detail-meta', body);
  const summary = h('p', 'detail-summary', body);
  const credits = h('div', 'detail-credits', body);
  const buttonsEl = h('div', 'detail-buttons', body);
  const optionsEl = h('div', 'detail-options', body);
  const progWrap = h('div', 'detail-progress', body);
  const progFill = h('i', '', h('div', 'detail-progress-bar', progWrap));
  const progText = h('div', 'detail-progress-text', progWrap);
  const seasonsEl = h('div', 'detail-seasons', body);
  const seasonsTrack = h('div', 'detail-seasons-track', seasonsEl);
  const episodesWrap = h('div', 'detail-episodes', body);
  // Cast with photos; placed under the play options for movies, under the
  // episodes for shows.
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
  optionsEl.style.display = 'none';

  let item = initial;
  let buttons = [];
  let buttonIndex = 0;
  let options = [];
  let optionIndex = 0;
  let seasons = [];
  let seasonIndex = 0;
  let loadedOnce = false;   // load() ran before: a reload keeps your place
  let episodes = null;
  let zone = 'buttons';
  let alive = true;
  let viewGen = 0;   // reloads; a late reply must not paint the old page
  let epDone = 0;    // the epGen whose list is showing
  let epGen = 0;     // season changes; a late episode list must not replace the current season
  let shown = false;
  let shownNow = true;   // on top (not behind the player or another page)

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

  function renderHeader() {
    const server = session.server;
    toggleClass(el, 'show-like', isShowLike());
    setText(eyebrow, detailEyebrow(item));
    setText(title, item.type === 'episode' ? item.grandparentTitle : item.title);
    showLogo(logo, title, item, p => server.image(p, 720, 240, { format: 'png' }));
    setText(sub, item.type === 'episode' ? episodeLabel(item) + '   ' + item.title : (item.tagline || ''));
    paintMeta();
    const people = (item.Director || []).slice(0, 1).map(d => 'Directed by ' + d.tag)
      .concat((item.Role || []).length ? ['Starring ' + item.Role.slice(0, 3).map(r => r.tag).join(', ')] : []);
    setText(credits, people.join(' · '));
    setText(summary, item.summary || '');
    ambience.set(item.UltraBlurColors);
    const artPath = item.type === 'episode' ? (item.grandparentArt || item.art) : item.art;
    art.set(server.image(artPath, 1920, 1080));
  }

  function paintMeta() {
    meta.innerHTML = '';
    const parts = metaParts(item).filter(p => !(item.type === 'show' && / seasons?$/.test(p.text)));
    if (item.type === 'show' && item.leafCount) {
      const at = parts.findIndex(p => p.chip);
      const bit = { text: item.leafCount + (item.leafCount === 1 ? ' episode' : ' episodes'), chip: false };
      parts.splice(at < 0 ? parts.length : at, 0, bit);
    }
    parts.forEach(p => {
      const s = h('span', p.chip ? 'chip' : 'meta-bit', meta);
      s.textContent = p.text;
    });
  }

  function target() {
    // What Play acts on: the item itself, or for a show the next episode.
    // Top rated is sorted for browsing. Play still follows season and episode order.
    if (!isShowLike()) return item;
    if (item.onDeck) return item.onDeck;
    if (!episodes) return null;
    let eps = episodes.items;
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
    if (t) playItem(t, playOpts(t, offset));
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
    const ep = episodes && episodes.row.current();
    if (!libraryItem(ep)) return;
    openTitleMenu(picker, ep, { kids: kidsOn() }, {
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

  function renderButtons() {
    // Buttons can appear late (Trailer, availability): stay on the same button, not index.
    const keep = buttons[buttonIndex] && buttons[buttonIndex].el.textContent;
    buttonsEl.innerHTML = '';
    buttons = [];
    const t = target();
    const add = (icon, label, run, cls) => {
      const b = h('div', 'btn' + (cls || ''), buttonsEl);
      b.innerHTML = icon;
      h('span', '', b).textContent = label;
      buttons.push({ el: b, run });
    };
    if (t) {
      add(icons.play, playLabel(t, isShowLike()), () => play(t, t.viewOffset || 0));
      if (t.viewOffset) add(icons.restart, 'From the start', () => play(t, 0));
    }
    if (isShowLike()) add(icons.shuffle, 'Shuffle', () => { shuffleShow(); });
    if (trailer) add(icons.film, 'Trailer', () => playItem(trailer, { offset: 0 }));
    const more = h('div', 'btn icon', buttonsEl);
    setText(more, '⋯');
    buttons.push({ el: more, run: openMore });
    const kept = keep ? buttons.findIndex(b => b.el.textContent === keep) : -1;
    if (kept >= 0) buttonIndex = kept;
    buttonIndex = Math.min(buttonIndex, Math.max(0, buttons.length - 1));
    const left = !isShowLike() && leftLine(t);
    show(progWrap, !!left);
    if (left) {
      const p = Math.min(1, t.viewOffset / t.duration);
      setTransform(progFill, 'scaleX(' + p.toFixed(3) + ')');
      setText(progText, left);
    }
    renderFocus();
    // Play moved to another title (a season change): Audio and Subtitles must
    // follow it, never edit the previous episode's file.
    const want = t && t.ratingKey || null;
    const have = choice ? choice.key : choiceWant;
    if (loadedOnce && want !== have) {
      if (choice) {
        cancelSubtitleSearch('replaced');
        if (trackPickerOpen()) picker.close();
        choice = null;
        renderOptions();
      }
      prepareChoice().catch(e => error('play options failed', e));
    }
  }

  // Less-used actions stay reachable from ⋯. Hold OK on a season or episode
  // still opens that item's own menu.
  function openMore() {
    const rows = [];
    const watched = isShowLike() ? item.viewedLeafCount >= item.leafCount : !!item.viewCount;
    rows.push({ label: watched ? 'Mark unwatched' : 'Mark watched', value: 'watched' });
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
      rows.push({ label: 'Delete', value: 'delete' });
    }
    picker.open('More', rows, v => {
      if (v === 'watched') toggleWatched();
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

  async function prepareChoice() {
    const t = target();
    if (!t || !t.ratingKey || (t.type !== 'movie' && t.type !== 'episode')) {
      choice = null;
      choiceWant = null;
      choiceReq++;   // nothing to prepare: a request still loading is stale
      renderOptions();
      return;
    }
    if (choice && choice.key === t.ratingKey) { renderOptions(); return; }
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
    if (!currentPart()) { choice = null; renderOptions(); return; }
    resetStreams();
    renderOptions();
  }

  function renderOptions() {
    optionsEl.innerHTML = '';
    options = [];
    if (!choice) {
      optionsEl.style.display = 'none';
      if (zone === 'options') zone = 'buttons';
      renderFocus();
      return;
    }
    optionsEl.style.display = '';
    const media = currentMedia();
    const part = currentPart();
    const multiVersion = (choice.full.Media || []).length > 1;
    const q = effectiveQuality(quality, media);
    const add = (icon, name, value, open) => {
      const o = h('div', 'opt', optionsEl);
      o.innerHTML = icon;
      h('span', 'opt-name', o).textContent = name;
      h('span', 'opt-value', o).textContent = value;
      options.push({ el: o, open, name });
    };
    if (multiVersion) {
      add(icons.versions, 'Version', versionTitle(media) + '  (' + (choice.mediaIndex + 1) + ' of ' + choice.full.Media.length + ')', pickVersion);
    }
    add(icons.quality, 'Quality', q.kbps ? q.label : 'Original', pickQuality);
    const audios = streamsOf(part, 2);
    if (audios.length > 1) {
      const a = audios.find(s => s.id === choice.audioId);
      add(icons.audio, 'Audio', a ? audioLabel(a) : '—', pickAudio);
    }
    const texts = streamsOf(part, 3);
    if (part) {
      const s = chosenSub(part);
      add(icons.subtitles, 'Subtitles', s ? subtitleLabel(s) : 'Off', pickSubtitles);
    }
    optionIndex = Math.max(0, Math.min(optionIndex, options.length - 1));
    renderFocus();
  }

  function focusOption(name) {
    const i = options.findIndex(o => o.name === name);
    if (i < 0) return;
    zone = 'options';
    optionIndex = i;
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
      renderOptions();
    });
  }

  // Original, or converted down to a cap.
  function pickQuality() {
    const media = currentMedia();
    const cur = effectiveQuality(quality, media);
    const opts = qualitiesFor(media).map(x => ({ label: x.label, on: cur.id === x.id, value: x.id }));
    picker.open('Quality', opts, id => { quality = id; renderOptions(); });
  }

  function pickAudio() {
    const opts = streamsOf(currentPart(), 2).map(s => ({ label: audioLabel(s), on: s.id === choice.audioId, value: s.id }));
    const c = choice;
    trackPickerOpts = opts;
    picker.open('Audio', opts, id => {
      if (choice !== c) return;   // Play moved to another title meanwhile
      cancelSubtitleSearch('replaced');
      choice.audioId = id; saveStreams(); rememberPick(); renderOptions();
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

  function pickSubtitles() {
    const opts = [{ label: 'Off', on: choice.subId === SUBTITLE_OFF, value: SUBTITLE_OFF }]
      .concat(streamsOf(currentPart(), 3).map(s => ({
        label: subtitleLabel(s) + (subConverts(s) ? ' · converts' : ''),
        on: s.id === choice.subId, value: s.id,
      })));
    if (watchlist.baseUrl() && (choice.full.type === 'movie' || choice.full.type === 'episode')) {
      opts.push({ label: 'Find more subtitles (Bazarr)…', value: 'bazarr' });
    }
    opts.push({ label: 'Search subtitles…', value: 'search' });
    const c = choice;
    trackPickerOpts = opts;
    picker.open('Subtitles', opts, id => {
      if (choice !== c) return;   // Play moved to another title meanwhile
      if (id === 'bazarr') { findSubtitles(); return; }
      if (id === 'search') { searchServerSubtitles(); return; }
      cancelSubtitleSearch('replaced');
      choice.subId = id; saveStreams(); rememberPick(); renderOptions();
    });
  }

  function searchServerSubtitles() {
    const t = choice && choice.full;
    if (!t) return;
    const part = currentPart();
    const audios = streamsOf(part, 2);
    const audio = audios.find(a => a.id === choice.audioId) || audios[0];
    const media = currentMedia();
    openSubtitleSearch({
      picker, server: session.server, item: t, mediaId: media && media.id,
      audioLang: lang.ofStream(audio),
      alive: () => alive && !!choice && choice.full && choice.full.ratingKey === t.ratingKey,
      onCancel() { focusOption('Subtitles'); },
      onAdded(found) {
        const idx = (found.item.Media || []).findIndex(m => media && String(m.id) === String(media.id));
        if (idx >= 0) choice.mediaIndex = idx;
        fullCache.set(t.ratingKey, found.item);
        choice.full = found.item;
        const freshAudios = streamsOf(currentPart(), 2);
        const kept = remapStream(freshAudios, audio, { jellyfin: !!found.item.jellyfin });
        choice.audioId = (kept || freshAudios[0] || {}).id;
        choice.subId = found.stream.id;
        saveStreams();
        rememberPick();
        renderOptions();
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
        label: x.score + '%  ·  ' + langName(x.language) + (x.hi ? ' (HI)' : '') + (x.forced ? ' (forced)' : '') +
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
          renderOptions();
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

  function renderSeasons() {
    seasonsTrack.innerHTML = '';
    seasons.forEach(s => {
      s.el = h('div', 'pill', seasonsTrack);
      s.el.textContent = s.topRated ? '★ ' + s.title : s.title;
    });
    seasonsOffset = -1;
    renderFocus();
  }

  // Slide the season strip so the current season is always on screen, with
  // a pill or two of context on the left. Layout is read only here.
  let seasonsOffset = -1;
  function scrollSeasons() {
    const cur = seasons[seasonIndex];
    if (!cur || !cur.el) return;
    const viewW = seasonsEl.offsetWidth;
    const trackW = seasonsTrack.scrollWidth;
    if (!viewW) return; // not laid out yet (screen hidden)
    const left = cur.el.offsetLeft;
    const right = left + cur.el.offsetWidth;
    let next = seasonsOffset < 0 ? 0 : seasonsOffset;
    const pad = 240;
    if (right > next + viewW - pad) next = right - viewW + pad;
    if (left < next + pad) next = left - pad;
    next = Math.max(0, Math.min(next, Math.max(0, trackW - viewW)));
    if (next === seasonsOffset) return;
    seasonsOffset = next;
    setTransform(seasonsTrack, 'translate3d(' + (-next) + 'px,0,0)');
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
    if (collWrap.parentNode !== body) body.insertBefore(collWrap, castWrap.parentNode === body ? castWrap : seasonsEl);
    const onSelect = it => {
      if (!it.lookup) { openItem(it); return; }
      openCatalogLookup(it.lookup).catch(e => error('catalog lookup failed', e));
    };
    if (!coll) {
      const row = new Row({ title: c.title || 'Collection', kind: 'poster', caption: true, inset: PAGE_X, items, onSelect });
      collWrap.appendChild(row.el);
      collWrap.style.height = row.height + 'px';
      coll = { row, items };
    } else {
      coll.items = items;
      coll.row.setItems(items);
    }
  }

  function renderCast() {
    const roles = (item.Role || []).filter(r => r.tag).slice(0, 30);
    if (!roles.length) {
      if (castWrap.parentNode) castWrap.parentNode.removeChild(castWrap);
      cast = null;
      if (zone === 'cast') { zone = 'buttons'; renderFocus(); }
      return;
    }
    const people = roles.map((r, i) => ({
      ratingKey: 'person-' + (r.id || i), type: 'person', title: r.tag, role: r.role || '',
      thumb: r.thumb || '', filter: r.filter || (r.id ? 'actor=' + r.id : ''), id: r.id,
    }));
    // Movies: right after the options. Shows: after the episodes.
    const before = isShowLike() ? null : seasonsEl;
    if (castWrap.parentNode !== body || (before && castWrap.nextSibling !== before)) body.insertBefore(castWrap, before);
    if (!cast) {
      const row = new Row({ title: 'Cast', kind: 'person', caption: true, inset: PAGE_X, items: people, onSelect: p => openPerson(p) });
      row.el.classList.add('row-person');
      castWrap.appendChild(row.el);
      castWrap.style.height = row.height + 'px'; // rows are absolutely positioned
      cast = { row, items: people };
    } else {
      cast.items = people;
      cast.row.setItems(people);
    }
  }

  function renderFocus() {
    // An episodes row that came back empty (kids filter, emptied season) can't hold focus.
    if (zone === 'episodes' && !(episodes && episodes.items && episodes.items.length)) zone = seasons.length > 1 ? 'seasons' : 'buttons';
    // A row the server dropped on refresh can't hold focus either.
    if (zone === 'cast' && !cast || zone === 'collection' && !coll || zone === 'extras' && !extrasRow) zone = 'buttons';
    buttons.forEach((b, i) => toggleClass(b.el, 'focus', zone === 'buttons' && i === buttonIndex));
    options.forEach((o, i) => toggleClass(o.el, 'focus', zone === 'options' && i === optionIndex));
    seasons.forEach((s, i) => {
      toggleClass(s.el, 'focus', zone === 'seasons' && i === seasonIndex);
      toggleClass(s.el, 'current', i === seasonIndex);
    });
    scrollSeasons();
    if (episodes) episodes.row.setActive(zone === 'episodes');
    if (cast) cast.row.setActive(zone === 'cast');
    if (coll) coll.row.setActive(zone === 'collection');
    if (extrasRow) extrasRow.row.setActive(zone === 'extras');
    // One layout read per focus change, only for the zone that has to move.
    let shift = 0;
    if (zone === 'seasons' || zone === 'episodes') shift = Math.max(0, episodesWrap.offsetTop - 620);
    else if (zone === 'cast') shift = Math.max(0, castWrap.offsetTop - 430);
    else if (zone === 'collection') shift = Math.max(0, collWrap.offsetTop - 330);
    else if (zone === 'extras') shift = Math.max(0, extrasWrap.offsetTop - 330);
    setTransform(body, shift ? 'translateY(' + (-shift) + 'px)' : 'translateY(0)');
    toggleClass(el, 'shifted', shift > 40);
  }

  // Description of the highlighted episode, under the row. Season listings
  // normally include it; if not, fetch that one episode (after a short pause,
  // so holding Right doesn't fire a request per episode).
  const epFull = new Map();
  let epTimer = 0;
  // One line on the focused still: "34m left · A storm traps the team…".
  function paintEpisodeLine(ep, summary) {
    const sub = episodesWrap.querySelector('.tile.cur .tile-sub');
    if (!sub || !ep) return;
    const status = episodeStatus(ep);
    const star = ep.showRating ? ratingLabel(ep) : '';
    const head = [star, status].filter(Boolean).join(' · ');
    const line = String(summary || '').replace(/\s+/g, ' ').trim();
    setText(sub, line ? (head ? head + ' · ' + line : line) : head);
  }

  function showEpisode(ep) {
    clearTimeout(epTimer);
    if (!ep) return;
    const text = ep.summary || (epFull.get(ep.ratingKey) || {}).summary || '';
    paintEpisodeLine(ep, text);
    if (text || epFull.has(ep.ratingKey)) return;
    epTimer = setTimeout(() => {
      session.server.metadata(ep.ratingKey).then(full => {
        epFull.set(ep.ratingKey, full || {});
        if (alive && episodes && episodes.row.current() === ep) paintEpisodeLine(ep, (full && full.summary) || '');
      }, () => epFull.set(ep.ratingKey, {}));
    }, 350);
  }

  // focus: { key, next } lands on that episode (or the one after it); without
  // it, on the first unwatched one. Top rated lands on the first item.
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
        // The old season's episodes must not sit under the new season's pill.
        if (episodes) { episodes.items = []; episodes.row.setItems([]); }
        renderButtons();   // Play must not keep the previous season's episode
        renderFocus();   // focus leaves the emptied row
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
    if (!episodes) {
      const row = new Row({
        kind: 'episode', caption: true, inset: PAGE_X, items: eps,
        onFocus: ep => showEpisode(ep),
        onSelect: ep => play(ep, ep.viewOffset || 0),
      });
      episodesWrap.appendChild(row.el);
      episodes = { row, items: eps };
    } else {
      episodes.items = eps;
      episodes.row.setItems(eps);
    }
    const at = focus && focus.key ? eps.findIndex(k => k.ratingKey === focus.key) : -1;
    // Top rated has no following season, so finishing its last row stays put.
    if (at >= 0 && focus.next && at === eps.length - 1 && season.ratingKey) {
      episodes.row.focusIndex(at);
      renderButtons();
      return 'past-end';
    }
    if (at >= 0) {
      episodes.row.focusIndex(focus.next ? at + 1 : at);
    } else if (top) {
      episodes.row.focusIndex(0);
    } else {
      // Land on the first unwatched episode.
      const next = eps.findIndex(k => !k.viewCount || k.viewOffset);
      episodes.row.focusIndex(next >= 0 ? next : 0);
    }
    renderButtons();
    return '';
  }

  // The title's extras: the first trailer gets a button, and all of them a row.
  let trailer = null;
  async function loadTrailer() {
    if (item.type !== 'movie' && item.type !== 'show') return;
    try {
      const extras = await session.server.extras(item.ratingKey);
      if (!alive) return;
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
      if (extrasWrap.parentNode) extrasWrap.parentNode.removeChild(extrasWrap);
      extrasRow = null;
      if (zone === 'extras') { zone = 'buttons'; renderFocus(); }
      return;
    }
    if (extrasWrap.parentNode !== body) body.appendChild(extrasWrap);
    if (!extrasRow) {
      const row = new Row({ title: 'Extras', kind: 'episode', caption: true, inset: PAGE_X, items: list, onSelect: x => playItem(x) });
      extrasWrap.appendChild(row.el);
      extrasWrap.style.height = row.height + 'px';
      extrasRow = { row, items: list };
    } else {
      extrasRow.items = list;
      extrasRow.row.setItems(list);
    }
  }

  async function load() {
    const gen = ++viewGen;
    try {
      // Coming back (from the player, an episode's page…): keep your place in
      // the seasons and episodes instead of starting over at season 1.
      const reloading = loadedOnce;
      const kept = reloading ? seasons[seasonIndex] : null;
      // Top rated has no ratingKey, so remember the pill itself.
      const keepTop = !!(kept && kept.topRated);
      const keepSeason = kept && kept.ratingKey ? kept.ratingKey : null;
      const keepEp = reloading && episodes && episodes.row.current() ? episodes.row.current().ratingKey : null;
      let key = item.ratingKey;
      let preferSeason = null;
      if (item.type === 'season') { preferSeason = item.ratingKey; key = item.parentRatingKey; }
      const full = await session.server.metadata(key);
      if (!alive || gen !== viewGen || !full) return;
      item = full;
      rememberShowGenres(full);   // anime? decides the default audio/subtitles
      // Fresh metadata carries the server's current track selection (which
      // the player may have changed), so rebuild the choices from it.
      // The old options (and a picker editing them) can't outlive the old choice.
      if (trackPickerOpen()) picker.close();
      choice = null;
      choiceWant = null;   // an older load's options are stale too
      choiceReq++;
      renderOptions();
      fullCache.clear();
      renderHeader();
      renderCast();
      renderCollection();
      loadTrailer();
      playTheme();
      loadedOnce = true;
      if (isShowLike()) {
        const nextSeasons = (await session.server.children(item.ratingKey)).filter(s => s.type === 'season');
        if (!alive || gen !== viewGen) return;
        seasons = nextSeasons.length
          ? nextSeasons.concat({ title: 'Top rated', topRated: true })
          : nextSeasons;
        const deckSeason = item.onDeck ? seasons.findIndex(s => s.ratingKey === item.onDeck.parentRatingKey) : -1;
        const pref = preferSeason ? seasons.findIndex(s => s.ratingKey === preferSeason) : -1;
        // Back from playing an episode of this show: that episode (or the next
        // one, if you finished it). Otherwise where you were.
        const lp = session.lastPlayed;
        const fromPlayer = reloading && lp && String(lp.show) === String(item.ratingKey) ? lp : null;
        if (fromPlayer) session.lastPlayed = null;
        const placeSeason = fromPlayer ? fromPlayer.season : keepSeason;
        const place = placeSeason ? seasons.findIndex(s => s.ratingKey === placeSeason) : -1;
        const topAt = seasons.findIndex(s => s.topRated);
        // Top rated has no ratingKey. Stay on it across reloads, including the player.
        const onTop = keepTop && topAt >= 0;
        if (onTop) seasonIndex = topAt;
        else seasonIndex = place >= 0 ? place : pref >= 0 ? pref : (deckSeason >= 0 ? deckSeason : 0);
        renderSeasons();
        if (seasons[seasonIndex]) {
          const focus = fromPlayer
            ? (onTop || place >= 0 ? { key: fromPlayer.key, next: fromPlayer.finished } : null)
            : (place >= 0 || onTop ? { key: keepEp } : null);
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
      renderButtons();
      if (autoplay) {
        autoplay = false;
        const t = target();
        if (t) play(t, t.viewOffset || 0);
        return;
      }
      prepareChoice().catch(e => error('play options failed', e));
    } catch (e) {
      if (!alive || gen !== viewGen) return;
      error('detail load failed', e);
      setText(summary, 'Couldn\'t load details.');
    }
  }

  function openInfo() {
    router.pushAsync(() => import('./info.js').then(m => m.InfoScreen(item)));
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

  if (item.title) renderHeader();
  renderButtons();
  load();

  function moveZone(dir) {
    const order = ['buttons'];
    if (options.length) order.push('options');
    if (seasons.length > 1) order.push('seasons');
    if (episodes && episodes.items && episodes.items.length) order.push('episodes');
    if (coll) order.push('collection');
    if (cast) order.push('cast');
    if (extrasRow) order.push('extras');
    // The season just changed and its episodes aren't in: the row still shows the old ones.
    if (zone === 'seasons' && dir > 0 && epDone !== epGen) return;
    const i = order.indexOf(zone) + dir;
    if (i < 0 || i >= order.length) return;
    zone = order[i];
    renderFocus();
  }

  return {
    el,
    name: 'detail',
    wantsHold() {
      if (picker.isOpen) return false;
      if (zone === 'episodes' && episodes && libraryItem(episodes.row.current())) return true;
      if (zone === 'seasons' && seasons[seasonIndex] && seasons[seasonIndex].ratingKey) return true;
      return false;
    },
    onShow() {
      shownNow = true;
      playTheme();
      ambience.restore();
      // Back from the player: refresh resume points and watched state.
      if (shown) {
        session.server.invalidate();
        load();
      }
      shown = true;
    },
    onKey(action) {
      if (picker.isOpen) return picker.onKey(action);
      if (action === 'hold') {
        if (zone === 'seasons') openSeasonMenu();
        else openEpisodeMenu();
        return true;
      }
      if (action === 'up') { moveZone(-1); return true; }
      if (action === 'down') { moveZone(1); return true; }
      if ((action === 'play' || action === 'playpause') && zone === 'extras') { extrasRow.row.select(); return true; }
      if ((action === 'play' || action === 'playpause') && zone === 'collection') {
        const c = coll.row.current();
        if (c && !c.lookup) playItem(c);
        return true;
      }
      if (action === 'play' || action === 'playpause') {
        const t = zone === 'episodes' ? episodes.row.current() : target();
        if (t) play(t, t.viewOffset || 0);
        return true;
      }
      if (zone === 'buttons') {
        if (action === 'left') { buttonIndex = Math.max(0, buttonIndex - 1); renderFocus(); return true; }
        if (action === 'right') { buttonIndex = Math.min(buttons.length - 1, buttonIndex + 1); renderFocus(); return true; }
        if (action === 'enter' && buttons[buttonIndex]) { buttons[buttonIndex].run(); return true; }
        if (action === 'info') { openInfo(); return true; }
      } else if (zone === 'options') {
        if (action === 'left') { optionIndex = Math.max(0, optionIndex - 1); renderFocus(); return true; }
        if (action === 'right') { optionIndex = Math.min(options.length - 1, optionIndex + 1); renderFocus(); return true; }
        if (action === 'enter' && options[optionIndex]) { options[optionIndex].open(); return true; }
      } else if (zone === 'seasons') {
        if (action === 'left' || action === 'right') {
          const next = seasonIndex + (action === 'right' ? 1 : -1);
          if (next >= 0 && next < seasons.length) {
            seasonIndex = next;
            renderButtons();
            loadEpisodes(seasons[seasonIndex]).catch(e => error('episodes failed', e));
          }
          return true;
        }
        if (action === 'enter') { moveZone(1); return true; }
      } else if (zone === 'collection') {
        if (action === 'left') { coll.row.move(-1); return true; }
        if (action === 'right') { coll.row.move(1); return true; }
        if (action === 'enter') { coll.row.select(); return true; }
      } else if (zone === 'extras') {
        if (action === 'left') { extrasRow.row.move(-1); return true; }
        if (action === 'right') { extrasRow.row.move(1); return true; }
        if (action === 'enter' || action === 'play' || action === 'playpause') { extrasRow.row.select(); return true; }
      } else if (zone === 'cast') {
        if (action === 'left') { cast.row.move(-1); return true; }
        if (action === 'right') { cast.row.move(1); return true; }
        if (action === 'enter') { cast.row.select(); return true; }
      } else if (zone === 'episodes') {
        if (action === 'left') { episodes.row.move(-1); return true; }
        if (action === 'right') { episodes.row.move(1); return true; }
        if (action === 'enter') { episodes.row.select(); return true; }
        if (action === 'info') {
          const ep = episodes.row.current();
          if (ep) router.push(DetailScreen(ep));
          return true;
        }
      }
      if (action === 'back' && zone !== 'buttons') { zone = 'buttons'; renderFocus(); return true; }
      return false;
    },
    onHide() { shownNow = false; themeMusic.stopSoon(); cancelSubtitleSearch('hide'); },
    destroy() { alive = false; viewGen++; clearTimeout(epTimer); themeMusic.stopSoon(); cancelSubtitleSearch('hide'); },
  };
}
