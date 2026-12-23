// "Are you sure?" for something that can't be undone. Cancel has the focus
// to start with, so a stray OK does nothing. While the action runs, keys
// are ignored and its progress shows underneath; on failure the message
// stays up and Back closes it.
import { h, setText, toggleClass } from '../util/dom.js';
import { useAmbience } from '../ui/backdrop.js';
import * as router from '../router.js';
import * as icons from '../ui/icons.js';
import { error } from '../util/log.js';

export function ConfirmScreen({ title, message, confirmLabel = 'Delete', confirmIcon = icons.trash, danger = true, run }) {
  const el = h('div', 'screen confirm');
  const ambience = useAmbience();
  const wrap = h('div', 'modal-wrap', el);
  const card = h('div', 'modal-card', wrap);
  h('h2', 'modal-title', card).textContent = title;
  const body = h('div', 'modal-body', card);
  if (message) setText(body, message);
  else toggleClass(body, 'hidden', true);

  const bar = h('div', 'modal-actions', card);
  const cancel = h('div', 'btn', bar);
  h('span', '', cancel).textContent = 'Cancel';
  const ok = h('div', 'btn' + (danger ? ' danger' : ''), bar);
  if (confirmIcon) ok.innerHTML = confirmIcon;
  h('span', '', ok).textContent = confirmLabel;

  const status = h('div', 'modal-status', card);

  let index = 0;     // 0 Cancel, 1 confirm
  let busy = false;
  let done = false;

  function render() {
    toggleClass(cancel, 'focus', !busy && index === 0);
    toggleClass(ok, 'focus', !busy && index === 1);
    toggleClass(bar, 'busy', busy);
  }

  async function go() {
    busy = true;
    render();
    try {
      const stayed = await run(text => setText(status, text));
      // A caller that returns false (Exit, when the TV did not close) stays usable.
      if (stayed === false) { busy = false; render(); return; }
      done = true;
    } catch (e) {
      error('confirm failed', e);
      toggleClass(status, 'error', true);
      setText(status, e.message || String(e));
      busy = false;
      index = 0;
      render();
    }
  }

  render();

  return {
    el,
    name: 'confirm',
    onShow() { /* keep the screen underneath visible */ },
    onKey(action) {
      if (busy || done) return true;
      if (action === 'left') { index = 0; render(); return true; }
      if (action === 'right') { index = 1; render(); return true; }
      if (action === 'enter') {
        if (index === 0) router.back();
        else { toggleClass(status, 'error', false); go(); }
        return true;
      }
      return action !== 'back';
    },
  };
}
