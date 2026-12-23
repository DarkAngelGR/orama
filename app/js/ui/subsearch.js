// Search for subtitles, then ask the server to download the one the user picks.
// Both the detail page and the player's track list use this. The flow is
// hierarchical: language → results → download. Back/Left steps up one level
// instead of always closing. A pending search or download can be cancelled
// without leaving the flow. Each stage has its own validity token so a late
// answer or rejection cannot reopen a list, apply a track, or steal focus
// after the user cancelled that stage or started another.
import { notice, hideNotice } from './notice.js';
import { languageLabel, subtitleSearchLanguages } from '../player/subprefs.js';
import { streamsOf } from '../player/options.js';
import { key } from '../util/lang.js';
import {
  subtitleHitRow, subtitleSearchError, newSubtitleStream, externalSubtitleKeys,
  subtitleItemId, mergeRefreshedItem, subtitleDownloadUnconfirmed, createSearchOp,
} from '../plex/subtitles.js';

let stopHook = null;
// A canceled request can still write on the server. Providers do not expose
// the resulting track ID, so a later download must distinguish its own track
// from older attempts for this item and language, even if the picker reopened.
const unconfirmedDownloads = new WeakMap();
// Bumped by every new search. The search retires its token before applying the
// download (applying picks a track, which cancels searches), so the closing
// notice checks this instead.
let searchSeq = 0;

function delay(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) {
      const err = new Error('aborted');
      err.name = 'AbortError';
      reject(err);
      return;
    }
    const t = setTimeout(() => {
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(t);
      const err = new Error('aborted');
      err.name = 'AbortError';
      reject(err);
    };
    if (signal) signal.addEventListener('abort', onAbort);
  });
}

function partOf(item, mediaId) {
  const medias = (item && item.Media) || [];
  const media = mediaId == null ? medias[0] : medias.find(m => String(m.id) === String(mediaId));
  return media && media.Part && media.Part[0];
}

async function snapshotExternals(server, item, mediaId, itemId, still) {
  try { server.invalidate(); } catch (e) { /* a server with no cache */ }
  if (!still()) return null;
  try {
    const full = await server.metadata(itemId);
    if (!still()) return null;
    const merged = mergeRefreshedItem(item, full, mediaId);
    const part = partOf(merged, mediaId);
    return {
      item: part ? merged : item,
      keys: externalSubtitleKeys(streamsOf(part || partOf(item, mediaId), 3)),
    };
  } catch (e) {
    if (!still()) return null;
    return {
      item,
      keys: externalSubtitleKeys(streamsOf(partOf(item, mediaId), 3)),
    };
  }
}

async function waitForSubtitle(server, item, mediaId, itemId, before, { language, hit, manual, still, signal }) {
  let latest = item;
  let failedRead = false;
  try {
    for (let i = 0; i < 8; i++) {
      await delay(i ? 1500 : 800, signal);
      if (!still()) return null;
      try { server.invalidate(); } catch (e) { /* a server with no cache */ }
      // metadata() does not take this signal. A cancelled wait can still see
      // an in-flight read; the caller must ignore it unless this stage is live.
      let full;
      try {
        full = await server.metadata(itemId);
      } catch (e) {
        if (!still()) return null;
        if (failedRead) throw e;
        failedRead = true;
        continue;
      }
      if (!still()) return null;
      failedRead = false;
      const merged = mergeRefreshedItem(item, full, mediaId);
      const part = partOf(merged, mediaId);
      if (!part) continue;
      latest = merged;
      if (manual) continue;
      const stream = newSubtitleStream(streamsOf(part, 3), before, language, hit);
      if (stream) return { item: merged, stream };
    }
  } catch (e) {
    if (e && e.name === 'AbortError') return null;
    throw e;
  }
  if (!manual) return null;
  const tracks = streamsOf(partOf(latest, mediaId), 3);
  return { item: latest, stream: null, focus: newSubtitleStream(tracks, before, language) };
}

// Drop whatever search is in flight. 'back' is the user; anything else is the
// screen going away or a newer track/version choice.
export function cancelSubtitleSearch(reason) {
  const fn = stopHook;
  stopHook = null;
  if (fn) fn(reason || 'hide');
}

