// A single-choice list that slides over the right side of a screen. The owning
// screen routes keys to onKey() while isOpen.
import { h, setText, setTransform, toggleClass } from '../util/dom.js';

const VISIBLE = 11; // rows that fit in .choice-list
const ROW = 68;     // .choice-picker .tracks-opt height + margin

export class Picker {
  constructor(parent) {
    this.parent = parent;
    this.el = h('div', 'choice-picker hidden', parent);
    this.head = h('div', 'choice-head', this.el);
    const viewport = h('div', 'choice-list', this.el);
    this.list = h('div', 'choice-track', viewport);
    this.options = [];
    this.index = 0;
    this.onPick = null;
    this.onClose = null;
  }

  get isOpen() {
    return !this.el.classList.contains('hidden');
  }

  // options: [{ label, on, value }]. onClose runs for Back, not for a pick.
  open(title, options, onPick, onClose) {
    setText(this.head, title);
    this.options = options;
    this.onPick = onPick;
    this.onClose = onClose || null;
    this.index = Math.max(0, options.findIndex(o => o.on));
    this.list.innerHTML = '';
    options.forEach(o => {
      o.el = h('div', 'tracks-opt' + (o.detail ? ' two-line' : ''), this.list);
      if (o.detail) {
        h('div', 'tracks-opt-label', o.el).textContent = o.label;
        h('div', 'tracks-opt-detail', o.el).textContent = o.detail;
      } else {
        o.el.textContent = o.label;
      }
      toggleClass(o.el, 'on', !!o.on);
    });
    this.el.classList.remove('hidden');
    if (this.parent) {
      toggleClass(this.parent, 'picker-open', true);
      // List rows behind the picker go fully idle (their details are styled
      // for the focused fill), and get their focus back when it closes.
      const found = Array.prototype.slice.call(this.parent.querySelectorAll('.setting.focus'));
      found.forEach(e => e.classList.remove('focus'));
      this.suspended = (this.suspended || []).concat(found);   // reopened while open: keep the first set
    }
    this.render();
  }

  close() {
    this.el.classList.add('hidden');
    if (this.parent) toggleClass(this.parent, 'picker-open', false);
    if (this.suspended) {
      this.suspended.forEach(e => { if (e.isConnected) e.classList.add('focus'); });
      this.suspended = null;
    }
  }

  render() {
    this.options.forEach((o, i) => toggleClass(o.el, 'focus', i === this.index));
    const first = Math.max(0, Math.min(this.index - (VISIBLE >> 1), this.options.length - VISIBLE));
    setTransform(this.list, 'translateY(' + (-first * ROW) + 'px)');
  }

  onKey(action) {
    if (action === 'up') this.index = Math.max(0, this.index - 1);
    else if (action === 'down') this.index = Math.min(this.options.length - 1, this.index + 1);
    else if (action === 'back' || action === 'left') {
      const fn = this.onClose;
      this.onClose = null;
      this.close();
      if (fn) fn();
      return true;
    } else if (action === 'enter') {
      const o = this.options[this.index];
      this.onClose = null;
      this.close();
      if (o && this.onPick) this.onPick(o.value);
      return true;
    }
    this.render();
    return true;
  }
}
