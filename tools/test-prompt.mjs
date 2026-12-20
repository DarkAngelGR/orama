import assert from 'node:assert/strict';
import { test } from 'node:test';

function makeClassList(el) {
  const set = new Set();
  return {
    add(...names) { names.forEach(n => set.add(n)); el._syncClass(); },
    remove(...names) { names.forEach(n => set.delete(n)); el._syncClass(); },
    toggle(name, force) {
      const on = force === undefined ? !set.has(name) : !!force;
      if (on) set.add(name);
      else set.delete(name);
      el._syncClass();
      return on;
    },
    contains(name) { return set.has(name); },
    _set: set,
  };
}

function makeEl(tag = 'div') {
  const listeners = new Map();
  const el = {
    tagName: tag.toUpperCase(),
    children: [],
    parentNode: null,
    style: {},
    value: '',
    type: 'text',
    _className: '',
    _text: '',
    _syncClass() { this._className = Array.from(this.classList._set).join(' '); },
    get className() { return this._className; },
    set className(v) {
      this.classList._set.clear();
      String(v || '').split(/\s+/).filter(Boolean).forEach(c => this.classList._set.add(c));
      this._className = String(v || '');
    },
    get textContent() { return this._text; },
    set textContent(v) { this._text = String(v == null ? '' : v); },
    appendChild(child) {
      if (child.parentNode) {
        const idx = child.parentNode.children.indexOf(child);
        if (idx >= 0) child.parentNode.children.splice(idx, 1);
      }
      child.parentNode = this;
      this.children.push(child);
      return child;
    },
    insertBefore(child, ref) {
      if (child.parentNode) {
        const oldIdx = child.parentNode.children.indexOf(child);
        if (oldIdx >= 0) child.parentNode.children.splice(oldIdx, 1);
      }
      child.parentNode = this;
      const idx = ref ? this.children.indexOf(ref) : -1;
      if (idx >= 0) this.children.splice(idx, 0, child);
      else this.children.push(child);
      return child;
    },
    removeChild(child) {
      const idx = this.children.indexOf(child);
      if (idx >= 0) this.children.splice(idx, 1);
      child.parentNode = null;
      return child;
    },
    remove() {
      if (this.parentNode) this.parentNode.removeChild(this);
    },
    setAttribute() {},
    getContext(type) {
      if (type !== '2d') return null;
      return {
        createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
        putImageData: noop,
      };
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatch(type, evt = {}) {
      for (const fn of listeners.get(type) || []) fn(evt);
    },
    focus() {
      rootDoc.activeElement = this;
      this.dispatch('focus');
    },
    blur() {
      if (rootDoc.activeElement === this) rootDoc.activeElement = rootDoc.body;
      this.dispatch('blur');
    },
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
    querySelectorAll(sel) {
      const parts = sel.trim().split(/\s+/);
      let current = [this];
      for (const part of parts) {
        const classes = part.split('.').filter(Boolean);
        const next = [];
        const walk = node => {
          for (const c of node.children) {
            if (classes.every(cls => c.classList.contains(cls))) next.push(c);
            walk(c);
          }
        };
        for (const root of current) walk(root);
        current = next;
      }
      return current;
    },
  };
  el.classList = makeClassList(el);
  return el;
}

const noop = () => {};
const rootDoc = {
  documentElement: makeEl('html'),
  body: makeEl('body'),
  activeElement: null,
  addEventListener: noop,
  removeEventListener: noop,
  createElement: tag => makeEl(tag),
  getElementById: () => null,
  querySelectorAll: sel => rootDoc.body.querySelectorAll(sel),
};
globalThis.document = rootDoc;
globalThis.window = { addEventListener: noop, removeEventListener: noop };
const storageMap = new Map();
globalThis.localStorage = {
  getItem: k => storageMap.has(k) ? storageMap.get(k) : null,
  setItem: (k, v) => storageMap.set(k, String(v)),
  removeItem: k => storageMap.delete(k),
};
globalThis.requestAnimationFrame = () => 0;
globalThis.cancelAnimationFrame = noop;

const router = await import('../app/js/router.js');
const { PromptScreen } = await import('../app/js/screens/prompt.js');

test('PromptScreen blurs first on Back while editing, stays open with visible Cancel, and preserves OK/IME save', () => {
  const container = makeEl('div');
  rootDoc.body.appendChild(container);
  let onKeyHandler = null;
  // Drive router.back / stack directly.
  router.init(container, () => false);
  const base = { el: makeEl('div'), name: 'settings' };
  router.reset(base);

  const done = [];
  let cancelled = 0;
  const prompt = PromptScreen({
    title: 'Server address',
    value: '192.168.1.5',
    onDone: v => done.push(v),
    onCancel: () => { cancelled++; },
  });
  router.push(prompt);

  const input = prompt.el.querySelector('.prompt-input');
  const ring = prompt.el.querySelector('.prompt-ring');
  const buttons = prompt.el.querySelectorAll('.modal-actions .btn');
  const cancelBtn = buttons.find(b => b.children.some(c => c.textContent === 'Cancel'));
  const okBtn = buttons.find(b => b.children.some(c => c.textContent === 'OK'));
  assert.ok(cancelBtn, 'Cancel button must be visible');
  assert.ok(okBtn, 'OK button must be visible');
  assert.equal(rootDoc.activeElement, input);
  assert.equal(ring.classList.contains('on'), true);
  assert.equal(cancelBtn.classList.contains('focus'), false);

  // First Back while editing blurs the input, focuses Cancel, and keeps Prompt open.
  assert.equal(prompt.onKey('back'), true);
  assert.equal(router.top(), prompt);
  assert.notEqual(rootDoc.activeElement, input);
  assert.equal(ring.classList.contains('on'), false);
  assert.equal(cancelBtn.classList.contains('focus'), true);
  assert.equal(cancelled, 0);

  // Up re-focuses input (opens IME again).
  assert.equal(prompt.onKey('up'), true);
  assert.equal(rootDoc.activeElement, input);
  assert.equal(ring.classList.contains('on'), true);
  assert.equal(cancelBtn.classList.contains('focus'), false);

  // OK while editing saves directly.
  input.value = ' 10.0.0.2 ';
  assert.equal(prompt.onKey('enter'), true);
  assert.deepEqual(done, ['10.0.0.2']);
  assert.equal(cancelled, 0);
  assert.equal(router.top(), base);

  // Test Cancel button activation and second-Back cancel.
  const prompt2 = PromptScreen({
    title: 'Second',
    onDone: v => done.push(v),
    onCancel: () => { cancelled++; },
  });
  router.push(prompt2);
  assert.equal(prompt2.onKey('back'), true); // blurs to Cancel
  assert.equal(prompt2.onKey('enter'), true); // activates Cancel
  assert.equal(cancelled, 1);
  assert.equal(router.top(), base);

  // Test IME_CANCEL blurs and stays open, then Back cancels and pops.
  const prompt3 = PromptScreen({
    title: 'Third',
    onDone: v => done.push(v),
    onCancel: () => { cancelled++; },
  });
  router.push(prompt3);
  const input3 = prompt3.el.querySelector('.prompt-input');
  input3.dispatch('keydown', { keyCode: 65385 }); // IME_CANCEL
  assert.equal(router.top(), prompt3);
  assert.notEqual(rootDoc.activeElement, input3);
  // Second Back returns false so router pops.
  assert.equal(prompt3.onKey('back'), false);
  assert.equal(cancelled, 2);
  router.back();
  assert.equal(router.top(), base);

  // Test IME_DONE saves.
  const prompt4 = PromptScreen({
    title: 'Fourth',
    value: 'abc',
    onDone: v => done.push(v),
    onCancel: () => { cancelled++; },
  });
  router.push(prompt4);
  const input4 = prompt4.el.querySelector('.prompt-input');
  // A repeat rejected by input.js can still reach the new input element.
  input4.dispatch('keydown', { keyCode: 13, repeat: true });
  assert.equal(router.top(), prompt4);
  input4.dispatch('keydown', { keyCode: 65376 }); // IME_DONE
  assert.deepEqual(done, ['10.0.0.2', 'abc']);
  assert.equal(router.top(), base);

  container.remove();
});

test('PromptScreen PIN mode preserves 4-digit masking, OK save, and Back blur-first', () => {
  const container = makeEl('div');
  rootDoc.body.appendChild(container);
  router.init(container, () => false);
  const base = { el: makeEl('div'), name: 'users' };
  router.reset(base);

  const done = [];
  let cancelled = 0;
  const prompt = PromptScreen({
    title: 'Enter PIN',
    numeric: true,
    secret: true,
    onDone: v => done.push(v),
    onCancel: () => { cancelled++; },
  });
  router.push(prompt);

  const input = prompt.el.querySelector('.pin-input');
  const boxes = prompt.el.querySelectorAll('.pin-box');
  assert.equal(boxes.length, 4);
  assert.equal(boxes[0].classList.contains('cur'), true);

  input.value = '12a3';
  input.dispatch('input');
  assert.equal(input.value, '123');
  assert.equal(boxes[0].textContent, '•');
  assert.equal(boxes[2].textContent, '•');
  assert.equal(boxes[3].classList.contains('cur'), true);

  // Back while editing blurs PIN boxes and keeps Prompt open on Cancel.
  assert.equal(prompt.onKey('back'), true);
  assert.equal(router.top(), prompt);
  assert.equal(boxes.some(b => b.classList.contains('cur')), false);

  // Right moves to OK button and Enter saves the PIN.
  assert.equal(prompt.onKey('right'), true);
  assert.equal(prompt.onKey('enter'), true);
  assert.deepEqual(done, ['123']);
  assert.equal(cancelled, 0);
  assert.equal(router.top(), base);

  container.remove();
});
