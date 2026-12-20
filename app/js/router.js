// Screen stack. Screens below the top stay in the DOM but hidden, so going
// back is instant and keeps its scroll/focus state.
//
// A screen is { el, onKey(action) -> bool?, onShow?(), onHide?(), destroy?() }.
import { setHandler, setHoldCheck } from './input.js';
import { exitApp } from './platform/tizen.js';
import * as icons from './ui/icons.js';
import { enter, replay } from './ui/motion.js';
import { notice } from './ui/notice.js';
import { markInteractive } from './util/perf.js';

const stack = [];
let root = null;
let globalKey = null;

export function init(container, onGlobalKey) {
  root = container;
  globalKey = onGlobalKey;
  setHandler(action => {
    const top = stack[stack.length - 1];
    if (action === 'enter' && top && !top.el.classList.contains('picker-open') && !top.el.classList.contains('rail-open')) {
      const b = top.el.querySelector('.btn.focus');
      if (b) replay(b, 'press');
    }
    if (top && top.onKey && top.onKey(action) === true) return;
    if (globalKey && globalKey(action) === true) return;
    if (action === 'back') back();
  });
  setHoldCheck(() => {
    const top = stack[stack.length - 1];
    return !!(top && top.wantsHold && top.wantsHold());
  });
}

function hide(screen) {
  screen.el.classList.add('hidden');
  if (screen.onHide) screen.onHide();
}

function reveal(screen, dir) {
  enter(screen.el, dir);
  screen.el.classList.remove('hidden');
  if (screen.onShow) screen.onShow(screen);
  markInteractive();
}

export function push(screen) {
  ticket++;
  const top = stack[stack.length - 1];
  if (screen.from === undefined) screen.from = top && top.crumb ? String(top.crumb) : '';
  if (top) hide(top);
  stack.push(screen);
  root.appendChild(screen.el);
  reveal(screen);
}

// Open a screen whose code loads on first use: `make` resolves to the screen.
// Dropped if you've moved on (pressed Back, opened something else) meanwhile.
let ticket = 0;
export function cancelAsync() {
  ticket++;
}
export function pushAsync(make, opts) {
  const from = stack[stack.length - 1];
  const mine = ++ticket;
  const destination = !!(opts && opts.destination);
  return Promise.resolve().then(make).then(screen => {
    if (!screen) return;
    if (mine !== ticket || stack[stack.length - 1] !== from) { destroy(screen); return; }
    if (destination) setDestination(screen, from);
    else {
      if (screen.from === undefined) screen.from = from && from.crumb ? String(from.crumb) : '';
      push(screen);
    }
  }, e => {
    // Same rule as a late screen: Back or another open already moved on.
    if (mine !== ticket || stack[stack.length - 1] !== from) return;
    console.error('could not open screen', e);
    notice('Couldn\'t open that (' + (e && e.message || e) + ')', 4000);
  });
}

// Replace the single top-level destination above Home (Home -> [destination]).
// Falls back to push() if Home is not in the stack.
export function setDestination(screen, from) {
  const homeIdx = stack.findIndex(s => s.name === 'home');
  if (homeIdx < 0) { push(screen); return; }
  ticket++;
  const origin = from || stack[homeIdx];
  if (screen.from === undefined) screen.from = origin && origin.crumb ? String(origin.crumb) : '';
  if (stack.length - 1 === homeIdx) hide(stack[homeIdx]);
  while (stack.length - 1 > homeIdx) destroy(stack.pop());
  stack.push(screen);
  root.appendChild(screen.el);
  reveal(screen);
}

export function replace(screen) {
  const top = stack.pop();
  if (screen.from === undefined) screen.from = top && top.from !== undefined ? top.from : '';
  if (top) destroy(top);
  push(screen);
}

// Clear everything and start over from one screen (sign in/out, server switch).
export function reset(screen) {
  ticket++;
  while (stack.length) destroy(stack.pop());
  if (screen.from === undefined) screen.from = '';
  push(screen);
}

function destroy(screen) {
  if (screen.onHide) screen.onHide();
  if (screen.destroy) screen.destroy();
  if (screen.el.parentNode) screen.el.parentNode.removeChild(screen.el);
}

let exitAsk = false;

export function back() {
  if (stack.length <= 1) {
    const home = stack[0];
    if (home && home.name === 'home') {
      if (exitAsk) return;
      exitAsk = true;
      import('./screens/confirm.js').then(m => {
        exitAsk = false;
        if (stack.length !== 1 || !stack[0] || stack[0].name !== 'home') return;
        push(m.ConfirmScreen({
          title: 'Exit Orama?',
          message: '',
          confirmLabel: 'Exit',
          confirmIcon: icons.leave,
          danger: false,
          run: () => { exitApp(); return false; },
        }));
      }, () => { exitAsk = false; exitApp(); });
      return;
    }
    exitApp();
    return;
  }
  ticket++;
  destroy(stack.pop());
  reveal(stack[stack.length - 1], 'back');
}

// Drop every screen above the one named `name` (the rail's Home).
export function popTo(name) {
  const at = stack.findIndex(s => s.name === name);
  if (at < 0) return false;
  ticket++;
  if (at === stack.length - 1) return false;
  while (stack.length - 1 > at) destroy(stack.pop());
  reveal(stack[at], 'back');
  return true;
}

export function top() {
  return stack[stack.length - 1];
}
