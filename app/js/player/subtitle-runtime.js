import { asTimeout } from '../plex/client.js';
import { log, warn } from '../util/log.js';
import { isEmbeddedText, isSidecarText } from './decide.js';
import { subOffset, setSubOffset } from './subprefs.js';
import { parseSubtitles, CueTrack, cleanCue, NO_CUE } from './subtitles.js';

const FETCH_TIMEOUT = 15000;
const REFRESH_WAIT = 6000;
const CUE_POLL = 120;

function subBodyOk(text) {
  const t = String(text || '').replace(/^\uFEFF/, '').trim();
  if (!t || t.charAt(0) === '<' || t.charAt(0) === '{' || t.indexOf('#EXTM3U') === 0) return false;
  return /-->/.test(t) || /\[Script Info\]/.test(t) || /Dialogue:/.test(t);
}

async function fetchSubtitle(url, run) {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), FETCH_TIMEOUT) : 0;
  run.cancel = () => {
    clearTimeout(timer);
    if (ctrl) ctrl.abort();
  };
  try {
    const response = await fetch(url, { signal: ctrl ? ctrl.signal : undefined, redirect: 'error' });
    if (!response.ok) {
      const error = new Error('Plex answered ' + response.status);
      error.status = response.status;
      throw error;
    }
    const text = await response.text();
    const type = response.headers && response.headers.get && response.headers.get('content-type');
    return { text, type };
  } finally {
    clearTimeout(timer);
    run.cancel = null;
  }
}

// A selection owns its fetch or refresh wait and all cue timers. Clearing it
// also invalidates callbacks on TVs that cannot abort a request.
export function createSubtitleRuntime({ time, showText, showSigns, notify, onRefresh, onEmbeddedFailure }) {
  let active = null;
  let loaded = null;
  let poll = 0;
  let signTimer = 0;
  let textTimer = 0;
  const refreshes = new Map();

  function showCue(cue) {
    showText(cue.text);
    showSigns(cue.top);
  }

  function reset({ keepTrack = false } = {}) {
    const previous = active;
    active = null;
    if (previous && previous.cancel) previous.cancel();
    if (!keepTrack) loaded = null;
    clearInterval(poll);
    clearTimeout(textTimer);
    clearTimeout(signTimer);
    showCue(NO_CUE);
  }

  async function refresh(run, server, item, stream) {
    const id = String(stream.id);
    let attempt = refreshes.get(id);
    try {
      if (!attempt) {
        notify('Subtitle file changed on the server, reloading it…');
        // Keep the server request across a seek. Only an active selection can
        // finish waiting and read or apply the refreshed metadata.
        const ready = Promise.resolve().then(() => server.refresh(item.ratingKey)).then(() => Date.now() + REFRESH_WAIT);
        attempt = { ready, done: false };
        refreshes.set(id, attempt);
      }
      const readyAt = await attempt.ready;
      if (active !== run) return;
      await new Promise(resolve => {
        const timer = setTimeout(resolve, Math.max(0, readyAt - Date.now()));
        run.cancel = () => { clearTimeout(timer); resolve(); };
      });
      run.cancel = null;
      if (active !== run) return;
      server.invalidate();
      const fresh = await server.metadata(item.ratingKey);
      if (active !== run) return;
      attempt.done = true;
      onRefresh(stream, fresh);
    } catch (e) {
      if (active !== run) return;
      if (attempt) attempt.done = true;
      notify('Couldn\'t reload the subtitles (' + e.message + ')');
    }
  }

  function startPolling(run, track) {
    poll = setInterval(() => {
      if (active !== run) return;
      const ms = time();
      // Positive offset shows each line later, so look up an earlier time.
      if (ms != null) showCue(track.at(ms - run.offset));
    }, CUE_POLL);
  }

  async function load(run, server, item, mediaIndex) {
    // Even an empty URL list must finish after the playback open hands off.
    await Promise.resolve();
    if (active !== run) return false;
    const { stream, kind } = run;
    const external = kind === 'sidecar';
    let error = new Error('empty');
    let urls;
    try {
      urls = external ? [server.url(stream.key, { encoding: 'utf-8' })] : server.embeddedTextUrls(item, stream, mediaIndex);
    } catch (e) {
      urls = [];
      error = e;
    }
    for (const url of urls) {
      let cues;
      try {
        const { text, type } = await fetchSubtitle(url, run);
        if (active !== run) return false;
        if (!subBodyOk(text)) throw new Error('unreadable');
        cues = parseSubtitles(text, stream.codec, type);
      } catch (e) {
        if (active !== run) return false;
        error = asTimeout(e);
        continue;
      }
      if (!cues.length && !external) {
        error = new Error('empty');
        continue;
      }
      const track = new CueTrack(cues);
      loaded = { stream, kind, track };
      startPolling(run, track);
      log('subtitles loaded', stream.displayTitle, cues.length + ' cues');
      if (!cues.length) {
        notify('These subtitles are empty or unreadable');
        return false;
      }
      return true;
    }
    if (!external) {
      warn('embedded subtitle fetch failed', error.message);
      notify('Couldn\'t read the subtitles, so they\'re being burned in');
      onEmbeddedFailure(stream);
      return false;
    }
    warn('subtitle fetch failed', error.message);
    const attempt = refreshes.get(String(stream.id));
    if ([400, 404, 500].indexOf(error.status) >= 0 && typeof server.refresh === 'function' && !(attempt && attempt.done)) {
      await refresh(run, server, item, stream);
    } else {
      notify('Couldn\'t load the subtitles (' + error.message + ')');
    }
    return false;
  }

  function select({ server, item, mediaIndex, stream, mode, burned }) {
    const embedded = isEmbeddedText(stream);
    let kind = null;
    if (isSidecarText(stream)) kind = 'sidecar';
    else if (embedded && !burned) {
      if (mode === 'direct') kind = 'native';
      else if (server && typeof server.embeddedTextUrls === 'function') kind = 'embedded';
    }
    if (active && stream === active.stream && kind === active.kind) return;
    const reuse = loaded && loaded.stream === stream && loaded.kind === kind;
    reset({ keepTrack: reuse });
    if (!kind) return;
    const run = { stream, kind, offset: kind === 'native' ? 0 : subOffset(stream.id), cancel: null, ready: Promise.resolve(true) };
    active = run;
    if (reuse) startPolling(run, loaded.track);
    else if (kind !== 'native' && server) run.ready = load(run, server, item, mediaIndex);
  }

  function ready() {
    if (!active) return Promise.resolve(true);
    return active.ready || Promise.resolve(true);
  }

  function onNativeCue(text, duration) {
    if (!active || active.kind !== 'native') return;
    // Signs and dialogue arrive one line at a time and expire independently.
    const cue = cleanCue(text);
    if (cue.top) {
      clearTimeout(signTimer);
      showSigns(cue.text);
      if (duration > 0) signTimer = setTimeout(() => showSigns(''), duration);
    } else {
      clearTimeout(textTimer);
      showText(cue.text);
      if (duration > 0) textTimer = setTimeout(() => showText(''), duration);
    }
  }

  function setOffset(streamId, ms) {
    setSubOffset(streamId, ms);
    if (active && active.stream.id === streamId) active.offset = ms;
  }

  return { select, reset, onNativeCue, setOffset, ready };
}
