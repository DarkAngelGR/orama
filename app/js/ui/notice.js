// A short message at the bottom of the screen, outside any one screen.
import { h, setText, toggleClass } from '../util/dom.js';
import { report } from '../util/report.js';
import { shownFailure } from '../util/format.js';

let el = null;
let timer = 0;
let frame = 0;
let showingFail = false;

export function notice(text, ms = 7000) {
  const fail = shownFailure(text);
  if (fail) {
    try { report('error', '', text); } catch (e) {}
  }
  // A failure stays up; a later success must not cover it.
  if (showingFail && el && el.classList.contains('on') && !fail) return;
  if (!el) el = h('div', 'toast notice', document.getElementById('app') || document.body);
  setText(el, text);
  showingFail = fail;
  // next frame, so the fade-in runs on a fresh element
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(() => { frame = 0; toggleClass(el, 'on', true); });
  clearTimeout(timer);
  timer = setTimeout(() => {
    showingFail = false;
    toggleClass(el, 'on', false);
  }, ms);
}

export function hideNotice() {
  if (!el) return;
  clearTimeout(timer);
  showingFail = false;
  // A notice whose fade-in is still queued must not appear after this.
  cancelAnimationFrame(frame);
  frame = 0;
  toggleClass(el, 'on', false);
}
