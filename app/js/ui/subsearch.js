// Search for subtitles, then ask the server to download the one the user picks.
// Both the detail page and the player's track list use this. The flow is
// hierarchical: language → results → download. Back/Left steps up one level
// instead of always closing. A pending search or download can be cancelled
// without leaving the flow. Each stage has its own validity token so a late
// answer or rejection cannot reopen a list, apply a track, or steal focus
// after the user cancelled that stage or started another.
//
// Aborting the TV's wait does not always stop the server. A cancelled download
// may still write the file. The next attempt snapshots current external tracks
// first, and a same-language result is accepted only when it can be told apart
// from another new track. If two new tracks of that language appear and neither
// matches the picked title, the wait keeps going rather than guessing.
import { notice, hideNotice } from './notice.js';
import { languageLabel, subtitleSearchLanguages } from '../player/subprefs.js';
import { streamsOf } from '../player/options.js';
import {
  subtitleHitLabel, subtitleSearchError, newSubtitleStream, externalSubtitleKeys,
  subtitleItemId, mergeRefreshedItem, subtitleDownloadUnconfirmed, createSearchOp,
} from '../plex/subtitles.js';

const op = createSearchOp();
let stopHook = null;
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
  const media = medias.find(m => mediaId != null && String(m.id) === String(mediaId)) || medias[0];
  return media && media.Part && media.Part[0];
}

async function snapshotExternals(server, item, mediaId, itemId, still) {
  try { server.invalidate(); } catch (e) { /* a server with no cache */ }
  if (!still()) return null;
  try {
    const full = await server.metadata(itemId);
    if (!still()) return null;
    const merged = mergeRefreshedItem(item, full, mediaId);
    return {
      item: merged,
      keys: externalSubtitleKeys(streamsOf(partOf(merged, mediaId), 3)),
    };
  } catch (e) {
    if (!still()) return null;
    return {
      item,
      keys: externalSubtitleKeys(streamsOf(partOf(item, mediaId), 3)),
    };
  }
}

async function waitForSubtitle(server, item, mediaId, itemId, before, language, hit, still, signal) {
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
        if (e && e.name === 'AbortError') return null;
        if (!still()) return null;
        continue;
      }
      if (!still()) return null;
      const merged = mergeRefreshedItem(item, full, mediaId);
      const stream = newSubtitleStream(streamsOf(partOf(merged, mediaId), 3), before, language, hit);
      if (stream) return { item: merged, stream };
    }
  } catch (e) {
    if (e && e.name === 'AbortError') return null;
    throw e;
  }
  return null;
}

// Drop whatever search is in flight. 'back' is the user; anything else is the
// screen going away or a newer track/version choice.
export function cancelSubtitleSearch(reason) {
  op.invalidate();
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
  const run = op.start();
  const seq = ++searchSeq;
  const itemId = subtitleItemId(item, (item.Media || []).find(m => mediaId != null && String(m.id) === String(mediaId)));
  const still = () => alive() && op.current(run.token);

  let stage = 0;
  let stageAbort = null;
  let langCode = '';
  let hits = [];
  let hitIndex = 0;
  let view = 'languages';

  function abortStage() {
    stage += 1;
    if (stageAbort) {
      stageAbort.abort();
      stageAbort = null;
    }
  }

  function beginStage() {
    abortStage();
    stageAbort = typeof AbortController !== 'undefined' ? new AbortController() : null;
    return { id: stage, signal: stageAbort ? stageAbort.signal : undefined };
  }

  function stageAlive(id) {
    return still() && id === stage;
  }

  function closePicker() {
    if (!picker) return;
    picker.onClose = null;
    if (picker.isOpen) picker.close();
  }

  // Retire this run. restore puts focus back on the subtitle row that opened it.
  function finish(restore) {
    if (!op.current(run.token)) return;
    stopHook = null;
    abortStage();
    op.invalidate();
    hideNotice();
    closePicker();
    if (restore && onCancel) onCancel();
  }

  stopHook = (reason) => {
    abortStage();
    hideNotice();
    closePicker();
    if (reason === 'back' && onCancel) onCancel();
  };

  const leave = () => cancelSubtitleSearch('back');

  function languages() {
    return subtitleSearchLanguages(audioLang).map(l => ({
      label: l.label, value: l.id, on: langCode ? l.id === langCode : l.on,
    }));
  }

  function showLanguages() {
    if (!still()) return;
    view = 'languages';
    hideNotice();
    picker.open('Subtitle language', languages(), code => { search(code); }, leave);
  }

  function showResults() {
    if (!still()) return;
    view = 'results';
    hideNotice();
    const rows = [{ label: 'Change language', value: 'change' }].concat(hits.map((hit, i) => ({
      label: subtitleHitLabel(hit), value: i, on: i === hitIndex,
    })));
    picker.open(languageLabel(langCode) + ' subtitles', rows, value => {
      if (value === 'change') { showLanguages(); return; }
      hitIndex = value;
      download(hits[value], langCode);
    }, showLanguages);
  }

  function showSearchProblem(title) {
    if (!still()) return;
    view = 'problem';
    picker.open(title, [
      { label: 'Try again', value: 'retry', on: true },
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
    if (!still() || view !== 'searching') return;
    abortStage();
    showLanguages();
  }

  function cancelDownload() {
    if (!still() || view !== 'downloading') return;
    abortStage();
    showResults();
    notice('Download canceled. The server may still add it.', 6000);
  }

  showLanguages();

  async function search(code) {
    if (!still() || !code) return;
    langCode = code;
    const job = beginStage();
    view = 'searching';
    pending('Searching for ' + languageLabel(code) + ' subtitles…', cancelSearch);
    let found;
    try {
      found = await server.searchSubtitles(item, code, { signal: job.signal, itemId });
    } catch (e) {
      if (!stageAlive(job.id)) return;
      showSearchProblem(subtitleSearchError(e));
      return;
    }
    if (!stageAlive(job.id)) return;
    hideNotice();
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
    const job = beginStage();
    view = 'downloading';
    pending('Downloading ' + languageLabel(code) + ' subtitles…', cancelDownload);
    try {
      const snap = await snapshotExternals(server, item, mediaId, itemId, () => stageAlive(job.id));
      if (!stageAlive(job.id) || !snap) return;
      await server.downloadSubtitle(item, hit, { signal: job.signal, itemId });
      const found = await waitForSubtitle(
        server, snap.item, mediaId, itemId, snap.keys, hit.language || code, hit,
        () => stageAlive(job.id), job.signal,
      );
      if (!stageAlive(job.id)) return;
      if (!found) {
        showResults();
        notice(subtitleDownloadUnconfirmed(), 8000);
        return;
      }
      finish(false);
      await onAdded(found);
      // Applying the track can reopen playback. A failed reopen must not be
      // covered by a success notice, and focus stays with the control that
      // opened Options.
      if (!alive() || seq !== searchSeq) return;
      notice(languageLabel(code) + ' subtitles added', 5000);
    } catch (e) {
      if (!stageAlive(job.id)) return;
      showResults();
      notice(subtitleSearchError(e), 8000);
    }
  }
}
