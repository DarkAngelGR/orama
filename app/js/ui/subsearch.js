// Search for subtitles, then ask the server to download the one the user picks.
// Both the detail page and the player's track list use this. Back closes the
// language list, the results, and the "Searching…" / "Downloading…" row, and
// that cancels the request. A newer track change, a hidden screen, or the end
// of playback invalidates the same token so a late answer is never applied.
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

async function waitForSubtitle(server, item, mediaId, itemId, before, language, still, signal) {
  try {
    for (let i = 0; i < 8; i++) {
      await delay(i ? 1500 : 800, signal);
      if (!still()) return null;
      try { server.invalidate(); } catch (e) { /* a server with no cache */ }
      const full = await server.metadata(itemId);
      if (!still()) return null;
      const merged = mergeRefreshedItem(item, full, mediaId);
      const stream = newSubtitleStream(streamsOf(partOf(merged, mediaId), 3), before, language);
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
  const signal = run.signal;

  function closePicker() {
    if (!picker) return;
    picker.onClose = null;
    if (picker.isOpen) picker.close();
  }

  // Retire this run. restore puts focus back on the subtitle row that opened it.
  function finish(restore) {
    if (!op.current(run.token)) return;
    stopHook = null;
    op.invalidate();
    hideNotice();
    closePicker();
    if (restore && onCancel) onCancel();
  }

  stopHook = (reason) => {
    hideNotice();
    closePicker();
    if (reason === 'back' && onCancel) onCancel();
  };

  const back = () => cancelSubtitleSearch('back');
  const langs = subtitleSearchLanguages(audioLang).map(l => ({ label: l.label, value: l.id, on: l.on }));
  picker.open('Subtitle language', langs, code => { search(code); }, back);

  function pending(title) {
    if (!still()) return;
    // The only row cancels, so it says so rather than looking like a choice.
    picker.open(title, [{ label: 'Cancel', value: null }], back, back);
  }

  async function search(code) {
    if (!still()) return;
    const title = 'Searching for ' + languageLabel(code) + ' subtitles…';
    pending(title);
    let hits;
    try {
      hits = await server.searchSubtitles(item, code, { signal, itemId });
    } catch (e) {
      if (!still()) return;
      finish(true);
      notice(subtitleSearchError(e), 8000);
      return;
    }
    if (!still()) return;
    hideNotice();
    if (!hits || !hits.length) {
      finish(true);
      notice('No ' + languageLabel(code) + ' subtitles found', 6000);
      return;
    }
    picker.open(languageLabel(code) + ' subtitles', hits.map((hit, i) => ({
      label: subtitleHitLabel(hit), value: i,
    })), i => { download(hits[i], code); }, back);
  }

  async function download(hit, code) {
    if (!still() || !hit) return;
    const title = 'Downloading ' + languageLabel(code) + ' subtitles…';
    pending(title);
    try {
      const before = externalSubtitleKeys(streamsOf(partOf(item, mediaId), 3));
      await server.downloadSubtitle(item, hit, { signal, itemId });
      const found = await waitForSubtitle(server, item, mediaId, itemId, before, hit.language || code, still, signal);
      if (!still()) return;
      if (!found) {
        finish(true);
        notice(subtitleDownloadUnconfirmed(), 8000);
        return;
      }
      finish(false);
      await onAdded(found);
      if (!alive() || seq !== searchSeq) return;
      notice(languageLabel(code) + ' subtitles added', 5000);
    } catch (e) {
      if (!still()) return;
      finish(true);
      notice(subtitleSearchError(e), 8000);
    }
  }
}
