// Top bar shared by Home, Library, Search, Watchlist, Settings and Server.
// Up from the top content boundary opens it; Down or Back returns ownership
// to the screen. Libraries opens a right-side Picker; Profile opens Who's watching.
import { APP_NAME } from '../config.js';
import { h, setText, toggleClass } from '../util/dom.js';
import { Picker } from './picker.js';
import * as router from '../router.js';
import { session, onOwned } from '../session.js';
import * as mediadash from '../plex/mediadash.js';
import { enabled as kidsOn, onChange as onKids } from '../util/kids.js';
import { clock24 } from '../util/format.js';

// Library rows share an id, so focus is kept by section key. Everything else by id.
export function railItemKey(n) {
  if (!n) return '';
  if (n.id === 'section') return 'section:' + (n.section && n.section.key != null ? n.section.key : '');
  return n.id || '';
}

export function railFocusIndex(items, { open, current, keepKey }) {
  const cur = items.findIndex(n => n.id === 'section'
    ? String(n.section && n.section.key) === String(current)
    : n.id === current);
  const fallback = cur >= 0 ? cur : 0;
  if (!open || !keepKey) return fallback;
  const kept = items.findIndex(n => railItemKey(n) === keepKey);
  return kept >= 0 ? kept : fallback;
}

export const MARK_SVG = '<svg viewBox="0 0 44 44" aria-hidden="true"><path d="M6 8l16 14-16 14zM22 8l16 14-16 14z" fill="#F5C451"/></svg>';

const DEST_IDS = { home: 1, search: 1, watchlist: 1, settings: 1, server: 1, profile: 1 };
const IDLE_CLOCK_MS = 120000;

function formatClock() {
  return clock24(new Date());
}

function initialsOf(name) {
  return String(name || '').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase();
}

export function mountClock(parent) {
  const el = h('div', 'clock', parent);
  const tick = () => setText(el, formatClock());
  tick();
  const id = setInterval(tick, 15000);
  return () => clearInterval(id);
}

export function mountCrumb(parent) {
  const el = h('div', 'crumb hidden', parent);
  return {
    el,
    set(origin) {
      const raw = origin ? String(origin) : '';
      const text = !raw ? '' : (raw.indexOf('← Back') === 0 ? raw : '← Back · ' + raw);
      setText(el, text);
      toggleClass(el, 'hidden', !text);
    },
  };
}

