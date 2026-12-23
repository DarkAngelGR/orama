// Screen stack. Screens below the top stay in the DOM but hidden, so going
// back is instant and keeps its scroll/focus state.
//
// A screen is { el, onKey(action) -> bool?, onShow?(), onHide?(), destroy?() }.
import { setHandler, setHoldCheck } from './input.js';
import { exitApp } from './platform/tizen.js';
import * as icons from './ui/icons.js';
import { enter, replay } from './ui/motion.js';
import { notice, hideNotice } from './ui/notice.js';
import { markInteractive } from './util/perf.js';

const stack = [];
let root = null;
let globalKey = null;
let pending = null;

export function init(container, onGlobalKey) {
  cancelPending();
  root = container;
  globalKey = onGlobalKey;
  setHandler(action => {
    // Account changes must finish replacing the old screen before it can take input.
    if (pending && pending.mode === 'reset') return;
    if (action === 'back' && pending) { cancelPending(); return; }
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
    if (pending && pending.mode === 'reset') return false;
    const top = stack[stack.length - 1];
    return !!(top && top.wantsHold && top.wantsHold());
  });
}

function hide(screen) {
  hideNotice();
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
  cancelPending();
  const top = stack[stack.length - 1];
  if (screen.from === undefined) screen.from = top && top.crumb ? String(top.crumb) : '';
  const overlay = screen.name === 'confirm' || screen.name === 'prompt';
  if (top && !overlay) hide(top);
  else if (top) hideNotice();
  stack.push(screen);
  root.appendChild(screen.el);
  reveal(screen);
}

export function cancelPending() {
  pending = null;
}

// `load` resolves to a synchronous screen factory (or nothing). Only the
// current request can call the factory, which may start work or touch the UI.
// Resolve to the installed screen, or undefined if canceled or unavailable.
export async function open(load, { mode = 'push', onError } = {}) {
  const request = { mode };
  const from = top();
  const isCurrent = () => pending === request && top() === from;
  pending = request;
  let committing = false;
  try {
    const make = await load(isCurrent);
    if (!isCurrent() || !make) return;
    const screen = make();
    if (!screen) return;
    // A factory can navigate synchronously, including to a new pending route.
    if (!isCurrent()) {
      if (screen.destroy) screen.destroy();
      return;
    }
    committing = true;
    if (mode === 'destination') setDestination(screen);
    else if (mode === 'reset') reset(screen);
    else push(screen);
    return top() === screen ? screen : undefined;
  } catch (e) {
    if (!committing && !isCurrent()) return;
    console.error('could not open screen', e);
    if (!committing && onError) onError(e);
    else notice('Couldn\'t open that (' + (e && e.message || e) + ')', 4000);
  } finally {
    if (pending === request) cancelPending();
  }
}

// Replace the single top-level destination above Home (Home -> [destination]).
// Falls back to push() if Home is not in the stack.
function setDestination(screen) {
  const homeIdx = stack.findIndex(s => s.name === 'home');
  if (homeIdx < 0) { push(screen); return; }
  cancelPending();
  const origin = top();
  if (screen.from === undefined) screen.from = origin && origin.crumb ? String(origin.crumb) : '';
  if (stack.length - 1 === homeIdx) hide(stack[homeIdx]);
  while (stack.length - 1 > homeIdx) destroy(stack.pop());
  stack.push(screen);
  root.appendChild(screen.el);
  reveal(screen);
}

export function replace(screen) {
  cancelPending();
  const top = stack.pop();
  if (screen.from === undefined) screen.from = top && top.from !== undefined ? top.from : '';
  if (top) destroy(top);
  push(screen);
}

// Clear everything and start over from one screen (sign in/out, server switch).
export function reset(screen) {
  cancelPending();
  while (stack.length) destroy(stack.pop());
  if (screen.from === undefined) screen.from = '';
  push(screen);
}

function destroy(screen) {
  if (screen.onHide) screen.onHide();
  if (screen.destroy) screen.destroy();
  if (screen.el.parentNode) screen.el.parentNode.removeChild(screen.el);
}

export function back() {
  cancelPending();
  if (stack.length <= 1) {
    const home = stack[0];
    if (home && home.name === 'home') {
      open(() => import('./screens/confirm.js').then(m => () => m.ConfirmScreen({
        title: 'Exit Orama?',
        message: '',
        confirmLabel: 'Exit',
        confirmIcon: icons.leave,
        danger: false,
        run: () => { exitApp(); return false; },
      })), { onError: exitApp });
      return;
    }
    exitApp();
    return;
  }
  destroy(stack.pop());
  reveal(stack[stack.length - 1], 'back');
}

// Drop every screen above the one named `name` (the rail's Home).
export function popTo(name) {
  const at = stack.findIndex(s => s.name === name);
  if (at < 0) return false;
  cancelPending();
  if (at === stack.length - 1) return false;
  while (stack.length - 1 > at) destroy(stack.pop());
  reveal(stack[at], 'back');
  return true;
}

export function top() {
  return stack[stack.length - 1];
}
