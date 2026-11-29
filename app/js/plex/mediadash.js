// MediaDash on the same machine as Plex or Jellyfin (port 8765). The TV only
// reads /api/tv/server and posts a few safe actions. No auth on the read.
import * as store from '../util/store.js';
import { session, ownsServer } from '../session.js';
import { enabled as kidsOn } from '../util/kids.js';
import { plexLanHost } from './watchlist.js';
import { asList, asObj } from '../util/shape.js';

export const DEFAULT_PORT = 8765;
const SEEN = 'mdSeen';
const LEVEL = 'mdLevel';
const MENTION_AFTER = 600; // a down/error service is worth a notice after 10 minutes

export function mode() { return store.get('mdMode', 'auto'); }
export function setMode(m) { store.set('mdMode', m === 'auto' ? undefined : m); }
export function manualUrl() { return store.get('mdUrl', ''); }
export function password() { return store.get('mdPassword', ''); }
export function setPassword(pw) { store.set('mdPassword', pw || undefined); }

export function setManualUrl(url) {
  let u = (url || '').trim().replace(/\/+$/, '');
  if (u && !/^https?:\/\//i.test(u)) u = 'http://' + u;
  if (u && !/:\d+$/.test(u.replace(/^https?:\/\//i, ''))) u += ':' + DEFAULT_PORT;
  store.set('mdUrl', u || undefined);
  if (u) setMode('manual');
  else if (mode() === 'manual') setMode('auto');
}

// Where to ask, in try order. Off and a manual address with nothing saved are empty.
export function candidates() {
  const m = mode();
  if (m === 'off') return [];
  if (m === 'manual') {
    const u = manualUrl();
    return u ? [u] : [];
  }
  const host = plexLanHost();
  return host ? ['http://' + host + ':' + DEFAULT_PORT] : [];
}

export function baseUrl() {
  return candidates()[0] || '';
}

// The rail, the screen and home notices. Settings stays available when the
// address is Off, so it can be turned back on.
export function shownNow() {
  return mode() !== 'off' && ownerNow();
}

export function settingsNow() {
  return ownerNow();
}

function ownerNow() {
  if (kidsOn()) return false;
  const s = session.server;
  return !!(s && s.owned === true);
}

export async function ensureOwner() {
  if (kidsOn() || !session.server) return false;
  if (typeof session.server.owned === 'boolean') return session.server.owned;
  try { return (await ownsServer()) === true; } catch (e) { return false; }
}

export async function ensureShown() {
  return (await ensureOwner()) && mode() !== 'off';
}

export function levelMark() {
  const level = store.get(LEVEL, '');
  return level === 'bad' || level === 'warn' ? level : '';
}

export class MediaDashError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status || 0;
  }
}

function where(base) {
  return String(base || '').replace(/^https?:\/\//, '');
}

async function call(path, { method = 'GET', body, headers = {}, timeout = 8000 } = {}) {
  const base = baseUrl();
  if (!base) throw new MediaDashError(mode() === 'off' ? 'MediaDash is off' : 'No local server address to try', 0);
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeout) : 0;
  let res;
  try {
    res = await fetch(base + path, {
      method,
      headers: Object.assign(body !== undefined ? { 'Content-Type': 'application/json' } : {}, headers),
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: ctrl ? ctrl.signal : undefined,
    });
  } catch (e) {
    throw new MediaDashError('Can\'t reach MediaDash at ' + where(base), 0);
  } finally {
    clearTimeout(timer);
  }
  let data = {};
  try {
    const parsed = await res.json();
    if (parsed != null) data = parsed;
  } catch (e) { /* empty or not JSON */ }
  if (res.status === 401) throw new MediaDashError('Wrong or missing MediaDash password', 401);
  if (res.status === 429) throw new MediaDashError('Too many wrong passwords, try again in a few minutes', 429);
  if (!res.ok) {
    const obj = asObj(data);
    throw new MediaDashError((obj && obj.error) || ('MediaDash answered ' + res.status), res.status);
  }
  return data;
}

export async function fetchServer() {
  const data = await call('/api/tv/server');
  if (!asObj(data) || data.product !== 'mediadash') throw new MediaDashError('That address isn\'t MediaDash', 0);
  if (data.level === 'ok' || data.level === 'warn' || data.level === 'bad' || data.level === 'updating') {
    store.set(LEVEL, data.level);
  }
  return data;
}

// action: restart | update | update_all | check_updates | test_indexers.
// opts.force is only for restarting Plex or Jellyfin while someone is watching.
export async function act(action, id, opts) {
  const headers = {};
  const pw = password();
  if (pw) headers['X-Password'] = pw;
  const body = { action };
  if (id) body.id = id;
  if (opts && opts.force) body.force = true;
  return call('/api/tv/action', { method: 'POST', body, headers });
}

export function freeLabel(bytes) {
  const n = Number(bytes);
  if (!isFinite(n) || n < 0) return '';
  const tb = n / 1099511627776;
  if (tb >= 1) {
    const whole = Math.abs(tb - Math.round(tb)) < 0.05;
    const shown = tb >= 10 || whole ? String(Math.round(tb)) : tb.toFixed(1);
    return shown + ' TB free';
  }
  const gb = n / 1073741824;
  if (gb >= 1) return (gb >= 10 || Math.abs(gb - Math.round(gb)) < 0.05 ? String(Math.round(gb)) : gb.toFixed(1)) + ' GB free';
  return Math.max(0, Math.round(n / 1048576)) + ' MB free';
}

export function uptimeLabel(seconds) {
  const n = Number(seconds);
  if (!isFinite(n) || n < 0) return '';
  let s = Math.floor(n);
  const d = Math.floor(s / 86400); s -= d * 86400;
  const h = Math.floor(s / 3600); s -= h * 3600;
  const m = Math.floor(s / 60);
  if (d) return 'up ' + d + 'd' + (h ? ' ' + h + 'h' : '');
  if (h) return 'up ' + h + 'h' + (m ? ' ' + m + 'm' : '');
  return 'up ' + Math.max(1, m) + 'm';
}

export function ago(since, nowSec) {
  const n = Number(since);
  if (!isFinite(n)) return '';
  const now = nowSec == null ? Date.now() / 1000 : nowSec;
  const s = Math.max(0, now - n);
  if (s < 45) return 'just now';
  if (s < 3600) return Math.round(s / 60) + 'm ago';
  if (s < 86400) return Math.round(s / 3600) + 'h ago';
  return Math.round(s / 86400) + 'd ago';
}

export function etaLabel(seconds) {
  const n = Number(seconds);
  if (!isFinite(n) || n < 0) return '';
  const s = Math.round(n);
  if (s < 60) return s + 's left';
  const m = Math.round(s / 60);
  if (m < 60) return m + 'm left';
  return Math.floor(m / 60) + 'h ' + (m % 60) + 'm left';
}

// "CPU 24%  ·  Memory 30%  ·  61°  ·  11 TB free  ·  up 23d  ·  2 playing"
export function systemLine(data) {
  const s = (data && data.system) || {};
  const bits = [];
  if (isFinite(Number(s.cpu))) bits.push('CPU ' + Math.round(Number(s.cpu)) + '%');
  if (isFinite(Number(s.mem))) bits.push('Memory ' + Math.round(Number(s.mem)) + '%');
  if (s.temp != null && isFinite(Number(s.temp))) bits.push(Math.round(Number(s.temp)) + '°');
  const disks = asList(s.disks);
  disks.forEach(d => {
    const free = freeLabel(d && d.free);
    if (!free) return;
    const name = disks.length > 1 ? String((d && d.name) || '').split('·')[0].trim() : '';
    bits.push(name ? name + ' ' + free : free);
  });
  const up = uptimeLabel(s.uptime_s);
  if (up) bits.push(up);
  const playing = Number(data && data.playing);
  if (playing > 0) bits.push(playing + ' playing');
  return bits.join('  ·  ');
}

// First down/error problem that has lasted 10 minutes and hasn't been shown
// for this id + since. Warn and a fresh outage stay quiet.
export function pendingProblem(data, nowSec) {
  const now = nowSec == null ? Date.now() / 1000 : nowSec;
  const seen = store.get(SEEN, {}) || {};
  for (const p of asList(data && data.problems)) {
    if (!p || (p.status !== 'down' && p.status !== 'error')) continue;
    const since = Number(p.since);
    if (!isFinite(since) || now - since < MENTION_AFTER) continue;
    const key = String(p.id) + ':' + p.since;
    if (seen[key]) continue;
    return p;
  }
  return null;
}

export function rememberProblem(p) {
  if (!p) return;
  const seen = Object.assign({}, store.get(SEEN, {}) || {});
  seen[String(p.id) + ':' + p.since] = 1;
  store.set(SEEN, seen);
}

export function problemNotice(p) {
  if (!p) return '';
  const name = p.name || 'Something';
  return name + (p.status === 'error' ? ' has an error' : ' is down') + ' · Server';
}

// One notice, or '' . Never throws: an unreachable MediaDash is a quiet skip.
export async function homeNotice() {
  if (!(await ensureShown())) return '';
  let data;
  try { data = await fetchServer(); } catch (e) { return ''; }
  const p = pendingProblem(data);
  if (!p) return '';
  rememberProblem(p);
  return problemNotice(p);
}