// current: 'home' | 'search' | 'settings' | 'watchlist' | 'server' | a library section key.
export function Rail(parent, { current, onActivate }) {
  const el = h('nav', 'rail topbar', parent);
  h('div', 'topbar-shade', el);
  const brand = h('div', 'rail-brand', el);
  const mark = h('div', 'rail-mark', brand);
  mark.innerHTML = MARK_SVG;
  const word = h('div', 'rail-word', brand);
  setText(word, APP_NAME);
  const tabsEl = h('div', 'topbar-tabs', el);
  const cluster = h('div', 'topbar-cluster', el);

  const statusEl = h('div', 'topbar-status hidden', cluster);
  h('i', 'topbar-spin', statusEl);
  const statusTextEl = h('span', 'topbar-status-text', statusEl);

  const profileEl = h('div', 'topbar-profile', cluster);
  const avEl = h('div', 'topbar-av', profileEl);
  const avInit = h('span', '', avEl);
  let avImg = null;
  let avSrc = '';
  const profileNameEl = h('span', 'topbar-pname', profileEl);
  const kidsChipEl = h('span', 'topbar-kids hidden', profileEl);
  setText(kidsChipEl, 'Kids');

  const clockEl = h('div', 'topbar-clock', cluster);
  const librariesPicker = new Picker(parent);

  let items = [];
  let sections = [];
  let index = 0;
  let open = false;
  let showServer = mediadash.shownNow();
  let visGen = 0;
  let lastActiveAt = Date.now();

  function tickClock() {
    setText(clockEl, formatClock());
    toggleClass(clockEl, 'idle', Date.now() - lastActiveAt >= IDLE_CLOCK_MS);
  }
  function noteActivity() {
    lastActiveAt = Date.now();
    toggleClass(clockEl, 'idle', false);
  }
  tickClock();
  const clockTimer = setInterval(tickClock, 15000);
  document.addEventListener('keydown', noteActivity, true);

  function paintWho() {
    const user = (session.user && (session.user.title || session.user.username)) || '';
    const thumb = session.user && session.user.thumb;
    setText(avInit, initialsOf(user));
    if (thumb) {
      if (!avImg) {
        avImg = h('img', '', avEl);
        avImg.onload = () => { avImg.style.opacity = 1; };
      }
      if (avSrc !== thumb) {
        avSrc = thumb;
        avImg.style.opacity = 0;
        avImg.src = thumb;
      }
    } else if (avImg) {
      avImg.remove();
      avImg = null;
      avSrc = '';
    }
    setText(profileNameEl, user || 'Profile');
    toggleClass(kidsChipEl, 'hidden', !kidsOn());
  }

  function setStatus(text) {
    const msg = text ? String(text) : '';
    setText(statusTextEl, msg);
    toggleClass(statusEl, 'hidden', !msg);
  }

  function currentSection() {
    if (!current || DEST_IDS[current]) return null;
    return sections.find(s => String(s.key) === String(current)) || null;
  }

  function isCurrent(n) {
    if (!n) return false;
    if (n.id === 'libraries') return !!(current && !DEST_IDS[current]);
    if (n.id === 'section') return String(n.section.key) === String(current);
    return n.id === current;
  }

  function render() {
    items.forEach((n, i) => {
      toggleClass(n.el, 'cur', isCurrent(n));
      toggleClass(n.el, 'focus', open && !librariesPicker.isOpen && i === index);
    });
    if (parent) toggleClass(parent, 'rail-open', open || librariesPicker.isOpen);
  }

  function paint() {
    const keep = open && items[index] ? railItemKey(items[index]) : '';
    tabsEl.innerHTML = '';
    const kids = kidsOn();
    const sec = currentSection();
    const navItems = [
      { id: 'home', label: 'Home' },
      { id: 'libraries', label: sec ? sec.title : 'Libraries', hasCaret: !!sec },
      { id: 'search', label: 'Search' },
    ];
    if (!kids) navItems.push({ id: 'watchlist', label: 'Watchlist' });
    navItems.push({ id: 'settings', label: 'Settings' });
    if (showServer && !kids) navItems.push({ id: 'server', label: 'Server', hasDot: true });

    navItems.forEach(n => {
      n.el = h('div', 'topbar-tab', tabsEl);
      if (n.el.setAttribute) {
        n.el.setAttribute('role', 'button');
        n.el.setAttribute('aria-label', n.label);
      }
      const lab = h('span', 'topbar-tab-label', n.el);
      setText(lab, n.label);
      if (n.hasCaret) {
        const caret = h('span', 'topbar-tab-caret', n.el);
        setText(caret, '▾');
      }
      if (n.hasDot) paintDot(n.el);
    });

    const profileItem = { id: 'profile', label: 'Profile', el: profileEl };
    items = navItems.concat([profileItem]);

    if (open && keep) {
      const kept = items.findIndex(n => railItemKey(n) === keep);
      if (kept >= 0) index = kept;
      else index = Math.max(0, items.findIndex(isCurrent));
    } else {
      const curIdx = items.findIndex(isCurrent);
      index = curIdx >= 0 ? curIdx : 0;
    }
    render();
  }

  function paintDot(tabEl) {
    if (!tabEl) return;
    const mark = mediadash.levelMark();
    const want = mark ? ('status-dot ' + (mark === 'bad' ? 'danger' : 'warn')) : '';
    const old = tabEl.querySelector('.status-dot');
    if (old && old.className === want) return;
    if (old) old.remove();
    if (want) h('i', want, tabEl);
  }

  function paintServer() {
    const on = mediadash.shownNow();
    if (on !== showServer) { showServer = on; paint(); return; }
    const tab = items.find(n => n.id === 'server');
    paintDot(tab && tab.el);
  }

  function syncServer() {
    const gen = ++visGen;
    const on = mediadash.shownNow();
    if (on !== showServer) { showServer = on; paint(); }
    mediadash.ensureShown().then(next => {
      if (gen !== visGen) return;
      if (next === showServer) { paintServer(); return; }
      showServer = next;
      paint();
    });
  }

  function setSections(next) {
    sections = next || [];
    paint();
    syncServer();
  }

  function openRail() {
    const cur = items.findIndex(isCurrent);
    if (cur >= 0) index = cur;
    open = true;
    render();
  }

  function closeRail() {
    if (librariesPicker.isOpen) librariesPicker.close();
    open = false;
    render();
  }

  function openLibrariesPicker() {
    const opts = sections.map(s => ({
      label: s.title,
      on: String(s.key) === String(current),
      value: s,
    }));
    if (!opts.length) return;
    librariesPicker.open('Libraries', opts, section => {
      if (!section || String(section.key) === String(current)) {
        if (section) router.cancelPending();
        render();
        return;
      }
      closeRail();
      if (onActivate) onActivate({ id: 'section', section });
    }, () => {
      render();
    });
    render();
  }

  // true when the key was consumed. 'closed' when content regains ownership.
  function onKey(action) {
    if (librariesPicker.isOpen) {
      librariesPicker.onKey(action);
      if (!librariesPicker.isOpen) render();
      return true;
    }
    if (!open) return false;
    if (action === 'left') { index = Math.max(0, index - 1); render(); return true; }
    if (action === 'right') { index = Math.min(items.length - 1, index + 1); render(); return true; }
    if (action === 'up') { return true; }
    if (action === 'down' || action === 'back') { closeRail(); return 'closed'; }
    if (action === 'enter') {
      const n = items[index];
      if (n && n.id === 'libraries') {
        openLibrariesPicker();
        return true;
      }
      if (!n || isCurrent(n)) {
        if (n) router.cancelPending();
        closeRail();
        return 'closed';
      }
      closeRail();
      if (onActivate) onActivate(n);
      return true;
    }
    return true;
  }

  paintWho();
  setSections([]);
  const unKids = onKids(() => { paintWho(); paint(); syncServer(); });
  const unMode = mediadash.onMode(syncServer);
  const unOwned = onOwned(syncServer);

  return {
    el, setSections, setStatus, openRail, closeRail, openLibrariesPicker, onKey,
    isOpen: () => open || librariesPicker.isOpen,
    paintWho, paintServer, syncServer,
    destroy() {
      clearInterval(clockTimer);
      document.removeEventListener('keydown', noteActivity, true);
      if (librariesPicker.isOpen) librariesPicker.close();
      if (parent) toggleClass(parent, 'rail-open', false);
      unKids(); unMode(); unOwned(); visGen++;
    },
  };
}
