// A one-field text or 4-digit PIN entry. Focusing the input brings up the TV
// keyboard (Samsung IME or webOS virtual keyboard); Done or OK saves, Back cancels.
import { h, setText, toggleClass } from '../util/dom.js';
import { useAmbience } from '../ui/backdrop.js';
import * as router from '../router.js';

const IME_DONE = 65376;
const IME_CANCEL = 65385;

export function PromptScreen({ title, hint = '', value = '', placeholder = '', secret = false, numeric = false, onDone, onCancel }) {
  const el = h('div', 'screen prompt');
  const ambience = useAmbience();
  const wrap = h('div', 'modal-wrap', el);
  const card = h('div', 'modal-card', wrap);
  h('h2', 'modal-title', card).textContent = title;

  let input;
  let ring = null;
  let boxes = [];

  if (numeric) {
    const pinWrap = h('div', 'pin-wrap', card);
    for (let i = 0; i < 4; i++) boxes.push(h('div', 'pin-box', pinWrap));
    input = h('input', 'pin-input', pinWrap);
    input.type = secret ? 'password' : 'text';
    input.inputMode = 'numeric';
    input.maxLength = 4;
    input.setAttribute('pattern', '[0-9]*');
    input.value = String(value || '').replace(/\D/g, '').slice(0, 4);
  } else {
    const field = h('div', 'prompt-field', card);
    ring = h('div', 'ring prompt-ring on', field);
    input = h('input', 'prompt-input', field);
    input.type = secret ? 'password' : 'text';
    input.value = value;
    input.placeholder = placeholder;
  }

  input.setAttribute('autocomplete', 'off');
  input.setAttribute('autocapitalize', 'off');

  const hintEl = h('div', 'prompt-hint', card);
  const paintHint = typing => {
    setText(hintEl, (hint ? hint + ' · ' : '') + (typing ? 'OK to save' : 'OK to type') + ', Back to cancel');
  };

  function paintBoxes(focused) {
    if (!numeric) return;
    const raw = String(input.value || '').replace(/\D/g, '').slice(0, 4);
    if (input.value !== raw) input.value = raw;
    const active = focused ? Math.min(3, raw.length) : -1;
    boxes.forEach((b, i) => {
      const ch = raw[i];
      setText(b, ch ? (secret ? '•' : ch) : '');
      toggleClass(b, 'cur', i === active);
    });
  }

  paintHint(true);
  paintBoxes(true);

  input.addEventListener('input', () => paintBoxes(document.activeElement === input));
  input.addEventListener('focus', () => {
    paintHint(true);
    if (ring) toggleClass(ring, 'on', true);
    paintBoxes(true);
  });
  input.addEventListener('blur', () => {
    paintHint(false);
    if (ring) toggleClass(ring, 'on', false);
    paintBoxes(false);
  });

  let done = false;
  let focusTimer = 0;
  function save() {
    if (done) return;
    done = true;
    input.blur();
    router.back();
    onDone(input.value.trim());
  }

  input.addEventListener('keydown', e => {
    if (e.keyCode === IME_DONE || e.keyCode === 13) save();
    else if (e.keyCode === IME_CANCEL) input.blur();
  });

  return {
    el,
    name: 'prompt',
    onShow() {
      ambience.restore();
      input.focus();
      clearTimeout(focusTimer);
      focusTimer = setTimeout(() => input.focus(), 50);
    },
    onHide() { clearTimeout(focusTimer); input.blur(); },
    destroy() { clearTimeout(focusTimer); },
    onKey(action) {
      if (action === 'enter') {
        if (document.activeElement === input) save();
        else input.focus();
        return true;
      }
      if (action === 'back') {
        input.blur();
        // The router pops after this returns. onCancel must not pop again.
        if (onCancel && !done) { done = true; onCancel(); }
        return false;
      }
      if (action === 'up' || action === 'down') { input.focus(); return true; }
      return true;
    },
  };
}
