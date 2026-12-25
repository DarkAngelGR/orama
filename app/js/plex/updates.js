// New Orama releases, and installing them through Orama Server
// (github.com/DarkAngelGR/orama-server), which runs on your server and does the
// signing and installing a TV app can't do for itself. Older setups run the
// standalone Orama installer on port 8790, which is still understood. Without
// either, Orama still asks GitHub directly so it can tell you an update is out.
import * as store from '../util/store.js';
import { BETA, VERSION } from '../config.js';
import { isWebOS } from '../platform/tizen.js';
import { plexLanHost, password as companionPassword, baseUrl as companionUrl } from './watchlist.js';
import { session } from '../session.js';
import { asObj } from '../util/shape.js';

export const DEFAULT_PORT = 8789;   // Orama Server
export const LEGACY_PORT = 8790;    // the standalone Orama installer
export const GITHUB_REPO = 'DarkAngelGR/orama';

function parse(v) {
  return String(v || '').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
}

// Is version a newer than b?
export function newer(a, b) {
  const x = parse(a), y = parse(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  }
  return false;
}

// 'auto' (the Plex server's host: Orama Server, else the old installer), 'off', or 'manual'.
export function mode() { return BETA ? 'off' : store.get('upMode', 'auto'); }
export function setMode(m) {
  const next = m === 'auto' ? 'auto' : m;
  if (next !== mode()) dropUnboundPassword();
  store.set('upMode', m === 'auto' ? undefined : m);
}
export function manualUrl() { return store.get('upUrl', ''); }
function originOf(url) {
  try {
    const parsed = new URL(String(url || ''));
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return parsed.origin.toLowerCase();
  } catch (e) {
    return '';
  }
}

function knownUpdateOrigin() {
  if (mode() === 'manual') return originOf(manualUrl());
  if (mode() !== 'auto') return '';
  if (!(session.server && session.server.owned === true)) return '';
  const host = plexLanHost();
  return host ? originOf('http://' + host + ':' + DEFAULT_PORT) : '';
}

function autoUpdateOrigin(origin) {
  const known = knownUpdateOrigin();
  if (!known || !origin) return false;
  if (known === origin) return true;
  try {
    const a = new URL(known);
    const b = new URL(origin);
    return a.protocol === b.protocol && a.hostname === b.hostname
      && ((a.port === String(DEFAULT_PORT) && b.port === String(LEGACY_PORT))
        || (a.port === String(LEGACY_PORT) && b.port === String(DEFAULT_PORT)));
  } catch (e) {
    return false;
  }
}

function dropUnboundPassword() {
  if (store.get('upPassword', '') && !store.get('upPasswordOrigin', '')) {
    store.set('upPassword', undefined);
  }
}

function passwordFor(origin) {
  const pw = store.get('upPassword', '');
  if (!pw || !origin) return '';
  const saved = store.get('upPasswordOrigin', '');
  if (!saved) {
    const known = knownUpdateOrigin();
    if (!known || (known !== origin && !(mode() === 'auto' && autoUpdateOrigin(origin)))) return '';
    store.set('upPasswordOrigin', known);
    return pw;
  }
  if (saved === origin) return pw;
  return mode() === 'auto' && autoUpdateOrigin(origin) && autoUpdateOrigin(saved) ? pw : '';
}

export function password() { return passwordFor(originOf(baseUrl())); }
export function setPassword(pw) {
  if (!pw) {
    store.set('upPassword', undefined);
    store.set('upPasswordOrigin', undefined);
    return;
  }
  store.set('upPassword', pw);
  store.set('upPasswordOrigin', originOf(baseUrl()) || knownUpdateOrigin() || undefined);
}

