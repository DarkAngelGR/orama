import './util/migrations.js';  // Must precede modules that initialize persistent data.
// Boot: restore the session and go straight to Home when we can; otherwise sign in.
import { DEV, DEV_HOST, DEV_PLEX_URL, VERSION } from './config.js';
import * as router from './router.js';
import { isTizen, isWebOS, registerKeys } from './platform/tizen.js';
import { session, reconnect, signOut, isJellyfin, onIdentity } from './session.js';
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

function goHome() {
  router.reset(HomeScreen());
}

// "Who's watching?" first, when asked for in Settings (and not right after a
// switch, which restarts the app as the new profile).
function goHomeOrProfiles() {
  // Plex Home, or a Jellyfin server with more than one public user.
  const ask = store.get('askProfile') && !session.skipProfileOnce && (session.accountToken || isJellyfin());
  if (ask) {
    import('./screens/users.js').then(m => router.reset(m.UsersScreen({ onDone: goHome })), goHome);
  } else {
    goHome();
  }
  session.skipProfileOnce = false;
}

function goLogin() {
  router.reset(LoginScreen({ onDone: goHome }));
}

async function verify() {
  // Home already painted from cache; make sure the saved connection still works.
  // Same rule as reconnect: a profile or server switch that lands first is left alone.
  const token = session.token;
  const server = session.server;
  if (!server) return;
  const same = () => session.token === token && session.server === server;
  try {
    await server.get('/identity');
  } catch (e) {
    if (!same()) return;
    if (e.status === 401) { signOut(); goLogin(); return; }
    warn('saved server unreachable, re-resolving', e.message);
    try {
      // reconnect() installs a new server object, so compare against that one:
      // null means a profile or server switch got there first.
      const fresh = await reconnect();
      if (!fresh || session.token !== token || session.server !== fresh) return;
      goHome();
    } catch (err) {
      if (!same()) return;
      if (err.status === 401) { signOut(); goLogin(); }
    }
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
    goHomeOrProfiles();
    verify();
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
  onIdentity(adoptAccountLanguages);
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
