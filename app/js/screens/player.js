// Playback. Direct play whenever the TV can decode the file (hardware, zero
// server load); otherwise ask Plex for HLS with the video passed through and
// only the audio/container converted. Seeking previews locally and only
// commits once the user stops pressing, because AVPlay seeks are slow.
import { DEV } from '../config.js';
import { h, setText, setTransform, toggleClass } from '../util/dom.js';
import { createPlayer } from '../platform/player.js';
import { setScreenSaver, supports4K } from '../platform/tizen.js';
import { session } from '../session.js';
import { playbackBlocked, filterItems } from '../util/kids.js';
import { pickRandom, shufflePool } from '../util/pick.js';
import { clock, episodeLabel, uuid } from '../util/format.js';
import * as icons from '../ui/icons.js';
import { showLogo } from '../ui/logo.js';
import * as router from '../router.js';
import { log, warn, error } from '../util/log.js';
import { request } from '../plex/client.js';
import { TogetherLink } from '../plex/together.js';
import * as notifications from '../plex/notifications.js';
import * as downloads from '../plex/downloads.js';
import { parseSubtitles, CueTrack, cleanCue, NO_CUE } from '../player/subtitles.js';
import {
  streamsOf, audioLabel, subtitleLabel, qualitiesFor, qualityById, effectiveQuality, defaultQuality, forceDirect,
  directRefused, rememberDirectRefused, versionTitle, versionRows, rememberedVersion, rememberVersion, dvWithoutFallback,
} from '../player/options.js';
import { parseBif, bifIndex, bifPicture } from '../player/bif.js';
import { chaptersFrom, chapterMarks, chapterIndex } from '../player/chapters.js';
import { subOffset, setSubOffset, offsetLabel } from '../player/subprefs.js';
import * as lang from '../util/lang.js';
import { pickTracks, rememberShowTracks, showKeyOf, learnShowGenres, SUBTITLE_OFF, plexSubtitleId } from '../player/tracks.js';
import {
  isEmbeddedText, isSidecarText, audioDirectOk, playbackMode, resumeAt, openIsStale,
  nextSeekCount, seekStepMs, clampSeek, markerAt, isFinalCredits, skipTarget,
  chosenMedia, preloadedUsable, matchTextTrack, replacementSub, nextSubtitle, togetherNeedsSeek,
  subtitleForcesConversion, burnSubtitleId, hlsSessionKeeps, hlsCueBase, remapStream,
} from '../player/decide.js';
import { Picker } from '../ui/picker.js';
import { openSubtitleSearch, cancelSubtitleSearch } from '../ui/subsearch.js';
import { activeTasteKey, fetchAfterCompletion, prepareRecommendations } from '../plex/recommendations.js';
import { recordCompletion } from '../util/taste.js';
import { openItem } from '../nav.js';
import { playDone } from '../util/perf.js';
import {
  sleepChoices, sleepMode, setSleep, clearSleep, sleepDue, sleepAtEnd,
  noteActivity, noteAutoplay, shouldAskStillWatching, resetAutoplay,
  STILL_WAIT_MS, SLEEP_COUNTDOWN_S,
} from '../player/sleep.js';

const OSD_HIDE_MS = 4000;
const TIMELINE_MS = 10000;
const TOAST_MS = 1800;
const SUB_OFFSET_STEP = 250;
const SUB_OFFSET_MAX = 10000;
const THUMBS_AFTER_MS = 3000;   // fetch seek previews once playback has settled
const THUMB_W = 320;
const OSD_BAR_X = 96;    // .osd-bar left
const OSD_BAR_W = 1728;  // .osd-bar width; the knob, ticks and preview share it
const OPTION_ROW_H = 58;
const OPTION_DETAIL_ROW_H = 74;
const OPTION_ROW_GAP = 4;
const OPTION_LIST_MAX_H = 6 * (OPTION_ROW_H + OPTION_ROW_GAP) - OPTION_ROW_GAP;

// Language of a stream, for carrying the user's track choice to the next episode.
function langOf(s) {
  return lang.ofStream(s);
}

// Options picked on the detail screen: quality id, which version (Media) to
// play, and audio/subtitle stream ids (SUBTITLE_OFF = off; 0 is a real stream).
// Anything left out falls back to the server's selection and the default quality.
// `langs` ({ audio, sub, subForced }) comes from the previous episode: pick
// tracks in the same languages when no explicit ids are given.
// Background feeds (library changes, download progress) rest while a video
// plays, leaving the TV to the picture. Resumed a moment after the player
// closes, so switching version or episode doesn't reconnect in between.
let resumeTimer = 0;
function background(on) {
  notifications.pause(!on);
  downloads.pause(!on);
}