export function openSubtitleSearch({ picker, server, item, mediaId, audioLang, alive, onAdded, onCancel }) {
  if (!alive()) return;
  cancelSubtitleSearch('replaced');
  if (!server || typeof server.searchSubtitles !== 'function' || typeof server.downloadSubtitle !== 'function') {
    notice('Subtitle search isn\'t available on this server', 6000);
    return;
  }
  const seq = ++searchSeq;
  const itemId = subtitleItemId(item, (item.Media || []).find(m => mediaId != null && String(m.id) === String(mediaId)));
  const still = () => alive() && stopHook === stop;
  const stage = createSearchOp();

  let downloadStarted = null;
  let langCode = '';
  let hits = [];
  let hitIndex = 0;

  function rememberUnconfirmed() {
    if (!downloadStarted) return;
    const { target, id } = downloadStarted;
    let items = unconfirmedDownloads.get(server);
    if (!items) unconfirmedDownloads.set(server, items = new Map());
    let attempts = items.get(target);
    if (!attempts) items.set(target, attempts = new Set());
    attempts.add(id);
    downloadStarted = null;
  }

  function stop(reason) {
    stage.invalidate();
    rememberUnconfirmed();
    hideNotice();
    picker.onClose = null;
    if (picker.isOpen) picker.close();
    if (reason === 'back' && onCancel) onCancel();
  }

  stopHook = stop;
  const leave = () => cancelSubtitleSearch('back');

  function languages() {
    return subtitleSearchLanguages(audioLang).map(l => ({
      label: l.label, value: l.id, on: langCode ? l.id === langCode : l.on,
    }));
  }

  function showLanguages() {
    if (!still()) return;
    hideNotice();
    picker.open('Subtitle language', languages(), code => { search(code); }, leave);
  }

  function showResults() {
    if (!still()) return;
    hideNotice();
    const rows = [{ label: 'Change language', value: 'change' }].concat(hits.map((hit, i) => ({
      ...subtitleHitRow(hit, i), value: i, focus: i === hitIndex,
    })));
    picker.open(languageLabel(langCode) + ' subtitles', rows, value => {
      if (value === 'change') { showLanguages(); return; }
      hitIndex = value;
      download(hits[value], langCode);
    }, showLanguages);
  }

  function showSearchProblem(title) {
    if (!still()) return;
    picker.open(title, [
      { label: 'Try again', value: 'retry' },
      { label: 'Change language', value: 'change' },
    ], value => {
      if (value === 'retry') search(langCode);
      else showLanguages();
    }, showLanguages);
  }

  function pending(title, onCancelStage) {
    if (!still()) return;
    hideNotice();
    picker.open(title, [{ label: 'Cancel', value: null }], onCancelStage, onCancelStage);
  }

  function cancelSearch() {
    if (!still()) return;
    stage.invalidate();
    showLanguages();
  }

  function cancelDownload() {
    if (!still()) return;
    stage.invalidate();
    const sent = !!downloadStarted;
    rememberUnconfirmed();
    showResults();
    if (sent) notice('Download canceled. The server may still add it.', 6000);
  }

  showLanguages();

  async function search(code) {
    if (!still() || !code) return;
    langCode = code;
    const { token, signal } = stage.start();
    pending('Searching · ' + languageLabel(code), cancelSearch);
    let found;
    try {
      found = await server.searchSubtitles(item, code, { signal, itemId });
    } catch (e) {
      if (!still() || !stage.current(token)) return;
      showSearchProblem('Search failed');
      notice(subtitleSearchError(e), 8000);
      return;
    }
    if (!still() || !stage.current(token)) return;
    if (!found || !found.length) {
      hits = [];
      hitIndex = 0;
      showSearchProblem('No ' + languageLabel(code) + ' subtitles found');
      return;
    }
    hits = found;
    hitIndex = 0;
    showResults();
  }

  async function download(hit, code) {
    if (!still() || !hit) return;
    const { token, signal } = stage.start();
    const current = () => still() && stage.current(token);
    pending('Downloading · ' + languageLabel(code), cancelDownload);
    const language = hit.language || code;
    const target = JSON.stringify([String(itemId), key(language)]);
    const id = hit.id || hit.key;
    const items = unconfirmedDownloads.get(server);
    const attempts = items && items.get(target);
    const manual = !!attempts && (attempts.size > 1 || !id || !attempts.has(id));
    let found;
    let accepted = false;
    try {
      const snap = await snapshotExternals(server, item, mediaId, itemId, current);
      if (!current() || !snap) return;
      downloadStarted = { target, id };
      await server.downloadSubtitle(item, hit, { signal, itemId });
      accepted = true;
      if (!current()) return;
      found = await waitForSubtitle(server, snap.item, mediaId, itemId, snap.keys, {
        language, hit, manual, still: current, signal,
      });
    } catch (e) {
      if (!current()) return;
      // An explicit client error rejected the request. A timeout or server
      // error can still leave the eventual outcome unknown.
      if (!accepted && e && e.status >= 400 && e.status < 500) downloadStarted = null;
      else rememberUnconfirmed();
      showResults();
      notice(subtitleSearchError(e), 8000);
      return;
    }
    if (!current()) return;
    if (!found) {
      rememberUnconfirmed();
      showResults();
      notice(subtitleDownloadUnconfirmed(), 8000);
      return;
    }
    downloadStarted = null;
    cancelSubtitleSearch('applied');
    try {
      const applied = await onAdded(found);
      // Applying the track can reopen playback. A failed reopen must not be
      // covered by a success notice, and focus stays with the control that
      // opened Options.
      if (!alive() || seq !== searchSeq) return;
      if (applied === false) {
        notice(subtitleDownloadUnconfirmed(), 8000);
        return;
      }
      notice(found.stream ? languageLabel(code) + ' subtitles added' : 'Choose a track from the refreshed subtitle list', 5000);
    } catch (e) {
      if (alive() && seq === searchSeq) notice('Couldn\'t select the downloaded subtitle', 8000);
    }
  }
}
