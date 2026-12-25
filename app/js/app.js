// Boot: restore the session and go straight to Home when we can; otherwise sign in.
import { DEV, DEV_HOST, DEV_PLEX_URL, VERSION } from './config.js';
import * as router from './router.js';
import { isTizen, isWebOS, registerKeys } from './platform/tizen.js';
import { session, reconnect, signOut, isJellyfin, onIdentity } from './session.js';
import { confirmSavedServer } from './plex/auth.js';
import { HomeScreen } from './screens/home.js';
import { LoginScreen } from './screens/login.js';
import { initHud } from './ui/hud.js';
import { log, warn } from './util/log.js';
import { setReportWhere } from './util/report.js';
import { arm } from './util/perf.js';
import * as nav from './nav.js';
import * as store from './util/store.js';
import { applySubtitleStyle, adoptAccountLanguages } from './player/subprefs.js';
import * as motion from './ui/motion.js';
import * as season from './ui/season.js';

let startId = 0;

function goHome() {
  router.reset(HomeScreen());
}

function goLogin() {
  router.reset(LoginScreen({ onDone: goHome }));
}

async function verify(id, onReconnect) {
  // Confirm the saved connection before any authenticated Plex request.
  // Same rule as reconnect: a profile or server switch that lands first is left alone.
  const token = session.token;
  const server = session.server;
  if (!server) return false;
  const same = () => id === startId && session.token === token && session.server === server;
  try {
    if (isJellyfin() || token === 'lan-dev') await server.get('/identity');
    else await confirmSavedServer(server);
    if (!same()) return false;
    session.verified = true;
    server.verified = true;
    return true;
  } catch (e) {
    if (!same()) return false;
    if (e.status === 401) { signOut(); goLogin(); return false; }
    session.verified = false;
    server.verified = false;
    warn(e.identity ? 'saved server identity did not match, re-resolving' : 'saved server unreachable, re-resolving', e.message);
    try {
      // reconnect() installs a new server object, so compare against that one:
      // null means a profile or server switch got there first.
      const fresh = await reconnect();
      if (!fresh || id !== startId || session.token !== token || session.server !== fresh) return false;
      session.verified = true;
      fresh.verified = true;
      onReconnect();
      return true;
    } catch (err) {
      if (!same()) return false;
      session.verified = false;
      if (session.server) session.server.verified = false;
      if (err.status === 401) { signOut(); goLogin(); }
      return false;
    }
  }
}

async function verifyUntilReady(id, onReconnect) {
  let wait = 1000;
  while (id === startId && session.token && session.server) {
    if (await verify(id, onReconnect)) return;
    if (id !== startId || session.verified !== false) return;
    await new Promise(resolve => setTimeout(resolve, wait));
    wait = Math.min(wait * 2, 30000);
  }
}

// The UI is laid out for the TV's fixed 1920×1080 viewport. In a desktop
// browser, zoom it to fit the window and center it. zoom (not a transform)
// re-renders text and images at the window's real resolution.
function fitWindow() {
  const root = document.documentElement;
  const s = Math.min(innerWidth / 1920, innerHeight / 1080);
  root.style.position = 'relative'; // so the margins below move #app too
  root.style.zoom = s;
  root.style.marginLeft = Math.max(0, (innerWidth - 1920 * s) / 2 / s) + 'px';
  root.style.marginTop = Math.max(0, (innerHeight - 1080 * s) / 2 / s) + 'px';
}

function start() {
  const id = ++startId;
  // A release build installed over a dev build must not inherit its LAN shortcut.
  if (!DEV && session.token === 'lan-dev') {
    signOut();
    store.set('hud', undefined);
  }
  if (DEV && DEV_PLEX_URL && !session.token) {
    // Dev shortcut for servers that allow unauthenticated LAN access.
    store.set('token', 'lan-dev');
    store.set('user', { title: 'LAN (dev)' });
    store.set('server', { uri: DEV_PLEX_URL, token: '', name: 'Plex (LAN dev)', id: 'lan-dev' });
    location.reload();
    return;
  }
  if (session.token && session.server) {
    adoptAccountLanguages();
    // Keep the profile choice in place if server verification reconnects.
    let choosingProfile = store.get('askProfile') && !session.skipProfileOnce && (session.accountToken || isJellyfin());
    session.skipProfileOnce = false;
    const enter = () => {
      if (id !== startId || !session.token || !session.server) return;
      if (choosingProfile) {
        nav.openUsers(() => {
          choosingProfile = false;
          goHome();
        });
      } else {
        goHome();
      }
    };
    if (isJellyfin() || session.token === 'lan-dev') {
      enter();
      verify(id, () => { if (!choosingProfile) goHome(); });
    } else {
      // Cached Home paints at once. Tokenless /identity retries until the saved
      // server answers, so a reused address never receives the Plex token.
      session.verified = false;
      session.server.verified = false;
      enter();
      verifyUntilReady(id, () => { if (!choosingProfile) goHome(); });
    }
  } else {
    goLogin();
  }
}

export function boot() {
  if (DEV) window.__ss = { router, session, nav };
  setReportWhere(() => (router.top() && router.top().name) || 'app');
  arm();
  log('boot', VERSION, navigator.userAgent);
  registerKeys();
  applySubtitleStyle();
  if (!isTizen && !isWebOS()) {
    fitWindow();
    window.addEventListener('resize', fitWindow);
  }
  motion.apply();
  season.apply();
  onIdentity(() => {
    router.cancelPending();
    adoptAccountLanguages();
  });
  router.init(document.getElementById('app'));
  initHud(() => (router.top() && router.top().name) || '');
  window.addEventListener('flexplex:restart', start);
  // Dev builds only; release builds don't ship js/dev/.
  if (DEV && DEV_HOST) import('./dev/remote.js').then(m => m.startDevRemote());
  start();
  // Fade the splash once its animation has played (about 1.3 s after the page
  // started), or half a second from now if that's later. With Settings ›
  // Animations off, just the half second.
  const splash = document.getElementById('splash');
  const SPLASH_MS = 1300;
  const wait = motion.enabled() ? Math.max(500, SPLASH_MS - performance.now()) : 500;
  setTimeout(() => {
    splash.classList.add('gone');
    setTimeout(() => splash.parentNode && splash.parentNode.removeChild(splash), 400);
  }, wait);
}