export function PlayerScreen(initial, { offset = null, quality: qualityId, mediaIndex, audioStreamID, subtitleStreamID, langs, together = null, full: preloaded = null, shuffle = null } = {}) {
  const playAt = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
  let playSent = false;
  const el = h('div', 'screen player');
  const stage = h('div', 'player-stage', el);
  const subs = h('div', 'subs', el);
  const subsText = h('span', 'subs-text', subs); // inline, so the optional background hugs the text
  const signs = h('div', 'subs subs-top', el);   // translated on-screen signs (anime)
  const signsText = h('span', 'subs-text', signs);
  const spinner = h('div', 'spinner', el);
  const pauseBig = h('div', 'pause-big', el);
  pauseBig.innerHTML = icons.pause;
  const clockEl = h('div', 'pause-clock', el);   // big clock while paused, once the controls have gone

  const osd = h('div', 'osd', el);
  const osdTop = h('div', 'osd-top', osd);
  const osdLogo = h('img', 'osd-logo', osdTop);
  osdLogo.alt = '';
  const osdTitle = h('div', 'osd-title', osdTop);
  const osdSub = h('div', 'osd-sub', osdTop);
  const osdWhen = h('div', 'osd-when', osdTop);   // time of day, and when this film ends
  // How it's playing: Direct Play / Direct Stream / Transcoding, and the details.
  const osdPlay = h('div', 'osd-play', osdTop);
  const osdPlayMode = h('span', 'osd-play-mode', osdPlay);
  const osdPlayInfo = h('span', 'osd-play-info', osdPlay);
  const osdBottom = h('div', 'osd-bottom', osd);
  const bar = h('div', 'osd-bar', osdBottom);
  const barFill = h('div', 'osd-fill', bar);
  const chapLayer = h('div', 'osd-chapters', bar);
  const knob = h('div', 'osd-knob', bar);
  const seekLabel = h('div', 'osd-seek', knob);
  const thumbEl = h('div', 'osd-thumb', osdBottom);
  const thumbImg = h('img', '', thumbEl);
  thumbImg.alt = '';
  const thumbSprite = h('div', 'osd-sprite', thumbEl);   // Jellyfin: one cell of a picture sheet
  const times = h('div', 'osd-times', osdBottom);
  const tNow = h('span', 'osd-now', times);
  const tInfo = h('span', 'osd-info', times);
  const tLeft = h('span', 'osd-left', times);
  // Down from the bar lands here. Left and right still seek until then.
  const actions = h('div', 'osd-actions', osdBottom);
  // ⏮ and ⏭ flank Play/Pause for episodes, for remotes without those keys.
  const prevBtn = h('div', 'osd-pill osd-ep hidden', actions);
  prevBtn.innerHTML = icons.skipPrev;
  const ppBtn = h('div', 'osd-pill osd-ep osd-pp', actions);
  const nextBtn = h('div', 'osd-pill osd-ep hidden', actions);
  nextBtn.innerHTML = icons.skipNext;
  const audioPill = h('div', 'osd-pill', actions);
  h('span', '', audioPill).textContent = 'Audio';
  const audioB = h('b', '', audioPill);
  const subPill = h('div', 'osd-pill', actions);
  h('span', '', subPill).textContent = 'Subtitles';
  const subB = h('b', '', subPill);
  const qualPill = h('div', 'osd-pill', actions);
  const qualName = h('span', '', qualPill);
  qualName.textContent = 'Quality';
  const qualB = h('b', '', qualPill);
  const chapPill = h('div', 'osd-pill hidden', actions);   // shown once the file has chapters
  h('span', '', chapPill).textContent = 'Chapters';
  const chapB = h('b', '', chapPill);
  const morePill = h('div', 'osd-pill osd-ep osd-more', actions);
  morePill.setAttribute('aria-label', 'More options');
  morePill.textContent = '⋯';
  // Watch Together starts from the title page; a pill here could only show a message.
  const togetherPill = h('div', 'osd-pill hidden', actions);
  h('span', '', togetherPill).textContent = 'Watch together';
  const osdBtns = [prevBtn, ppBtn, nextBtn, audioPill, subPill, qualPill, chapPill, morePill, togetherPill];
  let osdCol = -1;   // -1: the bar (seek). Otherwise an index into osdBtns.
  const ppCol = osdBtns.indexOf(ppBtn);

  const skipBtn = h('div', 'skip hidden', el);
  const toastEl = h('div', 'toast', el);
  const panel = h('div', 'options-menu', el);
  panel.setAttribute('aria-hidden', 'true');
  const panelHeader = h('div', 'opts-header', panel);
  const panelIcon = h('span', 'opts-icon', panelHeader);
  panelIcon.setAttribute('aria-hidden', 'true');
  const panelHead = h('h2', 'opts-heading', panelHeader);
  const panelCount = h('span', 'opts-count', panelHeader);
  const panelClip = h('div', 'opts-list', panel);
  const panelRows = [];
  for (let i = 0; i < 7; i++) { // six rows plus a partially visible row
    const row = h('div', 'opts-row hidden', panelClip);
    const content = h('div', 'opts-content', row);
    const mark = h('div', 'opts-mark', row);
    mark.setAttribute('aria-hidden', 'true');
    h('span', 'opts-check', mark).innerHTML = icons.check;
    panelRows.push({ el: row, label: h('div', 'opts-label', content), detail: h('div', 'opts-detail', content) });
  }
  const upnext = h('div', 'upnext hidden', el);
  const guardEl = h('div', 'upnext hidden', el);
  const postplayPicker = new Picker(el);
  postplayPicker.el.classList.add('osd-postplay');
  const tasteKey = activeTasteKey();
  let postplay;
  let ended = false;
  const errorEl = h('div', 'player-error hidden', el);
  // Watch Together: who's here (top right) and the waiting room before it starts.
  const togetherEl = h('div', 'together-chip hidden', el);
  const lobbyEl = h('div', 'together-lobby hidden', el);

  let item = initial;
  let media = null;
  let mediaIdx = 0;
  let part = null;
  let quality = qualityById(qualityId || defaultQuality());
  let requestedQuality = quality.id; // carried to the next episode
  let hlsStarted = false;   // a transcode session exists on the server
  let mode = 'direct';
  let triedFallback = false;
  let triedDvDirect = false;   // a Dolby Vision conversion failed: played as it is
  let base = 0;             // HLS restarts at an offset; AVPlay time is relative to it
  let position = offset || 0;
  let duration = initial.duration || 0;
  let paused = false;
  let started = false;
  let alive = true;
  let openGen = 0;
  let audioStream = null;
  let subStream = null;
  let burnText = null; // embedded text we burn only after reading it fails
  let hlsBurnId = null; // subtitle id burned into the HLS session now playing
  let opening = false;  // an open() is in flight; openingBurn is what that URL burns
  let openingBurn = null;
  let subLoad = 0;      // bumps when the subtitle fetch is no longer the one we want
  let subAbort = null;
  let streamsPut = Promise.resolve();
  let seekTarget = null;
  let seekCount = 0;
  let lastSeekAt = 0;
  let osdTimer = 0;
  let timelineTimer = 0;
  let subTimer = 0;
  let signTimer = 0;
  let lastText = 0;
  let upnextTimer = 0;
  let guard = '';          // 'sleep' | 'still' while a countdown card is up
  let guardLeft = 0;
  let guardIndex = 0;
  let guardTimer = 0;
  let sleepClock = 0;
  let nextItem = null;
  let cueTrack = null;
  let cueTimer = 0;
  let cueFor = null;
  let subOff = 0;           // timing offset for the current external subtitle file
  let lastSub = null;       // what the green button turns back on
  let markers = [];         // intro / credits ranges from Plex
  let chapters = [];        // seek-bar ticks and the Chapters list
  let activeMarker = null;
  let toastTimer = 0;
  let failMsg = '';         // why direct play failed, remembered once the fallback plays
  let thumbs = null;        // seek previews: parsed BIF (Plex) or picture sheets (Jellyfin)
  let thumbsTimer = 0;
  let thumbIdx = -1;
  let thumbUrl = '';
  let neighbors = { prev: null, next: null }; // episodes before and after this one
  // Shuffle: the next episode is a random unwatched one from this show that
  // this session has not played yet, carried across up-next.
  let shuffleState = null;
  if (shuffle && shuffle.showKey) {
    const played = (shuffle.played || []).map(String);
    const id = String(initial.ratingKey || '');
    if (id && played.indexOf(id) < 0) played.push(id);
    shuffleState = { showKey: String(shuffle.showKey), played, rewatch: !!shuffle.rewatch };
  }
  const playSession = uuid();
  let buffering = false;
  // Watch Together (plex/together.js): { room, uri, host }.
  let link = null;
  let syncBusy = false;     // a jump to a friend's position is under way
  let pendingRemote = null; // a friend's state that arrived before we were playing
  let lobby = !!together && !(together && together.follow);   // waiting for everyone before playing
  let roster = [];
  let handoff = false;      // replacing this screen to follow the group, so don't leave it
  let following = false;
  let followTimer = 0;

  const player = createPlayer(stage, {
    onTime(ms) {
      if (!started) return;
      position = base + ms;
      if (seekTarget == null) {
        renderProgress(position);
        updateSkip(position);
      }
    },
    onBuffering(on) { buffering = on; toggleClass(spinner, 'on', on); if (link && link.report) link.report(); },
    onEnd() { finished(); },
    onError(msg) { failed(msg); },
    onSubtitle(text, ms) {
      // The TV can keep sending its default track's lines; only an embedded
      // subtitle that's actually selected should show.
      if (mode !== 'direct' || !isEmbeddedText(subStream)) return;
      // Signs and dialogue come one line at a time and each keeps its own place.
      const cue = cleanCue(text);
      if (cue.top) {
        clearTimeout(signTimer);
        setText(signsText, cue.text);
        if (ms > 0) signTimer = setTimeout(() => setText(signsText, ''), ms);
      } else {
        clearTimeout(subTimer);
        setText(subsText, cue.text);
        if (ms > 0) subTimer = setTimeout(() => setText(subsText, ''), ms);
      }
    },
  });

  function showCue(cue) {
    setText(subsText, cue.text);
    setText(signsText, cue.top);
  }

  // --- OSD --------------------------------------------------------------

  function renderProgress(ms) {
    const p = duration ? Math.max(0, Math.min(1, ms / duration)) : 0;
    setTransform(barFill, 'scaleX(' + p.toFixed(4) + ')');
    setTransform(knob, 'translateX(' + Math.round(p * OSD_BAR_W) + 'px)');
    paintReadout(ms, false);
  }

  // The labels only change about once a second, so they stay off the per-frame path.
  function paintReadout(ms, force) {
    const now = Date.now();
    if (!force && seekTarget == null && now - lastText < 900) return;
    lastText = now;
    setText(tNow, clock(ms));
    setText(tLeft, '−' + clock(Math.max(0, duration - ms)));
    const ci = chapterIndex(chapters, ms);
    const chapter = ci >= 0 ? chapters[ci].title : '';
    setText(tInfo, chapter);
    setText(chapB, clipPill(chapter));
    setText(osdWhen, timeOfDay(new Date(now)) + '  ·  Ends ' + timeOfDay(new Date(now + Math.max(0, duration - ms))));
  }

  // Ticks only. A chapter at the start sits under the bar's rounded cap.
  function renderChapterMarks() {
    chapLayer.innerHTML = '';
    chapterMarks(chapters, duration).forEach(m => {
      setTransform(h('div', 'osd-chap', chapLayer), 'translateX(' + Math.round(m.at * OSD_BAR_W) + 'px)');
    });
  }

  // Paused: dim the picture's controls in, and show the time of day (kept current).
  let clockTimer = 0;
  function timeOfDay(d) {
    let hh = d.getHours();
    const ampm = hh >= 12 ? 'PM' : 'AM';
    hh = hh % 12 || 12;
    const mm = d.getMinutes();
    return hh + ':' + (mm < 10 ? '0' : '') + mm + ' ' + ampm;
  }
  function markPaused(on) {
    toggleClass(el, 'paused', on);
    paintTransport();
    clearInterval(clockTimer);
    clockTimer = 0;
    if (!on) return;
    setText(clockEl, timeOfDay(new Date()));
    clockTimer = setInterval(() => setText(clockEl, timeOfDay(new Date())), 5000);
  }

  function showOsd(sticky) {
    if (playbackFailed() || panelPage) return;   // the error or options menu owns the screen
    toggleClass(el, 'osd-on', true);
    paintReadout(seekTarget != null ? seekTarget : position, true);
    clearTimeout(osdTimer);
    // A focused pill must not vanish while it is being used.
    if (osdCol >= 0) sticky = true;
    if (!sticky && !paused && seekTarget == null) osdTimer = setTimeout(hideOsd, OSD_HIDE_MS);
  }

  function playbackFailed() { return !errorEl.classList.contains('hidden'); }

  // The error message replaces the controls: nothing left to focus.
  function showFailure(text) {
    seekTarget = null;
    toggleClass(el, 'seeking', false);
    toggleClass(spinner, 'on', false);
    stopSubtitleFetch();
    showCue(NO_CUE);
    cancelSubtitleSearch('hide');   // its answer must not reopen a picker over the error
    closePanel(false);
    activeMarker = null;
    toggleClass(skipBtn, 'hidden', true);
    toggleClass(el, 'has-skip', false);
    hideOsd();
    errorEl.classList.remove('hidden');
    setText(errorEl, text);
  }

  function hideOsd() {
    clearTimeout(osdTimer);
    toggleClass(el, 'osd-on', false);
    if (osdCol >= 0) { osdCol = -1; paintOsdFocus(); }
  }

  function paintOsdFocus() {
    osdBtns.forEach((b, i) => toggleClass(b, 'focus', !panelPage && i === osdCol));
    toggleClass(skipBtn, 'idle', osdCol >= 0);
    paintLobbyHint();
  }

  // "Press OK to start" only while OK really starts: playback ready, no OSD button focused.
  function paintLobbyHint() {
    const lobbyHint = lobbyEl.querySelector('.together-lobby-hint');
    if (lobbyHint) toggleClass(lobbyHint, 'hidden', osdCol >= 0 || !started || !paused);
  }

  // The nearest shown button from osdCol in direction dir, or osdCol itself.
  function stepOsd(dir) {
    for (let i = osdCol + dir; i >= 0 && i < osdBtns.length; i += dir) {
      if (!osdBtns[i].classList.contains('hidden')) return i;
    }
    return osdCol;
  }

  // ⏮ shows when there is an episode before this one, ⏭ when there is one
  // after. Watching together: no ⏮; ⏭ only in SyncPlay, where the group's
  // queue may have a next item even after this show's last episode.
  function paintEpisodeBtns() {
    const ep = item.type === 'episode';
    toggleClass(prevBtn, 'hidden', !ep || !neighbors.prev || !!together);
    toggleClass(nextBtn, 'hidden', !ep || (together ? !together.syncplay : !neighbors.next));
    if (osdCol >= 0 && osdBtns[osdCol].classList.contains('hidden')) { osdCol = ppCol; paintOsdFocus(); }
  }

  function paintTransport() {
    ppBtn.innerHTML = paused ? icons.play : icons.pause;
    ppBtn.setAttribute('aria-label', paused ? 'Play' : 'Pause');
  }

  function clipPill(s) {
    s = s || '';
    return s.length > 24 ? s.slice(0, 23) + '…' : s;
  }

  function paintPills() {
    setText(audioB, clipPill(audioStream ? audioLabel(audioStream) : ''));
    toggleClass(audioPill, 'hidden', !!part && !streamsOf(part, 2).length);   // a video-only file has no Audio choice
    setText(subB, clipPill(subStream ? subtitleLabel(subStream) : 'Off'));
    const versions = (item.Media || []).length > 1;
    setText(qualName, versions ? 'Quality / Version' : 'Quality');
    setText(qualB, clipPill(versions && media ? versionTitle(media) : (quality && quality.label) || ''));
    paintTransport();
  }

  // --- Seek previews ------------------------------------------------------

  let thumbsFor = null;
  function loadThumbs() {
    if (thumbsFor === part || !part) return;   // once per file (each HLS seek reopens)
    const forPart = thumbsFor = part;
    thumbsTimer = setTimeout(() => {
      session.server.previewThumbs(forPart)
        .then(buf => {
          if (!alive || part !== forPart || !buf) return;
          thumbs = buf.sheets ? buf : parseBif(buf);
          if (thumbs && thumbs.sheets) preloadSheets(thumbs);
          toggleClass(thumbEl, 'sprite', !!(thumbs && thumbs.sheets));
          log('seek previews', thumbs ? thumbs.count + ' pictures' : 'unreadable');
        })
        .catch(e => warn('seek previews failed', e.message));
    }, THUMBS_AFTER_MS);
  }

  // Jellyfin's sheets are small (a few per film): load them all up front so
  // seeking never waits for one. The Image objects keep them in the cache.
  let sheetImgs = [];
  function preloadSheets(t) {
    sheetImgs = [];
    for (let i = 0; i < t.sheets; i++) { const im = new Image(); im.src = t.url(i); sheetImgs.push(im); }
  }

  function showSheetCell(i) {
    const t = thumbs;
    const per = t.cols * t.rows;
    const k = i % per;
    const col = k % t.cols;
    const row = Math.floor(k / t.cols);
    const st = thumbSprite.style;
    st.backgroundImage = 'url("' + t.url(Math.floor(i / per)) + '")';
    st.backgroundSize = (t.cols * 100) + '% ' + (t.rows * 100) + '%';
    st.backgroundPosition = (t.cols > 1 ? col / (t.cols - 1) * 100 : 0) + '% ' + (t.rows > 1 ? row / (t.rows - 1) * 100 : 0) + '%';
  }

  function showThumb(ms) {
    if (!thumbs) return;
    if (thumbs.sheets) {
      const i = Math.max(0, Math.min(thumbs.count - 1, Math.floor(ms / thumbs.interval)));
      if (i !== thumbIdx) { thumbIdx = i; showSheetCell(i); }
    } else {
    const i = bifIndex(thumbs, ms);
    if (i !== thumbIdx) {
      const pic = bifPicture(thumbs, i);
      if (!pic) return;
      thumbIdx = i;
      if (thumbUrl) URL.revokeObjectURL(thumbUrl);
      thumbUrl = URL.createObjectURL(pic);
      thumbImg.src = thumbUrl;
    }
    }
    // Centred over the knob, kept on screen at both ends.
    const p = duration ? Math.max(0, Math.min(1, ms / duration)) : 0;
    const x = Math.max(24, Math.min(1920 - THUMB_W - 24, Math.round(OSD_BAR_X + p * OSD_BAR_W - THUMB_W / 2)));
    setTransform(thumbEl, 'translateX(' + x + 'px)');
    toggleClass(thumbEl, 'has', true);
  }

  function dropThumbs() {
    clearTimeout(thumbsTimer);
    thumbs = null;
    thumbIdx = -1;
    sheetImgs = [];
    toggleClass(thumbEl, 'sprite', false);
    toggleClass(thumbEl, 'has', false);
    if (thumbUrl) { URL.revokeObjectURL(thumbUrl); thumbUrl = ''; }
  }

  // --- What's actually happening to the stream -------------------------------

  function codecName(c) {
    const n = { hevc: 'HEVC', h264: 'H.264', av1: 'AV1', vp9: 'VP9', mpeg2video: 'MPEG-2', vc1: 'VC-1', eac3: 'EAC3', ac3: 'AC3',
      aac: 'AAC', dca: 'DTS', dts: 'DTS', truehd: 'TrueHD', flac: 'FLAC', opus: 'Opus', mp3: 'MP3', pcm: 'PCM' }[String(c || '').toLowerCase()];
    return n || String(c || '').toUpperCase();
  }

  function resLabel(r) {
    r = String(r || '').toLowerCase();
    return r === '4k' ? '4K' : r === 'sd' ? 'SD' : /^\d+$/.test(r) ? r + 'p' : r.toUpperCase();
  }

  function videoOf(p) {
    return ((p && p.Stream) || []).find(st => st.streamType === 1);
  }

  // mc: the server's transcode decision (null when playing the file directly).
  let lastDecision = null;
  function showPlayback(mc) {
    lastDecision = mc;
    const v = videoOf(part);
    const hdr = v && /hdr|dolby vision|dovi/i.test(v.displayTitle || '') ? (/(dolby vision|dovi)/i.test(v.displayTitle) ? ' Dolby Vision' : ' HDR') : '';
    const srcVideo = [resLabel(media.videoResolution), codecName(media.videoCodec) + hdr].filter(Boolean).join(' ');
    const srcAudio = audioStream ? codecName(audioStream.codec) + (audioStream.audioChannelLayout ? ' ' + audioStream.audioChannelLayout.replace(/\(.*\)/, '') : audioStream.channels ? ' ' + (audioStream.channels === 6 ? '5.1' : audioStream.channels === 8 ? '7.1' : audioStream.channels + 'ch') : '') : '';
    let modeText, info, kind;
    if (!mc) {
      kind = 'direct';
      modeText = forceDirect() ? 'Direct Play (forced)' : 'Direct Play';
      info = [srcVideo, srcAudio, media.bitrate >= 500 ? Math.round(media.bitrate / 1000) + ' Mbps' : ''];
    } else {
      const m = (mc.Metadata && mc.Metadata[0] && mc.Metadata[0].Media && mc.Metadata[0].Media[0]) || {};
      const streams = (m.Part && m.Part[0] && m.Part[0].Stream) || [];
      const vd = streams.find(st => st.streamType === 1) || {};
      const ad = streams.find(st => st.streamType === 2) || {};
      const sd = streams.find(st => st.streamType === 3) || {};
      const videoCopied = vd.decision === 'copy' || (!vd.decision && !quality.kbps);
      const audioCopied = !ad.decision || ad.decision === 'copy';
      if (videoCopied) {
        kind = 'stream';
        modeText = 'Direct Stream';
        info = ['video untouched (' + srcVideo + ')',
          audioCopied ? srcAudio : 'audio ' + (audioStream ? codecName(audioStream.codec) : '') + ' → ' + codecName(ad.codec || 'aac'),
          audioCopied || audioDirectOk(audioStream) ? '' : 'change in Settings › Audio formats'];
      } else {
        kind = 'transcode';
        modeText = 'Transcoding';
        const burnForces = subtitleForcesConversion(subStream, {
          quality, media, audio: audioStream, forced: forceDirect(), refused: directRefused(part.id),
        });
        const why = burnForces ? 'picture subtitles' : sd.decision === 'burn' ? 'burning in subtitles' : quality.kbps ? 'lower quality picked' : srcVideo + ' → ' + codecName(vd.codec || 'h264');
        if (!quality.kbps && !audioDirectOk(audioStream)) info = null; // explained below
        info = info === null && !audioDirectOk(audioStream)
          ? [why, 'because ' + codecName(audioStream.codec) + ' audio is set to convert (Settings › Audio formats)']
          : [resLabel(m.videoResolution || (quality.height ? String(quality.height) : '')), m.bitrate ? Math.round(m.bitrate / 1000) + ' Mbps' : '', why,
            audioCopied ? '' : 'audio → ' + codecName(ad.codec || 'aac')];
      }
    }
    if (subStream) {
      const how = isSidecarText(subStream) ? 'file' : isEmbeddedText(subStream) ? 'in video' : 'image';
      const burned = mc && ((((mc.Metadata || [])[0] || {}).Media || [{}])[0].Part || [{}])[0];
      const isBurn = burned && (burned.Stream || []).some(st => st.streamType === 3 && st.decision === 'burn');
      info.push('subtitles ' + (subStream.language || subStream.languageCode || '?') + ' (' + (isBurn ? 'burned in' : how) + ')');
      if (!mc && how === 'image') info.push('image subtitles can\'t show with direct play');
    }
    if (mc && !quality.kbps && directRefused(part.id)) info.push('the TV refused this file before');
    setText(osdPlayMode, modeText);
    setText(osdPlayInfo, info.filter(Boolean).join('  ·  '));
    ['direct', 'stream', 'transcode'].forEach(k => toggleClass(osdPlay, k, k === kind));
    // HDR is much brighter than the UI expects (a conversion is tone-mapped).
    toggleClass(el, 'hdr', !!hdr && kind !== 'transcode');
    paintPills();
  }

  function renderTitles() {
    const sub = item.type === 'episode' ? [episodeLabel(item), item.title].filter(Boolean).join(' · ') : String(item.year || '');
    setText(osdTitle, item.type === 'episode' ? item.grandparentTitle || item.title : item.title);
    setText(osdSub, [sub, versionNote()].filter(Boolean).join('   ·   '));
    if (session.server) showLogo(osdLogo, osdTitle, item, p => session.server.image(p, 560, 140, { format: 'png' }));
    paintPills();
  }

  // Which file is playing, when there's more than one:
  // "Director's Cut · 4K Dolby Vision (version 2 of 3)".
  function versionNote() {
    const medias = (item && item.Media) || [];
    if (medias.length < 2 || !media) return '';
    return versionTitle(media) + '  (version ' + (mediaIdx + 1) + ' of ' + medias.length + ')';
  }

  function toast(text) {
    setText(toastEl, text);
    toggleClass(toastEl, 'on', true);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toggleClass(toastEl, 'on', false), TOAST_MS);
  }

  // --- Skip intro / credits ---------------------------------------------

  // The last credits marker (Plex flags it `final`, or it runs to the end)
  // means "done": skipping it ends playback, which offers the next episode.
  // Called from onTime: a scan of at most a few markers, and DOM writes only
  // when entering or leaving one.
  function updateSkip(ms) {
    if (ended || playbackFailed()) return;   // nothing to skip over an error or Up next
    const m = markerAt(markers, ms);
    if (m === activeMarker) return;
    activeMarker = m;
    toggleClass(skipBtn, 'hidden', !m);
    toggleClass(el, 'has-skip', !!m);
    if (m) setText(skipBtn, skipLabel(m));
  }

  function skipLabel(m) {
    return m.type === 'intro' ? 'Skip intro'
      : isFinalCredits(m, duration) && item.type === 'episode' && neighbors.next && !sleepAtEnd() ? 'Next episode' : 'Skip credits';
  }

  // "Next episode" vs "Skip credits" depends on neighbors and sleep: re-pick the label.
  function relabelSkip() {
    if (ended || playbackFailed()) return;
    const m = markerAt(markers, position);
    if (m !== activeMarker) { updateSkip(position); return; }   // entered or left a marker
    if (m) setText(skipBtn, skipLabel(m));
  }

  function skipMarker() {
    const m = activeMarker;
    if (!m) return;
    activeMarker = null;
    toggleClass(skipBtn, 'hidden', true);
    toggleClass(el, 'has-skip', false);
    log('skip', m.type, clock(m.startTimeOffset), '→', clock(m.endTimeOffset));
    if (isFinalCredits(m, duration)) { finished(); return; }
    seekTarget = skipTarget(m, duration);
    commitSeek();
  }

  // --- Timeline ---------------------------------------------------------

  function report(state) {
    if (!item.ratingKey) return;
    if (DEV && window.__ss && window.__ss.muteTimeline) return;
    session.server.timeline({
      ratingKey: item.ratingKey,
      key: '/library/metadata/' + item.ratingKey,
      state,
      time: Math.floor(position),
      duration: Math.floor(duration),
      'X-Plex-Session-Identifier': playSession,
    });
  }

  function startTimeline() {
    clearInterval(timelineTimer);
    timelineTimer = setInterval(() => report(paused ? 'paused' : 'playing'), TIMELINE_MS);
  }

  // --- Opening ----------------------------------------------------------

  function decideMode() {
    return playbackMode({
      quality, media, audio: audioStream, sub: subStream,
      forced: forceDirect(), refused: directRefused(part.id),
    });
  }

  async function open(atMs) {
    const gen = ++openGen;
    const server = session.server;
    // The player is closed once playback ends; nothing may reopen it behind Up Next.
    if (!alive || ended || !server || !part) return;
    const jellyfin = typeof server.prepareTranscode === 'function';
    // Captured now: a later track change must compare against this URL, not the new pick.
    const burnId = mode === 'direct' ? null : burnSubtitleId(subStream, burnText);
    opening = true;
    openingBurn = burnId;
    const t0 = Date.now();
    started = false;
    paintLobbyHint();
    toggleClass(spinner, 'on', true);
    let url;
    try {
    if (mode === 'direct') {
      base = 0;
      url = server.url(part.key);
      // Switched back from a conversion (e.g. quality → Original): free it.
      if (hlsStarted) { server.stopTranscode(playSession); hlsStarted = false; }
    } else {
      // Picture subtitles are burned in. Text inside the file is drawn here,
      // so the server can copy the video instead of re-encoding it.
      base = hlsCueBase(atMs, jellyfin);
      const opts = {
        session: playSession, offsetMs: atMs, mediaIndex: mediaIdx, mediaSourceId: media.id,
        maxBitrate: quality.kbps || undefined,
        resolution: quality.resolution || undefined,
        audioStreamID: audioStream ? audioStream.id : undefined,
        subtitleStreamID: burnId != null ? burnId : undefined,
        forceVideo: dvWithoutFallback(media),
      };
      if (jellyfin) {
        // Jellyfin: it decides how to convert and hands back the stream address.
        if (hlsStarted) server.stopTranscode(playSession);
        const prepared = await server.prepareTranscode(item, opts);
        if (openIsStale(alive, gen, openGen)) {
          if (!alive) server.stopTranscode(playSession);
          return;
        }
        url = prepared.url;
        hlsStarted = true;
        showPlayback(prepared.decision);
      } else {
        url = server.transcodeUrl(item, opts);
        hlsStarted = true;
        // PMS 1.42+ rejects start.m3u8 unless a decision was made for the session first.
        const decision = await request(url.replace('/start.m3u8', '/decision'));
        if (openIsStale(alive, gen, openGen)) return;
        const mc = decision && typeof decision === 'object' ? (decision.MediaContainer || {}) : {};
        if (mc.generalDecisionCode && mc.generalDecisionCode >= 2000) throw new Error(mc.generalDecisionText || 'Server refused to convert this file');
        showPlayback(mc);
      }
    }
    if (openIsStale(alive, gen, openGen)) return;
    hlsBurnId = burnId;
    if (mode === 'direct') showPlayback(null);
    log('play', mode, quality.id, item.title, media.container + '/' + media.videoCodec + '/' + (audioStream && audioStream.codec), 'at', clock(atMs));
    const uhdOut = !quality.kbps || quality.height >= 2160;
    player.open(url, { uhd: uhdOut && media.videoResolution === '4k' && supports4K() });
    await player.prepare();
    if (openIsStale(alive, gen, openGen)) return;
    if (mode === 'direct') {
      applyTracks();
      if (atMs > 0) await player.seek(atMs);
    }
    if (openIsStale(alive, gen, openGen)) return;
    syncSidecar();
    player.play();
    // Some TVs switch to the file's default subtitle once playback starts:
    // select ours again a moment later.
    if (mode === 'direct' && isEmbeddedText(subStream)) {
      const want = subStream;
      setTimeout(() => { if (alive && mode === 'direct' && subStream === want) applyTracks(); }, 1200);
    }
    paused = false;
    started = true;
    // Reopened in the lobby (e.g. a quality change): stay paused until the group starts.
    if (lobby && together && !together.follow) { player.pause(); paused = true; }
    paintLobbyHint();
    if (!playSent) { playSent = true; playDone(playAt, mode); }
    position = mode === 'direct' ? atMs : base;
    markPaused(paused);   // still paused in the lobby
    toggleClass(spinner, 'on', false);
    log('playing after ' + (Date.now() - t0) + 'ms (' + mode + ')');
    // Direct play failed and the conversion works: next time, convert right away.
    if (failMsg && mode === 'hls') { rememberDirectRefused(part.id, failMsg); failMsg = ''; }
    report(paused ? 'paused' : 'playing');
    startTimeline();
    loadThumbs();
    // A friend's play/pause/seek that arrived while this open ran (e.g. the group
    // starting during a quality change in the lobby): apply it now.
    if (pendingRemote && link) applyRemote(pendingRemote);
    } catch (e) {
      // A newer open (quality, seek, fallback) owns the screen now. Surfacing
      // this failure would paint "Playback failed" on top of the one that worked.
      if (openIsStale(alive, gen, openGen)) return;
      throw e;
    } finally {
      if (gen === openGen) opening = false;
    }
  }

  // Map Plex's chosen streams onto AVPlay's track list (same file order).
  function applyTracks() {
    const t = player.tracks();
    if (audioStream && t.audio.length > 1) {
      const pos = streamsOf(part, 2).indexOf(audioStream);
      if (pos >= 0 && t.audio[pos] != null) player.selectAudio(t.audio[pos]);
    }
    if (isEmbeddedText(subStream)) {
      const idx = textTrackFor(subStream);
      if (idx != null) player.selectText(idx);
    } else {
      player.selectText(null);
      showCue(NO_CUE);
    }
  }

  // Which AVPlay TEXT track is this Plex subtitle? By language when the TV
  // reports languages (its list can include image subtitles Plex counts
  // differently), else by position.
  function textTrackFor(sub) {
    const tracks = player.textTracks ? player.textTracks() : [];
    const embedded = streamsOf(part, 3).filter(s => !s.key);
    const picked = matchTextTrack(tracks, embedded, sub, player.tracks().text);
    if (picked.trace) log('subtitle track by language', picked.trace.want, 'pos', picked.trace.pos, 'of', picked.trace.count);
    return picked.index;
  }

  const refreshedFor = {};
  async function reloadSubtitlesAfterRefresh(old) {
    const server = session.server;
    await server.refresh(item.ratingKey);
    await new Promise(r => setTimeout(r, 6000)); // give Plex a moment to re-read the folder
    if (!alive || ended || subStream !== old) return;
    try {
      server.invalidate();
      const fresh = await server.metadata(item.ratingKey);
      const freshMedia = fresh && fresh.Media && (fresh.Media.find(m => m.id === media.id) || fresh.Media[0]);
      const freshPart = freshMedia && freshMedia.Part && freshMedia.Part[0];
      if (!freshPart || !alive || ended || subStream !== old) return;
      part.Stream = freshPart.Stream; // same file, updated subtitle list
      const jf = !!(fresh && fresh.jellyfin);
      audioStream = remapStream(streamsOf(part, 2), audioStream, { jellyfin: jf }) || streamsOf(part, 2)[0] || audioStream;
      const pick = replacementSub(streamsOf(part, 3), old);
      if (!pick) { toast('The ' + (old.language || 'selected') + ' subtitles are gone from the server'); return; }
      subStream = pick;
      cueFor = null;
      if (mode === 'direct') applyTracks();
      syncSidecar();
      showPlayback(mode === 'direct' ? null : lastDecision);
    } catch (e) {
      toast('Couldn\'t reload the subtitles (' + e.message + ')');
    }
  }

  function subBodyOk(text) {
    const t = String(text || '').replace(/^\uFEFF/, '').trim();
    if (!t || t.charAt(0) === '<' || t.charAt(0) === '{' || t.indexOf('#EXTM3U') === 0) return false;
    return /-->/.test(t) || /\[Script Info\]/.test(t) || /Dialogue:/.test(t);
  }

  function stopSubtitleFetch() {
    subLoad++;
    if (subAbort) { subAbort.abort(); subAbort = null; }
    cueTrack = null;
    cueFor = null;
    clearInterval(cueTimer);
  }

  // Start/stop drawing a text subtitle for the current selection. An external
  // file uses its own address. Text inside the file, while the video is being
  // converted for another reason, is read from Plex and drawn the same way.
  function syncSidecar() {
    const server = session.server;
    const drawEmbedded = mode === 'hls' && isEmbeddedText(subStream) && burnText !== subStream
      && server && typeof server.embeddedTextUrls === 'function';
    if (!isSidecarText(subStream) && !drawEmbedded) {
      stopSubtitleFetch();
      if (!isEmbeddedText(subStream) || burnText === subStream) showCue(NO_CUE);
      return;
    }
    if (cueFor === subStream) return;
    const loadId = ++subLoad;
    if (subAbort) { subAbort.abort(); subAbort = null; }
    cueFor = subStream;
    const stream = subStream;
    cueTrack = null;
    showCue(NO_CUE);
    subOff = subOffset(stream.id);
    if (!server) return;
    const urls = isSidecarText(stream)
      ? [server.url(stream.key, { encoding: 'utf-8' })]
      : server.embeddedTextUrls(item, stream, mediaIdx);
    const current = () => loadId === subLoad && cueFor === stream && alive;
    const loadAt = (i, lastErr) => {
      if (!current()) return;
      if (i >= urls.length) {
        const e = lastErr || new Error('empty');
        if (drawEmbedded && isEmbeddedText(stream)) {
          warn('embedded subtitle fetch failed', e.message);
          const burnIn = async () => {
            if (!current() || mode !== 'hls' || ended) return;
            burnText = stream;
            open(position).catch(err => { if (current()) failed(err.message); });
          };
          toast('Couldn\'t read the subtitles, so they\'re being burned in');
          burnIn();
          return;
        }
        warn('subtitle fetch failed', e.message);
        if ((e.status === 404 || e.status === 400 || e.status === 500) && !refreshedFor[stream.id]) {
          // The file moved (Bazarr often replaces subtitles after a download):
          // have Plex re-read the title, then pick the same language again.
          refreshedFor[stream.id] = true;
          toast('Subtitle file changed on the server, reloading it…');
          reloadSubtitlesAfterRefresh(stream);
        } else {
          toast('Couldn\'t load the subtitles (' + e.message + ')');
        }
        return;
      }
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      subAbort = ctrl;
      const subWait = ctrl ? setTimeout(() => ctrl.abort(), 15000) : 0;
      fetch(urls[i], { signal: ctrl ? ctrl.signal : undefined })
        .then(r => {
          if (!r.ok) { const err = new Error('Plex answered ' + r.status); err.status = r.status; throw err; }
          const type = r.headers && r.headers.get && r.headers.get('content-type');
          return r.text().then(text => ({ text, type }));
        })
        .then(({ text, type }) => {
          if (!current()) return;
          if (!subBodyOk(text)) { loadAt(i + 1, new Error('unreadable')); return; }
          const cues = parseSubtitles(text, stream.codec, type);
          if (!current()) return;
          // An external file that parses as nothing is empty, not a reason to
          // try another address. Embedded text still falls through to the next
          // address, then to burn-in.
          if (!cues.length && !(isSidecarText(stream) && i === urls.length - 1)) {
            loadAt(i + 1, new Error('empty'));
            return;
          }
          cueTrack = new CueTrack(cues);
          log('subtitles loaded', stream.displayTitle, cues.length + ' cues');
          if (!cues.length) toast('These subtitles are empty or unreadable');
        })
        .catch(e => {
          if (!current()) return;
          if (e && e.name === 'AbortError') e = new Error('The server didn\'t answer in time');
          loadAt(i + 1, e);
        })
        .finally(() => clearTimeout(subWait));
    };
    loadAt(0);
    clearInterval(cueTimer);
    cueTimer = setInterval(() => {
      // Positive offset = show each line later, so look up an earlier time.
      if (loadId === subLoad && cueTrack && started) showCue(cueTrack.at(base + player.time() - subOff));
    }, 120);
  }

  // Plex stores the selected streams on the part. A transcode that burns has
  // to wait for that, and also sends the ids on the URL.
  function rememberStreams() {
    const server = session.server;
    if (!server || !part || typeof server.selectStreams !== 'function') {
      streamsPut = Promise.resolve();
      return streamsPut;
    }
    streamsPut = Promise.resolve(server.selectStreams(part.id, {
      audioStreamID: audioStream ? audioStream.id : undefined,
      subtitleStreamID: plexSubtitleId(subStream ? subStream.id : SUBTITLE_OFF),
    })).catch(() => {});
    return streamsPut;
  }

  async function start() {
    try {
      // The details page fetched everything moments ago: reuse it, saving a trip to the server.
      const fresh = preloadedUsable(preloaded, item.ratingKey, Date.now());
      const full = fresh ? preloaded : await session.server.metadata(item.ratingKey);
      if (!alive) return;
      if (fresh) log('player: using the details already loaded');
      const lib = item.librarySectionID;
      item = full;
      if (lib && !item.librarySectionID) item.librarySectionID = lib;
      if (playbackBlocked(item)) {
        toast('Kids mode is on. This is above the rating.');
        if (together && together.syncplay) import('../plex/syncplay.js').then(m => m.leaveGroup()).catch(() => {});
        setTimeout(() => { if (alive) exit(); }, 1600);
        return;
      }
      duration = item.duration || duration;
      chapters = chaptersFrom(item);
      toggleClass(chapPill, 'hidden', !chapters.length);
      renderChapterMarks();
      const medias = item.Media || [];
      // The version picked on the detail page, else the one played last time.
      const chosen = chosenMedia(medias, mediaIndex, rememberedVersion(item));
      media = chosen.media;
      mediaIdx = chosen.index;
      rememberVersion(item, mediaIdx);
      part = media && media.Part && media.Part[0];
      if (!part) throw new Error('No playable media');
      await learnShowGenres(item, session.server);  // is it anime? (once per show)
      if (!alive) return;
      // Picked on the detail page, else this show's remembered languages (or the
      // previous episode's), else Plex's selection; and audio the TV can play.
      const picked = pickTracks(item, part, { audioStreamID, subtitleStreamID, langs });
      audioStream = picked.audio;
      subStream = picked.sub;
      if (picked.switched) {
        setTimeout(() => toast('Playing ' + audioLabel(audioStream) + ': the TV can\'t play ' +
          ((picked.switched.codec || '').toUpperCase() === 'DCA' ? 'DTS' : audioLabel(picked.switched))), 1500);
      }
      quality = effectiveQuality(quality.id, media);
      markers = (item.Marker || []).filter(m => (m.type === 'intro' || m.type === 'credits') &&
        m.endTimeOffset > m.startTimeOffset);
      renderTitles();
      mode = decideMode();
      if (dvWithoutFallback(media) && !quality.kbps) {
        setTimeout(() => { if (mode === 'hls' && !triedDvDirect) toast('Converting the picture: this Dolby Vision version has no HDR the TV can show'); }, 2500);
      }
      offset = resumeAt(offset, item.viewOffset);
      position = offset;
      renderProgress(position);
      showOsd();
      await open(offset);
      if (!alive) return;
      if (together) {
        startTogether();
        // SyncPlay can move the group on, so it needs the next episode for ⏭.
        if (together.syncplay && item.type === 'episode') loadNeighbors();
      } else if (item.type === 'movie') preparePostplay();
      else loadNeighbors();
    } catch (e) {
      failed(e.message || String(e));
    }
  }

  function failed(msg) {
    if (!alive) return;
    if (mode === 'direct' && forceDirect() && !quality.kbps) {
      error('direct play failed (forced)', msg);
      showFailure('The TV couldn\'t play this file directly (' + msg + '). Turn off Force direct play in Settings to let your server convert it.');
      return;
    }
    if (mode === 'direct' && !triedFallback && media) {
      // The file looked direct-playable but the TV choked: let Plex convert it.
      warn('direct play failed (' + msg + '), falling back to HLS');
      triedFallback = true;
      // Only a refusal before the first picture says the file can't play
      // directly; a failure later on may just be the network.
      failMsg = started ? '' : msg || 'failed';
      mode = 'hls';
      open(position).catch(e => failed(e.message));
      return;
    }
    if (mode === 'hls' && !started && !triedDvDirect && !quality.kbps && media && dvWithoutFallback(media)) {
      // The server couldn't convert this Dolby Vision version: better to play it
      // as it is (colours may look off) than not at all.
      warn('Dolby Vision conversion failed (' + msg + '), playing the file as it is');
      triedDvDirect = true;
      triedFallback = true;
      mode = 'direct';
      toast('Your server couldn\'t convert this Dolby Vision version, so it plays as it is: colours may look off');
      open(position).catch(e => failed(e.message));
      return;
    }
    error('playback failed', msg);
    showFailure('Playback failed: ' + msg);
  }

  // --- Controls ---------------------------------------------------------

  function togglePause(fromRemote) {
    if (!started) return;
    player.setRate(1);
    if (lobby && paused && fromRemote !== true) endLobby();
    if (paused) {
      player.play();
      paused = false;
      showOsd();
    } else {
      player.pause();
      paused = true;
      showOsd(true);
    }
    markPaused(paused);
    report(paused ? 'paused' : 'playing');
    if (link && fromRemote !== true) link.local({ paused });
  }

  // ◀ ▶ step 10 s, ⏪ ⏩ 30 s; held or pressed quickly, the steps grow.
  function seekBy(dir, big) {
    if (!started) return;
    if (osdCol >= 0) { osdCol = -1; paintOsdFocus(); }
    player.setRate(1);
    const now = Date.now();
    seekCount = nextSeekCount(seekCount, lastSeekAt, now);
    lastSeekAt = now;
    const from = seekTarget == null ? position : seekTarget;
    seekTarget = clampSeek(from, dir, seekStepMs(seekCount, big), duration);
    toggleClass(el, 'seeking', true);
    setText(seekLabel, clock(seekTarget));
    renderProgress(seekTarget);
    showThumb(seekTarget);
    showOsd(true);
  }

  async function commitSeek() {
    if (seekTarget == null || ended) return;   // after the end, Up next owns OK
    const target = seekTarget;
    seekTarget = null;
    toggleClass(el, 'seeking', false);
    // A friend's command that came in during the preview: our jump wins (the
    // group follows it), so keep only its Play/Pause. Later ones apply in full.
    if (pendingRemote) pendingRemote = Object.assign({}, pendingRemote, { positionMs: target, quiet: true, seek: false, pauseOnly: true });
    showOsd();
    position = target;
    if (link) link.local({ seek: true });
    try {
      if (!alive) return;
      if (mode === 'direct') {
        toggleClass(spinner, 'on', true);
        await player.seek(target);
        if (!alive) return;
        toggleClass(spinner, 'on', false);
        if (paused && !link) togglePause();
        drainRemote();
      } else {
        await open(target);   // drains the queue itself once ready
      }
    } catch (e) {
      if (!alive) return;
      warn('seek failed, reopening', e.message);
      open(target).catch(err => failed(err.message));
    }
  }

  // --- Watch Together ---------------------------------------------------
  // Everyone starts paused at the same spot; it plays once the others are
  // ready, or when someone presses play. After that, whoever pauses, plays or
  // jumps moves everyone, and small drifts are corrected by a quiet jump.

  function startTogether() {
    if (!together.follow && !paused) { player.pause(); paused = true; markPaused(true); }
    renderLobby();
    if (together.syncplay) {
      together.itemId = item.ratingKey;
      together.startMs = position;
      import('../plex/syncplay.js').then(m => {
        if (!alive) return;
        link = new m.SyncPlayLink(together, {
          state: () => ({
            positionMs: seekTarget == null ? position : seekTarget, paused,
            ready: started && !ended && !buffering && !syncBusy && seekTarget == null,
            busy: ended || buffering || syncBusy || seekTarget != null || !started,
          }),
          apply: applyRemote,
          roster: list => { roster = list; renderTogether(); },
          notice: text => toast(text),
          canRate: () => player.canRate(),
          rate: n => player.setRate(n),
          follow: followGroup,
        });
        link.connect().catch(e => { warn('syncplay failed', e.message); toast('Couldn\'t join Watch Together (' + e.message + ')'); });
      }, e => toast('Couldn\'t join Watch Together (' + e.message + ')'));
      return;
    }
    link = new TogetherLink(together.room, together.uri, {
      state: () => ({ positionMs: seekTarget == null ? position : seekTarget, paused, ready: started && !buffering && !syncBusy }),
      apply: applyRemote,
      roster: list => { roster = list; renderTogether(); },
      notice: text => toast(text),
    });
    link.connect().catch(e => { warn('watch together failed', e.message); toast('Couldn\'t join Watch Together (' + e.message + ')'); });
  }

  function endLobby() {
    lobby = false;
    toggleClass(lobbyEl, 'hidden', true);
    toggleClass(el, 'in-lobby', false);
  }

  function renderLobby() {
    if (!lobby) return;
    const others = roster.filter(u => !u.self);
    lobbyEl.innerHTML = '';
    const room = together.room || {};
    h('div', 'together-lobby-title', lobbyEl).textContent = together.host
      ? (others.length ? 'Everyone\'s here' : 'Waiting for your friends to join…')
      : 'Joined ' + (room.title || 'Watch Together');
    const hostUser = (room.users || []).find(u => u.id === room.createdBy);
    h('div', 'together-lobby-people', lobbyEl).textContent = others.length
      ? others.map(u => u.name + (u.ready ? ' ✓' : ' · getting ready')).join('   ·   ')
      : together.host ? (together.syncplay ? 'Playback starts when the group is ready' : 'They\'ll see an invite in Plex') : 'Waiting for ' + ((hostUser && (hostUser.title || hostUser.username)) || 'your friend') + ' to start';
    const lobbyHint = h('div', 'together-lobby-hint', lobbyEl);
    lobbyHint.textContent = 'Press OK to start for everyone';
    toggleClass(lobbyHint, 'hidden', osdCol >= 0 || !started || !paused);   // see paintLobbyHint
    toggleClass(lobbyEl, 'hidden', false);
    toggleClass(el, 'in-lobby', true);
  }

  function renderTogether() {
    const others = roster.filter(u => !u.self);
    setText(togetherEl, 'Watching together' + (others.length ? ' with ' + others.map(u => u.name).join(', ') : ' · waiting'));
    toggleClass(togetherEl, 'hidden', !link);
    renderLobby();
    // The Plex host starts by itself once everyone invited is in and ready.
    // SyncPlay sends Unpause when the group is ready, so it must not.
    if (!together.syncplay && lobby && together.host && others.length && others.every(u => u.ready) && paused && started) {
      toast('Everyone\'s ready');
      togglePause();
    }
  }

  // Apply a friend's command that waited for a local seek preview to close.
  function drainRemote() {
    if (pendingRemote && link) applyRemote(pendingRemote);
  }

  async function applyRemote(r) {
    if (r.stop) { toast('Watch together stopped'); exit(); return; }
    if (!started || ended || syncBusy || seekTarget != null) {
      // A queued Seek must not drop a queued Play/Pause: keep the latest explicit state.
      const prev = pendingRemote;
      pendingRemote = prev && r.paused == null && prev.paused != null && !r.stop
        ? Object.assign({}, r, { paused: prev.paused, by: prev.by })
        : r;
      return;
    }
    pendingRemote = null;
    if (r.paused != null && r.paused !== paused) {
      if (lobby) endLobby();
      togglePause(true);
      toast(r.by + (r.paused ? ' paused' : ' pressed play'));
    }
    if (r.pauseOnly) return;   // our own jump stands: no position to follow
    if (r.quiet) {
      if (Math.abs(position - r.positionMs) < 400) return;
    } else if (!togetherNeedsSeek(position, r)) return;
    if (r.seek && !r.quiet) toast(r.by + ' jumped to ' + clock(r.positionMs));
    syncBusy = true;
    try {
      position = Math.max(0, r.positionMs);
      renderProgress(position);
      if (mode === 'direct') {
        await player.seek(position);
      } else {
        // open() starts playing: remember whether we should still be paused.
        const stayPaused = r.paused != null ? r.paused : paused;
        await open(position);
        if (stayPaused && !paused || r.paused) { player.pause(); paused = true; markPaused(true); }
      }
    } catch (e) {
      warn('together seek failed', e.message);
    } finally {
      syncBusy = false;
      if (pendingRemote) applyRemote(pendingRemote);
    }
  }

  // --- Playback options -------------------------------------------------

  const PANEL_CATEGORIES = ['Audio', 'Subtitles', 'Quality', 'Chapters', 'Episodes', 'Sleep'];
  const PANEL_ICONS = [icons.audio, icons.subtitles, icons.quality, icons.bookmark, icons.film, icons.sleep];
  let panelPage = null; // 'categories', 'direct' from a pill, or 'choices' from the category list
  let panelOpener = -1;
  let panelCol = 0;
  let panelIndex = [];
  let panelLists = [];
  let panelCats = [];
  let visibleList = null;
  let rowOffsets = [];
  let listHeight = 0;
  let listShift = 0;
  let headingIcon = '';
  let adjusting = false;
  let subSearch = null;

  // Present the subtitle search steps in the same list as playback choices.
  const subPicker = {
    get isOpen() { return !!subSearch; },
    onClose: null,
    open(title, rows, onPick, onClose) {
      subSearch = { title, rows, onPick, index: Math.max(0, rows.findIndex(r => r.on)) };
      this.onClose = onClose;
      renderPanel();
    },
    close() { subSearch = null; renderPanel(); },
  };

  // With more than one version, the Quality list starts with them; the
  // conversions listed under them apply to the version playing.
  function versionOptions() {
    const medias = item.Media || [];
    if (medias.length < 2) return [];
    return versionRows(medias).map((r, i) => ({ label: r.label, detail: r.detail, version: i, on: i === mediaIdx }));
  }

  function openPanel(col) {
    const audios = streamsOf(part, 2);
    const texts = streamsOf(part, 3);
    panelLists = [
      audios.map(s => ({ label: audioLabel(s), stream: s, on: s === audioStream })),
      [{ label: 'Off', stream: null, on: !subStream }].concat(texts.map(s => ({
        label: subtitleLabel(s) + (subtitleForcesConversion(s, {
          quality, media, audio: audioStream, forced: forceDirect(), refused: directRefused(part.id),
        }) ? ' · converts' : ''),
        stream: s, on: s === subStream,
      }))),
      versionOptions().concat(qualitiesFor(media).map(q => ({ label: q.label, quality: q, on: q === quality }))),
    ];
    const eps = [];
    if (neighbors.prev) eps.push({ label: 'Previous  ·  ' + episodeLabel(neighbors.prev) + '  ' + neighbors.prev.title, episode: neighbors.prev });
    if (neighbors.next) eps.push({ label: 'Next  ·  ' + episodeLabel(neighbors.next) + '  ' + neighbors.next.title, episode: neighbors.next });
    const cur = chapterIndex(chapters, position);
    panelLists.push(chapters.map((c, i) => ({ label: c.title, chapter: c.start, on: i === cur })));
    // Watching together, these would leave the group. The Next control is group-aware.
    panelLists.push(together ? [] : eps);
    const curSleep = sleepMode();
    panelLists.push(sleepChoices(item.type === 'movie').map(c => ({ label: c.label, sleep: c.id, on: c.id === curSleep })));
    // External subtitle files are drawn by us, so their timing can be nudged.
    if (isSidecarText(subStream)) panelLists[1].push({ offset: true, label: timingLabel() });
    panelLists[1].push({ label: 'Search subtitles…', search: true });
    panelIndex = panelLists.map(l => Math.max(0, l.findIndex(x => x.on)));
    panelCats = PANEL_CATEGORIES.map((label, category) => {
      const rows = panelLists[category];
      const isVersion = category === 2 && rows.some(opt => opt.version != null);
      const chosen = rows.find(opt => opt.on);
      let detail = chosen ? chosen.label : '';
      if (isVersion && quality.kbps) detail += ' · ' + quality.label;
      if (category === 4) detail = episodeLabel(item);
      return { label: isVersion ? 'Quality / Version' : label, detail, category };
    }).filter(row => panelLists[row.category].length);
    const direct = panelCats.some(row => row.category === col);
    panelCol = direct ? col : panelCats[0].category;
    panelOpener = osdCol;
    panelPage = direct ? 'direct' : 'categories';
    adjusting = false;
    toggleClass(el, 'options-open', true);
    panel.setAttribute('aria-hidden', 'false');
    hideOsd();
    renderPanel();
  }

  function closePanel(restore = true) {
    if (!panelPage) return;
    panelPage = null;
    visibleList = null;
    subSearch = null;
    adjusting = false;
    toggleClass(el, 'options-open', false);
    panel.setAttribute('aria-hidden', 'true');
    if (!restore) return;
    osdCol = panelOpener;
    if (osdCol >= 0 && osdBtns[osdCol].classList.contains('hidden')) osdCol = ppCol;
    paintOsdFocus();
    showOsd();
  }

  function openOsdCol(col) {
    const btn = osdBtns[col];
    if (btn === prevBtn) { prevEpisode(); return; }
    if (btn === nextBtn) { nextEpisode(); return; }
    if (!part || !started || playbackFailed()) return;
    if (btn === togetherPill) {
      toast(link ? 'Already watching together' : 'Watch together starts from the title page');
      return;
    }
    if (btn === ppBtn || btn === morePill) { openPanel(); return; }
    openPanel(btn === audioPill ? 0 : btn === subPill ? 1 : btn === qualPill ? 2 : 3);
  }

  function renderPanel() {
    if (!panelPage) return;
    const categories = panelPage === 'categories';
    const categoryIndex = panelCats.findIndex(row => row.category === panelCol);
    const list = categories ? panelCats : subSearch ? subSearch.rows : panelLists[panelCol];
    const index = categories ? categoryIndex : subSearch ? subSearch.index : panelIndex[panelCol];
    const icon = categories ? icons.quality : PANEL_ICONS[panelCol];
    if (headingIcon !== icon) {
      panelIcon.innerHTML = icon;
      headingIcon = icon;
    }
    setText(panelHead, categories ? 'Options' : subSearch ? subSearch.title : panelCats[categoryIndex].label);
    toggleClass(panel, 'opts-categories', categories);

    // Measure the list once per view. Recycle the visible rows as focus moves.
    if (list !== visibleList) {
      visibleList = list;
      rowOffsets = [0];
      list.forEach(opt => {
        const height = !categories && opt.detail ? OPTION_DETAIL_ROW_H : OPTION_ROW_H;
        rowOffsets.push(rowOffsets[rowOffsets.length - 1] + height + OPTION_ROW_GAP);
      });
      listHeight = Math.min(OPTION_LIST_MAX_H, rowOffsets[list.length] - OPTION_ROW_GAP);
      panelClip.style.height = listHeight + 'px';
      listShift = 0;
    }
    const end = rowOffsets[index + 1] - OPTION_ROW_GAP;
    listShift = Math.min(rowOffsets[index], Math.max(listShift, end - listHeight));
    setText(panelCount, rowOffsets[list.length] - OPTION_ROW_GAP > listHeight ? (index + 1) + ' / ' + list.length : '');
    let first = index;
    while (first > 0 && rowOffsets[first] > listShift) first--;
    panelRows.forEach((row, i) => {
      const at = first + i;
      const opt = list[at];
      const visible = opt && rowOffsets[at] < listShift + listHeight &&
        rowOffsets[at + 1] - OPTION_ROW_GAP > listShift;
      toggleClass(row.el, 'hidden', !visible);
      toggleClass(row.el, 'focus', visible && at === index);
      if (!visible) return;
      setTransform(row.el, 'translateY(' + (rowOffsets[at] - listShift) + 'px)');
      setText(row.label, opt.label);
      setText(row.detail, opt.detail || '');
      toggleClass(row.el, 'two-line', !categories && !!opt.detail);
      toggleClass(row.el, 'on', !!opt.on);
      toggleClass(row.el, 'adjusting', adjusting && at === index);
    });
  }

  async function choose(col, opt) {
    const server = session.server;
    if (opt.sleep != null) {
      const picked = setSleep(opt.sleep, Date.now());
      closePanel();
      relabelSkip();   // "Next episode" depends on sleeping at the end
      toast(picked === 'off' ? 'Sleep off' : 'Sleep: ' + opt.label);
      return;
    }
    if (opt.episode) { playEpisode(opt.episode); return; }
    // Chapter starts are milliseconds. 0 is a real chapter, so this is != null.
    // CH and prev/next already toggle subtitles and change episode.
    if (opt.chapter != null) {
      closePanel();
      if (!started) return;
      seekTarget = opt.chapter;
      toast(opt.label);
      showOsd();
      commitSeek();
      return;
    }
    if (col === 2 && opt.version != null) {
      closePanel();
      if (opt.version !== mediaIdx) switchVersion(opt.version);
      return;
    }
    if (col === 2) {
      closePanel();
      if (opt.quality === quality) return;
      cancelSubtitleSearch('replaced');
      quality = opt.quality;
      requestedQuality = quality.id;
      mode = decideMode();
      triedFallback = false;
      stopSubtitleFetch();
      await open(position).catch(e => failed(e.message));
      return;
    }
    if (opt.search) {
      const audio = audioStream;
      openSubtitleSearch({
        picker: subPicker, server, item, mediaId: media && media.id,
        audioLang: lang.ofStream(audio),
        alive: () => alive && !ended,
        onCancel: renderPanel,
        onAdded: found => applyDownloadedSubtitle(found),
      });
      return;
    }
    cancelSubtitleSearch('replaced');
    if (col === 0) audioStream = opt.stream;
    else {
      if (opt.stream !== subStream) {
        stopSubtitleFetch();
        showCue(NO_CUE);
      }
      burnText = null;
      subStream = opt.stream;
    }
    // Remember the language for the rest of this show.
    if (col === 0) rememberShowTracks(showKeyOf(item), { audio: langOf(audioStream) });
    else rememberShowTracks(showKeyOf(item), { sub: subStream ? langOf(subStream) : null, subForced: !!(subStream && subStream.forced) });
    rememberStreams();
    closePanel();
    const wanted = decideMode();
    const nextBurn = burnSubtitleId(subStream, burnText);
    const sessionBurn = opening ? openingBurn : hlsBurnId;
    if (wanted === 'direct' && mode === 'direct') {
      applyTracks();
      syncSidecar();
      showPlayback(null);
    } else if (mode === 'hls' && wanted === 'hls' && col === 1 && hlsSessionKeeps(sessionBurn, nextBurn)) {
      // Two drawn tracks, or the same burned one: the session already matches.
      syncSidecar();
      showPlayback(lastDecision);
    } else {
      mode = wanted;
      triedFallback = false;
      stopSubtitleFetch();
      await open(position).catch(e => failed(e.message));
    }
  }

  // Green button: subtitles off, or back on with the last track used (else
  // the server's pick, else the first one).
  function toggleSubtitles() {
    const texts = streamsOf(part, 3);
    if (!texts.length) { toast('No subtitles for this video'); return; }
    if (subStream) lastSub = subStream;
    const next = nextSubtitle(texts, subStream, lastSub);
    toast(next ? 'Subtitles: ' + subtitleLabel(next) : 'Subtitles off');
    choose(1, { stream: next });
  }

  async function applyDownloadedSubtitle(found) {
    const full = found && found.item;
    const medias = (full && full.Media) || [];
    const freshMedia = medias.find(m => media && String(m.id) === String(media.id)) || medias[mediaIdx] || medias[0];
    const freshPart = freshMedia && freshMedia.Part && freshMedia.Part[0];
    if (!freshPart || !found.stream || !alive) return;
    const jellyfin = !!(full && full.jellyfin);
    const live = streamsOf(freshPart, 3).find(st => st === found.stream) || found.stream;
    const audio = remapStream(streamsOf(freshPart, 2), audioStream, { jellyfin });
    const lib = item.librarySectionID;
    item = full;
    if (lib && !item.librarySectionID) item.librarySectionID = lib;
    media = freshMedia;
    part = freshPart;
    audioStream = audio || streamsOf(freshPart, 2)[0] || null;
    cueFor = null;
    await choose(1, { stream: live });
  }

  function timingLabel() {
    return 'Timing · ' + offsetLabel(subOff);
  }

  function panelKey(action) {
    if (action === 'stop') { exit(); return true; }
    if (subSearch) {
      if (action === 'back' || action === 'left') {
        const cancel = subPicker.onClose;
        if (cancel) cancel();
      } else if (action === 'enter') {
        const opt = subSearch.rows[subSearch.index];
        if (opt) subSearch.onPick(opt.value);
      } else {
        const dir = action === 'down' ? 1 : action === 'up' ? -1 : 0;
        subSearch.index = Math.max(0, Math.min(subSearch.rows.length - 1, subSearch.index + dir));
        renderPanel();
      }
      return true;
    }
    if (adjusting) {
      if (action === 'back' || action === 'enter') adjusting = false;
      if (action === 'left' || action === 'right') {
        const step = action === 'right' ? SUB_OFFSET_STEP : -SUB_OFFSET_STEP;
        subOff = Math.max(-SUB_OFFSET_MAX, Math.min(SUB_OFFSET_MAX, subOff + step));
        setSubOffset(subStream.id, subOff);
        panelLists[panelCol][panelIndex[panelCol]].label = timingLabel();
      }
    } else if (panelPage === 'categories') {
      if (action === 'back') { closePanel(); return true; }
      const dir = action === 'down' ? 1 : action === 'up' ? -1 : 0;
      const at = panelCats.findIndex(row => row.category === panelCol);
      panelCol = panelCats[Math.max(0, Math.min(panelCats.length - 1, at + dir))].category;
      if (action === 'right' || action === 'enter') panelPage = 'choices';
    } else if (action === 'back') {
      if (panelPage === 'direct') { closePanel(); return true; }
      panelPage = 'categories';
    } else if (action === 'left') {
      panelPage = 'categories';
    } else if (action === 'enter') {
      const opt = panelLists[panelCol][panelIndex[panelCol]];
      if (opt.offset) adjusting = true;
      else { choose(panelCol, opt); return true; }
    } else {
      const dir = action === 'down' ? 1 : action === 'up' ? -1 : 0;
      panelIndex[panelCol] = Math.max(0, Math.min(panelLists[panelCol].length - 1, panelIndex[panelCol] + dir));
    }
    renderPanel();
    return true;
  }

  // --- Ending -----------------------------------------------------------

  async function nextShuffle() {
    if (!shuffleState) return null;
    const eps = await session.server.episodes(shuffleState.showKey);
    const all = filterItems(eps, item.librarySectionID).filter(e => e && e.type === 'episode');
    const pool = shufflePool(all, shuffleState.played, shuffleState.rewatch);
    return pickRandom(pool);
  }

  // The episode before (dir -1) or after (+1) this one, across seasons
  // (Specials only when watching Specials).
  async function neighborEpisode(dir) {
    const server = session.server;
    const eps = await server.children(item.parentRatingKey);
    const i = eps.findIndex(e => e.ratingKey === item.ratingKey);
    if (i >= 0 && eps[i + dir]) return eps[i + dir];
    const seasons = (await server.children(item.grandparentRatingKey))
      .filter(s => s.type === 'season' && (s.index > 0 || item.parentIndex === 0));
    const si = seasons.findIndex(s => s.ratingKey === item.parentRatingKey);
    const other = si >= 0 ? seasons[si + dir] : null;
    if (!other) return null;
    const list = await server.children(other.ratingKey);
    return (dir > 0 ? list[0] : list[list.length - 1]) || null;
  }

  // For the Episodes list and the ⏮ ⏭ keys, looked up once playback runs.
  function loadNeighbors() {
    if (item.type !== 'episode') return;
    if (shuffleState) {
      nextShuffle().then(ep => { if (alive) { neighbors = { prev: null, next: ep }; paintEpisodeBtns(); relabelSkip(); } }).catch(() => {});
      return;
    }
    const next = neighborEpisode(1).then(ep => {
      if (alive && !ep && !together) preparePostplay();
      return ep;
    }).catch(() => null);
    Promise.all([neighborEpisode(-1).catch(() => null), next])
      .then(([prev, next]) => { if (alive) { neighbors = { prev, next }; paintEpisodeBtns(); relabelSkip(); } });
  }

  function preparePostplay() {
    if (postplay) return postplay;
    const seed = item.type === 'episode' ? session.server.metadata(item.grandparentRatingKey) : Promise.resolve(item);
    postplay = seed.then(title => {
      if (!title || !alive || !tasteKey || tasteKey !== activeTasteKey()) return null;
      return { title, recommendations: prepareRecommendations(title) };
    }).catch(() => null);
    return postplay;
  }

  async function finishWithPicks() {
    const completedAt = Date.now();
    const seed = item.type === 'movie' ? item : {
      ratingKey: item.grandparentRatingKey, title: item.grandparentTitle, type: 'show',
    };
    if (!tasteKey || tasteKey !== activeTasteKey()) { exit(); return; }
    recordCompletion(tasteKey, seed, completedAt);
    fetchAfterCompletion(seed, playSession, tasteKey).catch(e => warn('auto-fetch check failed', e.message));
    const pending = preparePostplay().then(data => {
      if (!data || !alive || tasteKey !== activeTasteKey()) return [];
      if (data.title !== seed) recordCompletion(tasteKey, data.title, completedAt);
      return data.recommendations.picks();
    }).catch(() => []);
    let timer;
    const deadline = new Promise(resolve => { timer = setTimeout(() => resolve([]), 1200); });
    const picks = await Promise.race([pending, deadline]);
    clearTimeout(timer);
    if (!alive) return;
    if (tasteKey !== activeTasteKey() || !picks.length) { exit(); return; }
    const options = picks.slice(0, 3).map(({ item, reason }) => ({ label: item.title, detail: reason, value: item }));
    options.push({ label: 'Back to details', value: null });
    postplayPicker.open('What to watch next', options, pick => {
      exit();
      if (pick) openItem(pick);
    });
  }

  async function followGroup(jump) {
    if (!alive || !jump || !jump.itemId || following) return;
    following = true;
    clearTimeout(followTimer);
    try {
      const ep = await session.server.metadata(jump.itemId);
      if (!alive || !ep) { following = false; return; }
      if (item.librarySectionID && !ep.librarySectionID) ep.librarySectionID = item.librarySectionID;
      if (playbackBlocked(ep)) {
        following = false;
        toast('Kids mode is on. This is above the rating.');
        import('../plex/syncplay.js').then(m => m.leaveGroup()).catch(() => {});
        setTimeout(() => { if (alive) exit(); }, 1600);
        return;
      }
      const langs = {
        audio: langOf(audioStream),
        sub: subStream ? langOf(subStream) : null,
        subForced: !!(subStream && subStream.forced),
      };
      const next = Object.assign({}, together, {
        host: false, follow: true, itemId: jump.itemId,
        playlistItemId: jump.playlistItemId || '', startMs: jump.startMs || 0,
        // Only a snapshot of this very item: the group may have moved on meanwhile.
        queue: link && link.queue && link.queue.playlistItemId === jump.playlistItemId ? link.queue : null,
      });
      handoff = true;
      router.replace(PlayerScreen(ep, { offset: jump.startMs || 0, quality: requestedQuality, langs, together: next }));
    } catch (e) {
      following = false;
      warn('syncplay follow failed', e.message);
      toast('Couldn\'t follow the group');
    }
  }

  async function finished() {
    if (!alive || ended) return;
    ended = true;
    openGen++;            // an open() still waiting on the server is now stale
    cancelSubtitleSearch('hide');
    stopSubtitleFetch();
    position = duration;
    activeMarker = null;
    showCue(NO_CUE);
    toggleClass(skipBtn, 'hidden', true);
    toggleClass(el, 'has-skip', false);
    report('stopped');
    clearInterval(timelineTimer);
    hideOsd();
    // Nothing from playback may still look focused over Up next or the picks.
    seekTarget = null;
    toggleClass(el, 'seeking', false);
    closePanel(false);
    player.close();
    if (link && together && together.syncplay) {
      // A local up-next or "Still watching?" would leave the group behind.
      // Sleep stops this TV by leaving the group instead.
      if (sleepAtEnd() || sleepDue(Date.now())) { stopForSleep(); return; }
      let nextId = null;
      try {
        const ep = neighbors.next || await neighborEpisode(1);
        nextId = ep && ep.ratingKey;
      } catch (e) { /* the group may still have a queue */ }
      const plan = link.advance(nextId);
      if (!plan || plan.kind === 'stop') { exit(); return; }
      toast('Next episode');
      followTimer = setTimeout(() => { if (alive && ended && !handoff) exit(); }, 8000);
      return;
    }
    if (link) { exit(); return; }
    if (sleepAtEnd() || sleepDue(Date.now())) { showGuard('sleep'); return; }
    await offerNext();
  }

  async function offerNext() {
    if (!alive) return;
    if (item.type === 'movie') { await finishWithPicks(); return; }
    if (item.type !== 'episode') { exit(); return; }
    try {
      nextItem = shuffleState ? (neighbors.next || await nextShuffle()) : (neighbors.next || await neighborEpisode(1));
    } catch (e) { if (alive) exit(); return; }
    if (!alive) return;
    if (!nextItem) { await finishWithPicks(); return; }
    if (shouldAskStillWatching()) { showGuard('still'); return; }
    let left = 10;
    upnext.classList.remove('hidden');
    const render = () => {
      upnext.innerHTML = '';
      h('div', 'upnext-label', upnext).textContent = 'Up next in ' + left;
      h('div', 'upnext-title', upnext).textContent = episodeLabel(nextItem) + '   ' + nextItem.title;
      h('div', 'upnext-hint', upnext).textContent = 'OK to play now · Back to stop';
    };
    render();
    upnextTimer = setInterval(() => {
      left--;
      if (left <= 0) playNext(true);
      else render();
    }, 1000);
  }

  function playNext(auto) {
    clearInterval(upnextTimer);
    upnext.classList.add('hidden');
    if (auto && shouldAskStillWatching()) { showGuard('still'); return; }
    if (auto) noteAutoplay();
    else resetAutoplay();
    playEpisode(nextItem);
  }

  // Sleep and "Still watching?" share one card. Any key cancels a sleep
  // countdown; still-watching waits STILL_WAIT_MS and then stops.
  function showGuard(kind) {
    clearInterval(upnextTimer);
    clearInterval(guardTimer);
    upnext.classList.add('hidden');
    closePanel(false);
    // The card takes every key: nothing behind it may still look focused.
    if (seekTarget != null) {   // a pending seek would bring the OSD back over the card
      seekTarget = null;
      toggleClass(el, 'seeking', false);
      renderProgress(position);
    }
    cancelSubtitleSearch('hide');
    if (postplayPicker.isOpen) postplayPicker.close();
    hideOsd();
    toggleClass(el, 'guarded', true);
    guard = kind;
    guardIndex = 0;
    guardLeft = kind === 'still' ? Math.round(STILL_WAIT_MS / 1000) : SLEEP_COUNTDOWN_S;
    renderGuard();
    guardTimer = setInterval(() => {
      guardLeft--;
      if (guardLeft <= 0) {
        if (guard === 'still') { clearGuard(); exit(); }
        else stopForSleep();
      } else renderGuard();
    }, 1000);
  }

  function renderGuard() {
    guardEl.innerHTML = '';
    guardEl.classList.remove('hidden');
    if (guard === 'sleep') {
      h('div', 'upnext-label', guardEl).textContent = 'Sleeping in ' + guardLeft;
      h('div', 'upnext-title', guardEl).textContent = 'Press any key to keep watching';
      h('div', 'upnext-hint', guardEl).textContent = 'Playback stops when this reaches zero';
      return;
    }
    h('div', 'upnext-label', guardEl).textContent = 'Still watching?';
    const cont = h('div', 'opt', guardEl);
    cont.textContent = 'Continue';
    const stop = h('div', 'opt', guardEl);
    stop.textContent = 'Stop';
    toggleClass(cont, 'focus', guardIndex === 0);
    toggleClass(stop, 'focus', guardIndex === 1);
    h('div', 'upnext-hint', guardEl).textContent = 'Stops in ' + guardLeft + 's if you don\'t answer';
  }

  function clearGuard() {
    guard = '';
    toggleClass(el, 'guarded', false);
    clearInterval(guardTimer);
    guardTimer = 0;
    guardEl.classList.add('hidden');
  }

  function cancelSleep() {
    const atEnd = ended;
    clearGuard();
    clearSleep();
    toast('Sleep off');
    if (atEnd) offerNext();
  }

  function stopForSleep() {
    clearGuard();
    clearSleep();
    // Leave like Back: teardown reports progress once, the same as a normal stop.
    if (!ended && started && !paused) {
      player.pause();
      paused = true;
      markPaused(true);
    }
    exit();
  }

  function guardKey(action) {
    noteActivity();
    if (guard === 'sleep') { cancelSleep(); return true; }
    if (action === 'left' || action === 'up') { guardIndex = 0; renderGuard(); return true; }
    if (action === 'right' || action === 'down') { guardIndex = 1; renderGuard(); return true; }
    if (action === 'enter') {
      const stop = guardIndex === 1;
      clearGuard();
      if (stop) exit();
      else { resetAutoplay(); playEpisode(nextItem); }
      return true;
    }
    if (action === 'back' || action === 'stop') { clearGuard(); exit(); return true; }
    return true;
  }

  // ⏮ / ⏭, from the remote keys or the buttons beside Play/Pause.
  function prevEpisode() {
    if (together) toast('Not while watching together');
    else if (neighbors.prev) playEpisode(neighbors.prev);
    else toast('This is the first episode');
  }
  function nextEpisode() {
    if (together && together.syncplay) {
      if (!link) { toast('Joining the group…'); return; }
      const plan = link.advance(neighbors.next ? neighbors.next.ratingKey : null);
      if (!plan || plan.kind === 'stop') toast('This is the last episode');
    } else if (together) toast('Not while watching together');
    else if (neighbors.next) playEpisode(neighbors.next);
    else toast('This is the last episode');
  }

  // Keep the quality and the track languages the user was watching with.
  function playEpisode(ep) {
    clearInterval(upnextTimer);
    const langs = {
      audio: langOf(audioStream),
      sub: subStream ? langOf(subStream) : null,
      subForced: !!(subStream && subStream.forced),
    };
    const opts = { offset: 0, quality: requestedQuality, langs };
    if (shuffleState) {
      const played = shuffleState.played.slice();
      const id = String(ep.ratingKey || '');
      if (id && played.indexOf(id) < 0) played.push(id);
      opts.shuffle = { showKey: shuffleState.showKey, played, rewatch: shuffleState.rewatch };
    }
    router.replace(PlayerScreen(ep, opts));
  }

  // Another file of the same title, from the same point and in the same languages.
  function switchVersion(i) {
    const langs = {
      audio: langOf(audioStream),
      sub: subStream ? langOf(subStream) : null,
      subForced: !!(subStream && subStream.forced),
    };
    rememberVersion(item, i);
    router.replace(PlayerScreen(item, { offset: position, quality: requestedQuality, mediaIndex: i, langs }));
  }

  function exit() {
    router.back();
  }

  function teardown() {
    if (!alive) return;
    alive = false;
    cancelSubtitleSearch('hide');
    stopSubtitleFetch();
    // What was playing last (after any up-next episodes): the show's page goes back to it.
    if (item && item.type === 'episode') {
      session.lastPlayed = {
        key: item.ratingKey, season: item.parentRatingKey, show: item.grandparentRatingKey,
        finished: !!duration && position >= duration * 0.9,
      };
    }
    if (started && position < duration) report('stopped');
    [osdTimer, subTimer, signTimer, toastTimer].forEach(clearTimeout);
    dropThumbs();
    clearInterval(timelineTimer);
    clearInterval(upnextTimer);
    clearInterval(guardTimer);
    clearInterval(sleepClock);
    clearInterval(cueTimer);
    clearInterval(clockTimer);
    clearTimeout(followTimer);
    player.setRate(1);
    player.destroy();
    if (link) link.close({ leave: !handoff });
    if (hlsStarted) session.server.stopTranscode(playSession);
    document.documentElement.classList.remove('playing');
    setScreenSaver(true);
    document.removeEventListener('visibilitychange', onVisibility);
    clearTimeout(resumeTimer);
    resumeTimer = setTimeout(() => background(true), 800);
  }

  function onVisibility() {
    if (document.hidden) {
      if (started && !paused) togglePause();
      player.suspend();
    } else {
      player.restore();
    }
  }

  return {
    el,
    name: 'player',
    onShow() {
      document.documentElement.classList.add('playing');
      setScreenSaver(false);
      document.addEventListener('visibilitychange', onVisibility);
      clearTimeout(resumeTimer);
      background(false);
      renderTitles();
      if (!started) start();
      clearInterval(sleepClock);
      sleepClock = setInterval(() => {
        if (!alive || guard || ended) return;
        if (sleepDue(Date.now())) {
          if (together && together.syncplay) stopForSleep();
          else showGuard('sleep');
        }
      }, 1000);
    },
    onKey(action) {
      if (playbackFailed()) {
        if (action === 'back' || action === 'stop') exit();
        return true;
      }
      if (guard) return guardKey(action);
      noteActivity();
      if (!upnext.classList.contains('hidden')) {
        if (action === 'enter') { playNext(false); return true; }
        if (action === 'back' || action === 'stop') { exit(); return true; }
        return true;
      }
      if (ended) {
        if (action === 'back' || action === 'stop') exit();
        else if (postplayPicker.isOpen && (action === 'up' || action === 'down' || action === 'enter')) postplayPicker.onKey(action);
        return true;
      }
      if (panelPage) return panelKey(action);
      switch (action) {
        case 'enter':
          if (seekTarget != null) commitSeek();
          else if (osdCol === ppCol) togglePause();
          else if (osdCol >= 0) openOsdCol(osdCol);
          // The skip button takes OK while it's showing, like other players
          // (Play/Pause still pauses). A focused pill takes OK instead.
          else if (activeMarker && !paused) skipMarker();
          else if (el.classList.contains('osd-on') || paused) togglePause();
          else showOsd();
          return true;
        case 'playpause': if (seekTarget != null) commitSeek(); else togglePause(); return true;
        case 'play': if (paused) togglePause(); return true;
        case 'pause': if (!paused) togglePause(); return true;
        case 'left':
          if (osdCol >= 0) { osdCol = stepOsd(-1); paintOsdFocus(); showOsd(true); return true; }
          seekBy(-1); return true;
        case 'right':
          if (osdCol >= 0) { osdCol = stepOsd(1); paintOsdFocus(); showOsd(true); return true; }
          seekBy(1); return true;
        case 'rw': seekBy(-1, true); return true;
        case 'ff': seekBy(1, true); return true;
        case 'prev': prevEpisode(); return true;
        case 'next': nextEpisode(); return true;
        case 'info': showOsd(); return true;
        case 'up':
          if (osdCol >= 0) { osdCol = -1; paintOsdFocus(); showOsd(); return true; }
          showOsd(); return true;
        case 'down':
          if (!part || !started || playbackFailed()) return true;
          if (seekTarget != null) return true;   // OK still commits the seek: keep the bar focused
          if (osdCol < 0) { osdCol = ppCol; paintOsdFocus(); showOsd(true); return true; }
          if (osdCol === ppCol) { openOsdCol(osdCol); return true; }
          if (osdBtns[osdCol] === prevBtn || osdBtns[osdCol] === nextBtn) return true;
          openOsdCol(osdCol); return true;
        // Green on remotes that have colour keys; CH ▲/▼ on the ones that don't.
        case 'green': case 'pageup': case 'pagedown': if (part) toggleSubtitles(); return true;
        case 'stop': exit(); return true;
        case 'back':
          if (seekTarget != null) {
            seekTarget = null; toggleClass(el, 'seeking', false); renderProgress(position); showOsd();
            drainRemote();   // a friend's command waited for the preview to close
            return true;
          }
          if (osdCol >= 0) { osdCol = -1; paintOsdFocus(); showOsd(); return true; }
          if (el.classList.contains('osd-on') && !paused) { hideOsd(); return true; }
          exit();
          return true;
      }
      return true;
    },
    onHide() {},
    destroy: teardown,
  };
}
