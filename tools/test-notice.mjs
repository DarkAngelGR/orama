import assert from 'node:assert/strict';
import { test } from 'node:test';

// A tiny DOM: just enough for notice.js.
const frames = new Map();
let nextFrame = 1;
globalThis.requestAnimationFrame = fn => { const id = nextFrame++; frames.set(id, fn); return id; };
globalThis.cancelAnimationFrame = id => { frames.delete(id); };
function runFrames() { const fns = [...frames.values()]; frames.clear(); fns.forEach(fn => fn()); }
function fakeEl() {
  const classes = new Set();
  return { classList: { add: c => classes.add(c), remove: c => classes.delete(c), toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)), contains: c => classes.has(c) },
    appendChild() {}, set textContent(v) { this._t = v; }, get textContent() { return this._t; }, className: '', has: c => classes.has(c) };
}
let made = null;
globalThis.document = {
  createElement: () => (made = fakeEl()),
  getElementById: () => ({ appendChild() {} }),
  body: { appendChild() {} },
};
globalThis.window = {};

const { notice, hideNotice } = await import('../app/js/ui/notice.js');

test('hiding a notice before its fade-in frame keeps it hidden', () => {
  notice('Radarr is down · Server');
  hideNotice();
  runFrames();
  assert.equal(made.classList.contains('on'), false);
});

test('a notice still shows normally', () => {
  notice('Updating Radarr…');
  runFrames();
  assert.equal(made.classList.contains('on'), true);
  hideNotice();
  assert.equal(made.classList.contains('on'), false);
});
