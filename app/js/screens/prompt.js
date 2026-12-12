// A one-field text entry (address, password). Focusing the input brings up
// the TV keyboard (Samsung IME or the webOS virtual keyboard); Done or OK saves, Back cancels.
import { h } from '../util/dom.js';
import { useAmbience } from '../ui/backdrop.js';
import * as router from '../router.js';

const IME_DONE = 65376;
const IME_CANCEL = 65385;

export function PromptScreen({ title, hint = '', value = '', placeholder = '', secret = false, numeric = false, onDone, onCancel }) {
  const el = h('div', 'screen prompt');
  const ambience = useAmbience();
  h('h1', 'settings-title', el).textContent = title;
  const bar = h('div', 'search-bar prompt-bar', el);
  const input = h('input', 'search-input prompt-input', bar);
  input.type = secret ? 'password' : 'text';
  if (numeric) { input.inputMode = 'numeric'; input.setAttribute('pattern', '[0-9]*'); }
  input.value = value;
  input.placeholder = placeholder;
  input.setAttribute('autocomplete', 'off');
  input.setAttribute('autocapitalize', 'off');
  const hintEl = h('div', 'prompt-hint', el);
  // With the keyboard dismissed, OK opens it again rather than saving.
  const paintHint = typing => { hintEl.textContent = (hint ? hint + '  ·  ' : '') + (typing ? 'OK to save' : 'OK to type') + ', Back to cancel'; };
  paintHint(true);
  input.addEventListener('focus', () => paintHint(true));
  input.addEventListener('blur', () => paintHint(false));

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
