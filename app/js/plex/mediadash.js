// MediaDash on the same machine as Plex or Jellyfin (port 8765). The TV only
// reads /api/tv/server and posts a few safe actions. No auth on the read.
import * as store from '../util/store.js';
import { session, ownsServer, onSignOut } from '../session.js';
import { enabled as kidsOn } from '../util/kids.js';
import { plexLanHost } from './watchlist.js';
import { asList, asObj } from '../util/shape.js';

export const DEFAULT_PORT = 8765;
const SEEN = 'mdSeen';
const LEVEL = 'mdLevel';
const PASSWORDS = 'mdPasswords';
const LOCKOUTS = 'mdLockouts';
const LOCK_MS = 5 * 60 * 1000;
const MENTION_AFTER = 600; // a down/error service is worth a notice after 10 minutes
// Typed in Server settings, kept until an action with it succeeds. Not on disk.
const pendingPasswords = new Map();
onSignOut(() => pendingPasswords.clear());
// Home's "at most every 5 minutes", one clock per MediaDash origin.
const polledAt = new Map();

const modeWatchers = [];
export function onMode(fn) {
  modeWatchers.push(fn);
  return () => {
    const at = modeWatchers.indexOf(fn);
    if (at >= 0) modeWatchers.splice(at, 1);
  };
}
function modeChanged() {
  modeWatchers.forEach(fn => { try { fn(); } catch (e) { /* a rail can outlive its screen */ } });
}

export function mode() { return store.get('mdMode', 'auto'); }
export function setMode(m) { store.set('mdMode', m === 'auto' ? undefined : m); modeChanged(); }
export function manualUrl() { return store.get('mdUrl', ''); }

// The signed-in profile. A Home switch changes this, so a saved password stays put.
export function accountKey() {
  return String((session.user && session.user.uuid) || session.token || '');
}