export function setManualUrl(url) {
  const prev = manualUrl();
  const prevMode = mode();
  let u = (url || '').trim().replace(/\/+$/, '');
  if (u && !/^https?:\/\//i.test(u)) u = 'http://' + u;
  if (u && !/:\d+$/.test(u.replace(/^https?:\/\//i, ''))) u += ':' + DEFAULT_PORT;
  const next = u || '';
  const destChanged = next !== prev || (next && prevMode !== 'manual') || (!next && prevMode === 'manual');
  if (destChanged) {
    if (prev && next !== prev) {
      store.set('upPassword', undefined);
      store.set('upPasswordOrigin', undefined);
    } else {
      dropUnboundPassword();
    }
  }
  store.set('upUrl', u || undefined);
  if (u) setMode('manual');
  else if (mode() === 'manual') setMode('auto');
}

// Where updates can come from, in the order to try: Orama Server serves them
// under /api/updates, the old installer at the top of /api.
const API = '/api/updates';
const LEGACY_API = '/api';

export function candidates() {
  const m = mode();
  if (m === 'off') return [];
  if (m === 'manual') {
    const u = manualUrl();
    if (!u) return [];
    const legacyFirst = new RegExp(':' + LEGACY_PORT + '$').test(u);
    const both = [{ base: u, api: API }, { base: u, api: LEGACY_API }];
    return legacyFirst ? both.reverse() : both;
  }
  const host = plexLanHost();
  if (!host) return [];
  return [
    { base: 'http://' + host + ':' + DEFAULT_PORT, api: API },
    { base: 'http://' + host + ':' + LEGACY_PORT, api: LEGACY_API },
  ];
}

// The one that last answered, so Check and Install go to the same place.
let found = null;

function endpoint() {
  const list = candidates();
  if (found && list.some(c => c.base === found.base && c.api === found.api)) return found;
  return list[0] || null;
}

export function baseUrl() {
  const e = endpoint();
  return e ? e.base : '';
}

async function fetchJson(url, { method = 'GET', body, headers = {}, timeout = 8000 } = {}) {
  if (BETA) throw new Error('Orama Beta updates are manual');
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeout) : 0;
  try {
    const res = await fetch(url, {
      method, headers: Object.assign(body !== undefined ? { 'Content-Type': 'application/json' } : {}, headers),
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: ctrl ? ctrl.signal : undefined,
      redirect: 'error',
      // An older server answers with a password challenge. Without this the TV
      // opens its own login box over Orama.
      credentials: 'omit',
    });
    let data = {};
    try {
      const parsed = await res.json();
      if (parsed != null) data = parsed;
    } catch (e) { /* empty or not JSON */ }
    return { status: res.status, ok: res.ok, data };
  } finally {
    clearTimeout(timer);
  }
}

// Orama Server has one password, so the Downloads one works here too, but only
// on the same origin (scheme, host, port). Auto mode talks to the Plex server's
// machine: a shared server is not ours, so it never gets a password. A password
// saved for https is never sent over http.
function authHeaders(targetBase) {
  if (mode() === 'auto' && !(session.server && session.server.owned === true)) return {};
  const target = originOf(targetBase || baseUrl());
  let pw = passwordFor(target);
  if (!pw) {
    const companion = companionPassword();
    const companionOrigin = originOf(companionUrl());
    if (companion && target && companionOrigin && target === companionOrigin) pw = companion;
  }
  return pw ? { Authorization: 'Basic ' + btoa('flexplex:' + pw) } : {};
}

// Offer Install or Reinstall only for the running version or a newer release.
export function offerInstall(version) {
  if (!version) return false;
  const got = String(version).replace(/^v/i, '');
  return newer(got, VERSION) || got === String(VERSION);
}

// The installer's view: { installed, latest: {version, notes, ...},
// update_available, busy, last: {ok, message}, check_error }. Also tells it
// which version this TV runs.
export async function installerStatus() {
  const list = candidates();
  if (!list.length) throw new Error(mode() === 'off' ? 'Updates from your server are off' : 'No local server address to try');
  // The one that answered last time goes first.
  const same = c => !!found && c.base === found.base && c.api === found.api;
  list.sort((a, b) => same(b) - same(a));
  let problem = '';
  for (const c of list) {
    const where = c.base.replace(/^https?:\/\//, '');
    let r;
    try {
      r = await fetchJson(c.base + c.api + '/status?installed=' + encodeURIComponent(VERSION), { headers: authHeaders(c.base) });
    } catch (e) {
      problem = problem || 'Can\'t reach Orama Server at ' + where;
      continue;
    }
    if (r.status === 401) { problem = 'Orama Server needs its password'; continue; }
    if (!r.ok || !asObj(r.data) || r.data.product !== 'flexplex-installer') {
      if (!/password/.test(problem)) problem = 'That address isn\'t Orama Server';
      continue;
    }
    found = c;
    return r.data;
  }
  throw new Error(problem);
}

export async function startInstall(version) {
  const e = endpoint();
  if (!e) throw new Error('No local server address to try');
  // Install a newer release, or reinstall the running one from Settings › Updates.
  if (!version || (!newer(version, VERSION) && String(version).replace(/^v/i, '') !== String(VERSION))) {
    throw new Error('No newer version to install');
  }
  const r = await fetchJson(e.base + e.api + '/install', { method: 'POST', body: version ? { version } : {}, headers: authHeaders(e.base) });
  if (r.status === 409) return { already: true };
  const data = asObj(r.data) || {};
  if (!r.ok) throw new Error(data.error || ('Orama Server answered ' + r.status));
  return data;
}

export async function installerCheck() {
  const e = endpoint();
  if (!e) throw new Error('No local server address to try');
  const r = await fetchJson(e.base + e.api + '/check', { method: 'POST', body: {}, headers: authHeaders(e.base), timeout: 25000 });
  const data = asObj(r.data) || {};
  if (!r.ok) throw new Error(data.error || ('Orama Server answered ' + r.status));
  return data;
}

// Latest release straight from GitHub: { version, notes }.
export async function githubLatest() {
  const r = await fetchJson('https://api.github.com/repos/' + GITHUB_REPO + '/releases/latest',
    { headers: { Accept: 'application/vnd.github+json' }, timeout: 10000 });
  if (!r.ok || !asObj(r.data)) throw new Error(r.status === 404 ? 'No releases yet' : 'GitHub answered ' + r.status);
  return { version: String(r.data.tag_name || '').replace(/^v/i, ''), notes: r.data.body || '' };
}

// Latest version available, from the installer if it's there (it also means
// "can be installed from the TV"), else GitHub. { version, notes, viaInstaller }
export async function latest() {
  // Orama Server only installs on Samsung; Homebrew Channel (or the release .ipk) updates it.
  if (!isWebOS()) {
    try {
      const s = await installerStatus();
      if (s.latest) return { version: s.latest.version, notes: s.latest.notes || '', viaInstaller: true };
    } catch (e) { /* fall back to GitHub */ }
  }
  const g = await githubLatest();
  return Object.assign(g, { viaInstaller: false });
}

// Once per new version: should the home screen mention it?
export function shouldNotify(version) {
  if (BETA || !newer(version, VERSION) || store.get('upNotified') === version) return false;
  store.set('upNotified', version);
  return true;
}
