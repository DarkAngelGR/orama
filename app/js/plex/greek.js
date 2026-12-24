// Greek subtitle availability from installed Jellyfin tracks or the companion
// route. Language metadata only: ell, gre, and "Greek, Modern (1453-)".
import { greek } from '../util/lang.js';

export function greekLabel(code) {
  return {
    full: 'Greek',
    forced: 'Greek forced',
    none: 'No Greek',
    unknown: 'Greek unknown',
  }[code] || 'Greek unknown';
}

function fromStreams(streams) {
  if (!streams || !streams.length) return 'unknown';
  const subs = streams.filter(s => s && (s.streamType === 3 || s.Type === 'Subtitle'));
  if (!subs.length) {
    return streams.some(s => s && (s.streamType || s.Type)) ? 'none' : 'unknown';
  }
  let full = false;
  let forced = false;
  let missing = false;
  subs.forEach(sub => {
    const language = sub.languageCode || sub.language || sub.Language;
    if (!language) { missing = true; return; }
    if (!greek(language)) return;
    if (sub.forced || sub.IsForced === true) forced = true;
    else full = true;
  });
  if (full) return 'full';
  if (missing) return 'unknown';
  if (forced) return 'forced';
  return 'none';
}

export function versionsFromItem(item) {
  const media = item && item.Media;
  if (!media || !media.length) return [{ index: 1, label: 'Version 1', greek: 'unknown' }];
  const multi = media.length > 1;
  return media.map((m, i) => {
    const part = m && m.Part && m.Part[0];
    let streams = part && part.Stream;
    if ((!streams || !streams.length) && !multi && item.Stream) streams = item.Stream;
    const container = m && m.container ? String(m.container) : '';
    const label = container && /^[A-Za-z0-9._-]{1,16}$/.test(container)
      ? 'Version ' + (i + 1) + ' (' + container + ')'
      : 'Version ' + (i + 1);
    return { index: i + 1, label: label, greek: fromStreams(streams) };
  });
}

export function versionsFromPayload(payload) {
  const rows = payload && payload.versions;
  if (!rows || !rows.length) {
    return [{ index: 1, label: 'Version 1', greek: (payload && payload.greek) || 'unknown' }];
  }
  return rows.map((row, i) => ({
    index: row.index || i + 1,
    label: row.label || ('Version ' + (i + 1)),
    greek: row.greek || 'unknown',
  }));
}

export function watchAttempt(watch) {
  if (!watch) return null;
  if (watch.attempt != null) return watch.attempt;
  if (watch.retry != null) return watch.retry;
  if (watch.tries != null) return watch.tries;
  return null;
}

export function watchMax(watch) {
  if (!watch) return null;
  if (watch.max_attempts != null) return watch.max_attempts;
  if (watch.max != null) return watch.max;
  if (watch.max_retries != null) return watch.max_retries;
  return null;
}

function watchContext(watch, base) {
  if (!watch) return '';
  let extra = '';
  if (watch.status === 'searching') {
    const attempt = watchAttempt(watch);
    const max = watchMax(watch);
    if (attempt != null && max != null) extra = 'Searching (' + attempt + '/' + max + ')';
    else if (watch.retry_scheduled || watch.next_retry_at || watch.next_retry || watch.scheduled) extra = 'Retry scheduled';
    else extra = 'Searching';
  } else if (watch.status === 'unavailable') {
    extra = 'Unavailable';
  } else if (watch.status === 'ready' && watch.matched_release) {
    extra = String(watch.matched_release);
  }
  if (!extra) return '';
  if (base && base.indexOf(extra) !== -1) return '';
  return extra;
}

export function summary(versions, watch) {
  const base = (versions || []).map(v => (v.label || 'Version') + ': ' + greekLabel(v.greek)).join(' · ');
  const extra = watchContext(watch, base);
  if (!extra) return base;
  return base ? base + ' · ' + extra : extra;
}