// scheme://host:port, nothing after it. Passwords do not travel across origins.
export function originOf(base) {
  const m = /^(https?:\/\/[^/?#]+)/i.exec(String(base || '').trim());
  return m ? m[1].toLowerCase() : '';
}

function passwordKey(base) {
  const id = accountKey();
  const origin = originOf(base || baseUrl());
  if (!id || !origin) return '';
  return id + '\n' + origin;
}

function passwordMap() {
  const raw = store.get(PASSWORDS, {});
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
}

// Only the password saved for this owner and this MediaDash origin.
export function password() {
  const key = passwordKey();
  if (!key) return '';
  const value = passwordMap()[key];
  return typeof value === 'string' ? value : '';
}

export function setPassword(pw) {
  const key = passwordKey();
  if (!key) return;
  const map = Object.assign({}, passwordMap());
  if (pw) map[key] = String(pw);
  else delete map[key];
  store.set(PASSWORDS, Object.keys(map).length ? map : undefined);
}

export function clearPassword() { setPassword(''); }

export function clearPasswords() {
  store.set(PASSWORDS, undefined);
  store.set('mdPassword', undefined);
  pendingPasswords.clear();
}

export function pendingPassword() {
  const key = passwordKey();
  return key ? (pendingPasswords.get(key) || '') : '';
}

// Memory only. The saved password changes when an action with this one succeeds.
export function setPendingPassword(pw) {
  const key = passwordKey();
  if (!key) return;
  if (pw) pendingPasswords.set(key, String(pw));
  else pendingPasswords.delete(key);
}

// What the next action should send: the typed one, otherwise the saved one.
export function credential() {
  return pendingPassword() || password();
}

// '' clears, null leaves the saved password, a string saves the one just used.
export function settlePassword(used, err) {
  const decision = passwordToStore(used, err);
  if (decision === '') {
    // Clear only the credential that was rejected: a mistyped new password
    // must not take the working saved one with it.
    if (used && used === pendingPassword()) setPendingPassword('');
    if (used && used === password()) clearPassword();
    return;
  }
  if (decision) {
    setPassword(decision);
    setPendingPassword('');
  }
}

export function forgetPassword() {
  setPendingPassword('');
  clearPassword();
}

function lockoutMap() {
  const raw = store.get(LOCKOUTS, {});
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
}

// 5 minutes from a 429 lockout, for this MediaDash origin, whichever screen asked.
export function noteLockout(base, now) {
  const origin = originOf(base || baseUrl());
  if (!origin) return;
  const map = Object.assign({}, lockoutMap());
  map[origin] = (now == null ? Date.now() : now) + LOCK_MS;
  store.set(LOCKOUTS, map);
}

export function clearLockouts() {
  store.set(LOCKOUTS, undefined);
}

export function locked(base, now) {
  const origin = originOf(base || baseUrl());
  if (!origin) return false;
  const until = Number(lockoutMap()[origin]) || 0;
  return until > (now == null ? Date.now() : now);
}

// Chromium 68's btoa rejects anything outside Latin-1, so spell the UTF-8 bytes first.
function basicAuth(pw) {
  return 'Basic ' + btoa(unescape(encodeURIComponent('orama:' + pw)));
}

// '' clears the saved password, null leaves it, a string saves the one just typed.
// A typed password is kept only after the request that used it succeeds. 401 does not.
export function passwordToStore(typed, err) {
  if (err) return (err.code === 'auth' || err.status === 401) ? '' : null;
  return typed ? String(typed) : null;
}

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

// Owner, Kids off, and not Off. The rail, the route and every request use this.
export function allowed() {
  if (kidsOn()) return false;
  if (mode() === 'off') return false;
  const s = session.server;
  return !!(s && s.owned === true);
}

// The rail, the screen and home notices. Settings stays available when the
// address is Off, so it can be turned back on.
export function shownNow() {
  return allowed();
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
  // Off never needs plex.tv. The rail asks this on every paint.
  if (mode() === 'off' || kidsOn()) return false;
  return ensureOwner();
}

function levelMap() {
  const raw = store.get(LEVEL, {});
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
}

// The caller stores this, and only after it has accepted the response.
export function rememberLevel(data, origin) {
  const level = data && data.level;
  if (level !== 'ok' && level !== 'warn' && level !== 'bad' && level !== 'updating') return;
  const key = origin || originOf(baseUrl());
  if (!key) return;
  const map = Object.assign({}, levelMap());
  map[key] = level;
  store.set(LEVEL, map);
}

export function storedLevel(origin) {
  const key = origin || originOf(baseUrl());
  if (!key) return '';
  const level = levelMap()[key];
  return level === 'ok' || level === 'warn' || level === 'bad' || level === 'updating' ? level : '';
}

export function levelMark(origin) {
  const level = storedLevel(origin);
  return level === 'bad' || level === 'warn' ? level : '';
}

export function pollDue(origin, waitMs, now) {
  const t = now == null ? Date.now() : now;
  return t - (polledAt.get(origin) || 0) >= waitMs;
}

export function notePolled(origin, now) {
  if (!origin) return;
  polledAt.set(origin, now == null ? Date.now() : now);
}

export class MediaDashError extends Error {
  constructor(message, status, code) {
    super(message);
    this.status = status || 0;
    this.code = code || '';
  }
}

function where(base) {
  return String(base || '').replace(/^https?:\/\//, '');
}

function reachError(base) {
  return new MediaDashError('Can\'t reach MediaDash at ' + where(base), 0);
}

// Map by `code`. cooldown, busy and upstream keep the server's own sentence.
function errorFrom(status, data) {
  const obj = asObj(data) || {};
  const code = typeof obj.code === 'string' && obj.code
    ? obj.code
    : (status === 401 ? 'auth' : (status === 429 ? 'lockout' : ''));
  let message;
  if (code === 'cooldown' || code === 'busy' || code === 'upstream') message = obj.error || ('MediaDash answered ' + status);
  else if (code === 'auth') message = 'Wrong or missing MediaDash password';
  else if (code === 'lockout') message = 'Too many wrong passwords. Try again in a few minutes';
  else if (code === 'playing') message = obj.error || 'Someone is watching on Plex';
  else if (code === 'actions_off') message = obj.error || 'Actions are off until MediaDash has a password';
  else if (obj.error) message = obj.error;
  else message = 'MediaDash answered ' + status;
  return new MediaDashError(message, status, code);
}

function refused() {
  if (kidsOn()) return 'Kids mode is on';
  if (!(session.server && session.server.owned === true)) return 'Only the server owner can do that';
  if (mode() === 'off') return 'MediaDash is off';
  return '';
}

export function actionTimeout(action) {
  if (action === 'test_indexers') return 60000;
  if (action === 'check_updates') return 30000;
  return 8000;
}

async function call(path, { method = 'GET', body, headers = {}, timeout = 8000 } = {}) {
  const why = refused();
  if (why) throw new MediaDashError(why, 0);
  const base = baseUrl();
  if (!base) throw new MediaDashError('No local server address to try', 0);
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeout) : 0;
  try {
    const res = await fetch(base + path, {
      method,
      headers: Object.assign({ 'Content-Type': 'application/json' }, headers),
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: ctrl ? ctrl.signal : undefined,
      redirect: 'error',
      // Never let a password challenge open the TV's own login box.
      credentials: 'omit',
    });
    let data = {};
    try {
      const parsed = await res.json();
      if (parsed != null) data = parsed;
    } catch (e) {
      // The deadline covers reading the body, not only waiting for headers.
      if ((ctrl && ctrl.signal.aborted) || (e && e.name === 'AbortError')) throw reachError(base);
    }
    if (!res.ok) throw errorFrom(res.status, data);
    if (method === 'POST') {
      const obj = asObj(data);
      if (!obj || obj.ok !== true) {
        throw new MediaDashError((obj && obj.error) || ('MediaDash answered ' + res.status), res.status, (obj && obj.code) || '');
      }
    }
    return data;
  } catch (e) {
    if (e instanceof MediaDashError) throw e;
    throw reachError(base);
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchServer() {
  const data = await call('/api/tv/server');
  if (!asObj(data) || data.product !== 'mediadash') throw new MediaDashError('That address isn\'t MediaDash', 0);
  return data;
}

// action: restart | update | update_all | check_updates | test_indexers.
// opts.force is only for restarting Plex or Jellyfin while someone is watching.
export async function act(action, id, opts) {
  const opt = opts || {};
  const base = baseUrl();
  if (locked(base)) throw new MediaDashError('Too many wrong passwords. Try again in a few minutes', 429, 'lockout');
  const headers = {};
  const pw = opt.password != null ? opt.password : credential();
  if (pw) headers.Authorization = basicAuth(pw);
  const body = { action };
  if (id) body.id = id;
  if (opt.force) body.force = true;
  try {
    return await call('/api/tv/action', { method: 'POST', body, headers, timeout: actionTimeout(action) });
  } catch (e) {
    if (e && e.code === 'lockout') noteLockout(base);
    throw e;
  }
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
  // null is unknown. Number(null) is 0, which would read as the epoch.
  if (since == null || since === '') return '';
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
  if (seconds == null || seconds === '') return '';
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
    if (p.since == null || p.since === '') continue;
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
  return name + (p.status === 'error' ? ' has an error' : ' is down') + '. Open Server to see what is affected.';
}

// The caller shows the notice, then rememberProblem. Nothing is marked seen here.
// '' when there is nothing to say. Never throws.
export async function homeNotice() {
  if (!(await ensureShown())) return '';
  let data;
  try { data = await fetchServer(); } catch (e) { return ''; }
  const p = pendingProblem(data);
  // `data` is handed back so the caller can store the level once it still wants this result.
  if (!p) return { data };
  return { text: problemNotice(p), problem: p, data };
}

// A Home poll may finish after Home was hidden or the profile or Kids mode changed.
export function pollCurrent(started, now) {
  return !!started && !!now
    && started.gen === now.gen
    && started.account === now.account
    && started.kids === now.kids
    && started.origin === now.origin
    && !!now.visible
    && !!now.allowed;
}

// Store the level only when this poll is still the one on screen for that origin.
export function acceptLevel(data, started, now) {
  if (!pollCurrent(started, now)) return false;
  rememberLevel(data, started.origin);
  return true;
}
