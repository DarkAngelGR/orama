// Settings › Kids mode. The PIN is asked for here and again before a profile
// switch or sign-out. Cancelling either prompt leaves kids mode as it was.
import { h, toggleClass, setTransform } from '../util/dom.js';
import { useAmbience } from '../ui/backdrop.js';
import { mountCrumb } from '../ui/rail.js';
import * as router from '../router.js';
import { session } from '../session.js';
import { notice } from '../ui/notice.js';
import { PromptScreen } from './prompt.js';
import {
  enabled, read, LEVELS, levelById, setLevel, setOn, toggleLibrary, savePin, pinMatches, pinLockedFor,
} from '../util/kids.js';

const ROW = 96;
const VISIBLE = 7;

function askPin(title, hint) {
  return new Promise(resolve => {
    router.push(PromptScreen({
      title, hint, secret: true, numeric: true, placeholder: '4 digits',
      onDone: v => resolve(v || ''),
      onCancel: () => resolve(''),
    }));
  });
}

// True when the saved PIN was entered. Cancel and a wrong PIN are both false.
export function confirmPin() {
  return new Promise(resolve => {
    router.push(PromptScreen({
      title: 'Kids PIN',
      hint: 'Enter the 4-digit PIN',
      secret: true,
      numeric: true,
      onDone: async v => {
        if (await pinMatches(v)) { resolve(true); return; }
        const wait = pinLockedFor();
        notice(wait ? 'Too many tries. Try again in ' + Math.ceil(wait / 60000) + ' min' : 'Wrong PIN', 3000);
        resolve(false);
      },
      onCancel: () => resolve(false),
    }));
  });
}

export function KidsScreen() {
  const el = h('div', 'screen settings');
  const ambience = useAmbience();
  const crumb = mountCrumb(el);
  h('h1', 'sub-title', el).textContent = 'Kids mode';
  const clip = h('div', 'sub-clip', el);
  const list = h('div', 'settings-track', clip);
  const foot = h('div', 'sub-foot', el);
  foot.textContent = 'Applies to this TV. Unrated titles show only in libraries you mark.';

  let index = 0;
  let items = [];
  let libraries = [];
  let alive = true;

  function build() {
    // Libraries can arrive while you browse: stay on the same row, not the same index.
    const keep = items[index] && items[index].key;
    list.innerHTML = '';
    const on = enabled();
    const level = levelById(read().level);
    const locked = () => notice('Turn kids mode off first', 3000);
    items = [{
      key: 'level',
      label: 'Maximum rating',
      value: level.label,
      run: () => {
        if (on) { locked(); return; }
        const i = LEVELS.findIndex(l => l.id === level.id);
        setLevel(LEVELS[(i + 1) % LEVELS.length].id);
        build();
      },
    }];
    if (!libraries.length) {
      items.push({ key: 'loading', label: 'Libraries', value: 'Loading…', inert: true, run: () => {} });
    }
    libraries.forEach(lib => {
      const marked = read().libraries.indexOf(String(lib.key)) >= 0;
      items.push({
        key: 'lib:' + lib.key,
        label: lib.title,
        value: marked ? 'Kids library' : 'Not a kids library',
        run: () => {
          if (on) { locked(); return; }
          toggleLibrary(lib.key);
          build();
        },
      });
    });
    items.push(on
      ? { key: 'toggle', label: 'Turn off', value: 'Asks for the PIN', run: turnOff }
      : { key: 'toggle', label: 'Turn on', value: 'Set a 4-digit PIN', run: turnOn });
    const kept = keep ? items.findIndex(it => it.key === keep) : -1;
    if (kept >= 0) index = kept;
    if (index >= items.length) index = items.length - 1;
    if (items[index] && items[index].inert) index = 0;
    items.forEach(it => {
      it.el = h('div', 'srow' + (it.inert ? ' inert' : ''), list);
      h('span', 'srow-label', it.el).textContent = it.label;
      h('span', 'srow-value', it.el).textContent = it.value;
    });
    render();
  }

  function render() {
    items.forEach((it, i) => toggleClass(it.el, 'focus', i === index));
    const first = Math.max(0, Math.min(index - (VISIBLE - 2), items.length - VISIBLE));
    setTransform(list, 'translateY(' + (-first * ROW) + 'px)');
  }

  async function turnOn() {
    if (enabled()) return;
    const first = await askPin('Choose a kids PIN', '4 digits. You need it to leave kids mode.');
    if (!alive || !first) return;
    if (!/^\d{4}$/.test(first)) { notice('Use 4 digits', 3000); return; }
    const again = await askPin('Enter the PIN again', 'Same 4 digits');
    if (!alive || !again) return;
    if (again !== first) { notice('Those PINs didn\'t match', 3000); return; }
    try { await savePin(first); }
    catch (e) { notice('Couldn\'t save the PIN', 3000); return; }
    if (!alive) return;
    setOn(true);
    notice('Kids mode is on', 2500);
    build();
  }

  async function turnOff() {
    if (!enabled()) return;
    if (!await confirmPin()) return;
    if (!alive) return;
    setOn(false);
    build();
  }

  async function loadLibraries() {
    try {
      libraries = session.server ? await session.server.sections() : [];
    } catch (e) {
      libraries = [];
    }
    if (alive) build();
  }

  build();
  loadLibraries();

  return {
    el,
    name: 'kids',
    crumb: 'Kids mode',
    onShow(screen) { crumb.set(screen && screen.from); ambience.restore(); if (alive) build(); },
    destroy() { alive = false; },
    onKey(action) {
      if (action === 'up' || action === 'down') {
        // Rows that only report (Loading…) are stepped over.
        const dir = action === 'up' ? -1 : 1;
        for (let i = index + dir; i >= 0 && i < items.length; i += dir) {
          if (!items[i].inert) { index = i; break; }
        }
        render();
        return true;
      }
      if (action === 'enter' && items[index]) { items[index].run(); return true; }
      return false;
    },
  };
}
