import assert from 'node:assert/strict';
import { test } from 'node:test';

const classes = new Set();
globalThis.document = {
  documentElement: {
    classList: {
      toggle(name, on) { if (on) classes.add(name); else classes.delete(name); },
      contains(name) { return classes.has(name); },
    },
  },
};
globalThis.localStorage = new Map();
localStorage.getItem = key => localStorage.get(key) ?? null;
localStorage.setItem = (key, value) => localStorage.set(key, value);
localStorage.removeItem = key => localStorage.delete(key);

let reduce = false;
globalThis.matchMedia = query => ({
  matches: reduce && String(query).indexOf('prefers-reduced-motion') >= 0,
});

const motion = await import('../app/js/ui/motion.js');

test('prefers-reduced-motion turns animations off even when Settings leave them on', () => {
  reduce = false;
  motion.apply();
  assert.equal(motion.enabled(), true);
  assert.equal(document.documentElement.classList.contains('no-motion'), false);

  reduce = true;
  motion.apply();
  assert.equal(motion.enabled(), false);
  assert.equal(document.documentElement.classList.contains('no-motion'), true);
});
