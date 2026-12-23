// A one-field text or 4-digit PIN entry. Focusing the input brings up the TV
// keyboard (Samsung IME or webOS virtual keyboard); Done or OK saves, Back cancels.
import { h, setText, toggleClass } from '../util/dom.js';
import { useAmbience } from '../ui/backdrop.js';
import * as router from '../router.js';

const IME_DONE = 65376;
const IME_CANCEL = 65385;

export function PromptScreen({ title, hint = '', value = '', placeholder = '', secret = false, numeric = false, confirmHint, onDone, onCancel }) {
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
  const actions = h('div', 'modal-actions', card);
  const cancelBtn = h('div', 'btn', actions);
  h('span', '', cancelBtn).textContent = 'Cancel';
  const okBtn = h('div', 'btn primary', actions);
  h('span', '', okBtn).textContent = 'OK';

  let editing = true;
  let btnIdx = 0; // 0 Cancel, 1 OK
  let done = false;
  let hiding = false;
  let focusTimer = 0;

  const paintHint = typing => {
    setText(
      hintEl,
      (hint ? hint + ' · ' : '') + (typing ? (confirmHint || 'OK to save') + ' · Back to stop typing' : 'Up to type · Back to cancel'),
    );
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

  function render() {
    paintHint(editing);
    if (ring) toggleClass(ring, 'on', editing);
    paintBoxes(editing);
    toggleClass(cancelBtn, 'focus', !editing && btnIdx === 0);
    toggleClass(okBtn, 'focus', !editing && btnIdx === 1);
  }

  function focusInput() {
    if (done || hiding) return;
    editing = true;
    input.focus();
    render();
  }

  function blurInput() {
    clearTimeout(focusTimer);
    editing = false;
    btnIdx = 0;
    input.blur();
    render();
  }

  render();

  input.addEventListener('input', () => paintBoxes(editing));
  input.addEventListener('focus', () => {
    if (done || hiding) return;
    editing = true;
    render();
  });
  input.addEventListener('blur', () => {
    if (done || hiding) return;
    editing = false;
    btnIdx = 0;
    render();
  });

  function save() {
    if (done) return;
    done = true;
    clearTimeout(focusTimer);
    input.blur();
    router.back();
    onDone(input.value.trim());
  }

  function cancel() {
    if (done) return;
    done = true;
    clearTimeout(focusTimer);
    input.blur();
    router.back();
    if (onCancel) onCancel();
  }

  input.addEventListener('keydown', e => {
    // Enter goes through input.js, which suppresses held OK across prompts.
    if (e.keyCode === IME_DONE) save();
    else if (e.keyCode === IME_CANCEL) blurInput();
  });

  return {
    el,
    name: 'prompt',
    onShow() {
      hiding = false;
      /* keep the screen underneath visible */
      clearTimeout(focusTimer);
      focusInput();
      focusTimer = setTimeout(focusInput, 50);
    },
    onHide() {
      hiding = true;
      clearTimeout(focusTimer);
      editing = false;
      input.blur();
    },
    destroy() {
      hiding = true;
      clearTimeout(focusTimer);
    },
    onKey(action) {
      if (editing) {
        if (action === 'enter') { save(); return true; }
        if (action === 'back' || action === 'down') { blurInput(); return true; }
        return true;
      }
      if (action === 'up') { focusInput(); return true; }
      if (action === 'left') { btnIdx = 0; render(); return true; }
      if (action === 'right') { btnIdx = 1; render(); return true; }
      if (action === 'enter') {
        if (btnIdx === 0) cancel();
        else save();
        return true;
      }
      if (action === 'back') {
        clearTimeout(focusTimer);
        // The router pops after this returns. onCancel must not pop again.
        if (onCancel && !done) { done = true; onCancel(); }
        return false;
      }
      return true;
    },
  };
}
