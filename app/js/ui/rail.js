// Left icon rail shared by Home, Library and Search. Closed it is 112px of
// icons; Left from the first column opens it. Labels fade in over a gradient
// (no blur). Right or Back closes it. OK navigates.
import { h, setText, setTransform, toggleClass } from '../util/dom.js';
import * as icons from './icons.js';
import { Picker } from './picker.js';
import { session, onOwned } from '../session.js';
import * as mediadash from '../plex/mediadash.js';
import { onChange as onKids } from '../util/kids.js';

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

// Matches .rail-row height + margin in app.css. The list scrolls by this stride.
const STRIDE = 82;
const VIEW = 760;

function iconFor(section) {
  if (section && section.type === 'show') return icons.tv;
  return icons.film;
}

export function mountClock(parent) {
  const el = h('div', 'clock', parent);
  const tick = () => {
    const d = new Date();
    setText(el, String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'));
  };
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
  const el = h('nav', 'rail', parent);
  h('div', 'rail-bg', el);
  const mark = h('div', 'rail-mark', el);
  mark.innerHTML = MARK_SVG;
  const clip = h('div', 'rail-clip', el);
  const list = h('div', 'rail-list', clip);
  const foot = h('div', 'rail-foot', el);
  const av = h('div', 'rail-av', foot);
  const who = h('div', 'rail-who', foot);
  const name = h('div', 'rail-name', who);
  const serverEl = h('div', 'rail-server', who);
  const librariesPicker = new Picker(parent);

  let items = [];
  let sections = [];
  let index = 0;
  let open = false;
  let showServer = mediadash.shownNow();
  let visGen = 0;

  function paintWho() {
    const user = (session.user && (session.user.title || session.user.username)) || '';
    const initials = String(user).split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase();
    setText(av, initials || '');
    setText(name, user);
    setText(serverEl, session.server ? session.server.name : '');
  }

  function isCurrent(n) {
    if (n.id === 'section') return String(n.section.key) === String(current);
    return n.id === current;
  }

  function scroll() {
    const focus = (open ? index : Math.max(0, items.findIndex(isCurrent))) * STRIDE;
    const max = Math.max(0, items.length * STRIDE - VIEW);
    const y = Math.round(Math.max(0, Math.min(max, focus - VIEW / 2 + STRIDE / 2)));
    setTransform(list, 'translateY(' + (-y) + 'px)');
  }

  function render() {
    items.forEach((n, i) => {
      toggleClass(n.el, 'on', isCurrent(n));
      toggleClass(n.el, 'focus', open && !librariesPicker.isOpen && i === index);
    });
    toggleClass(el, 'open', open);
    if (parent) toggleClass(parent, 'rail-open', open || librariesPicker.isOpen);
    scroll();
  }

  function paint() {
    const keep = open && items[index] ? railItemKey(items[index]) : '';
    list.innerHTML = '';
    const tail = [{ id: 'watchlist', label: 'Watchlist', icon: icons.bookmark }];
    if (showServer) tail.push({ id: 'server', label: 'Server', icon: icons.server });
    tail.push({ id: 'search', label: 'Search', icon: icons.search }, { id: 'settings', label: 'Settings', icon: icons.gear });
    items = [{ id: 'home', label: 'Home', icon: icons.home }]
      .concat(sections.map(s => ({ id: 'section', label: s.title, icon: iconFor(s), section: s })))
      .concat(tail);
    index = railFocusIndex(items, { open, current, keepKey: keep });
    items.forEach(n => {
      n.el = h('div', 'rail-row', list);
      const ic = h('div', 'rail-ic', n.el);
      ic.innerHTML = n.icon;
      if (n.id === 'server') paintDot(ic);
      const lab = h('span', 'rail-label', n.el);
      lab.textContent = n.label;
    });
    render();
  }

  function paintDot(ic) {
    if (!ic) return;
    const mark = mediadash.levelMark();
    const want = mark ? ('rail-dot' + (mark === 'bad' ? ' bad' : '')) : '';
    const old = ic.querySelector('.rail-dot');
    // Same mark already drawn: leave the node, so a poll doesn't repaint the dot.
    if (old && old.className === want) return;
    if (old) old.remove();
    if (want) h('i', want, ic);
  }

  function paintServer() {
    const on = mediadash.shownNow();
    if (on !== showServer) { showServer = on; paint(); return; }
    const row = items.find(n => n.id === 'server');
    const ic = row && row.el && row.el.querySelector('.rail-ic');
    paintDot(ic);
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
    if (action === 'up') { index = Math.max(0, index - 1); render(); return true; }
    if (action === 'down') { index = Math.min(items.length - 1, index + 1); render(); return true; }
    if (action === 'right' || action === 'back') { closeRail(); return 'closed'; }
    if (action === 'enter') {
      const n = items[index];
      if (n && n.id === 'libraries') {
        openLibrariesPicker();
        return true;
      }
      if (!n || isCurrent(n)) {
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
  const unKids = onKids(syncServer);
  const unMode = mediadash.onMode(syncServer);
  const unOwned = onOwned(syncServer);

  return {
    el, setSections, openRail, closeRail, openLibrariesPicker, onKey,
    isOpen: () => open || librariesPicker.isOpen,
    paintWho, paintServer, syncServer,
    destroy() {
      if (librariesPicker.isOpen) librariesPicker.close();
      if (parent) toggleClass(parent, 'rail-open', false);
      unKids(); unMode(); unOwned(); visGen++;
    },
  };
}
