// A single-choice list that slides over the right side of a screen. The owning
// screen routes keys to onKey() while isOpen.
import { h, setText, setTransform, toggleClass } from '../util/dom.js';

const VISIBLE = 11; // rows that fit in .choice-list
const ROW = 76;     // .choice-picker .tracks-opt height + margin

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
      const found = Array.prototype.slice.call(this.parent.querySelectorAll('.setting.focus, .srow.focus, .scat.focus'));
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

const LETTER_COLS = 6;

function normalizeLetterEntry(entry) {
  if (typeof entry === 'string') return { label: entry, value: entry };
  if (!entry || typeof entry !== 'object') return { label: '', value: entry };
  const label = entry.label != null ? String(entry.label) : (entry.title != null ? String(entry.title) : '');
  return { label, value: entry };
}

// Six-column letter matrix sheet used by Library Jump.
// Supports:
//   open(letters, current, onPick, onClose)
//   open(title, letters, current, onPick, onClose)
//   open({ title, letters, current, onPick, onClose })
export class LetterPicker {
  constructor(parent) {
    this.parent = parent;
    this.el = h('div', 'choice-picker letter-picker hidden', parent);
    this.head = h('div', 'choice-head', this.el);
    this.gridEl = h('div', 'letter-grid', this.el);
    this.cells = [];
    this.index = 0;
    this.onPick = null;
    this.onClose = null;
    this.suspended = null;
  }

  get isOpen() {
    return !this.el.classList.contains('hidden');
  }

  open(arg0, arg1, arg2, arg3, arg4) {
    let title = 'Jump to letter';
    let letters;
    let current;
    let onPick;
    let onClose;
    if (typeof arg0 === 'string') {
      title = arg0;
      letters = arg1;
      current = arg2;
      onPick = arg3;
      onClose = arg4;
    } else if (Array.isArray(arg0)) {
      letters = arg0;
      current = arg1;
      onPick = arg2;
      onClose = arg3;
    } else {
      const opts = arg0 || {};
      if (opts.title) title = opts.title;
      letters = opts.letters;
      current = opts.current;
      onPick = opts.onPick;
      onClose = opts.onClose;
    }
    const list = (letters || []).map(normalizeLetterEntry).filter(c => c.label);
    setText(this.head, title);
    this.onPick = onPick || null;
    this.onClose = onClose || null;
    this.gridEl.innerHTML = '';
    this.cells = list.map(entry => {
      const cell = {
        label: entry.label,
        value: entry.value,
        on: current != null && (entry.value === current || entry.label === String(current)),
        el: h('div', 'letter-cell', this.gridEl),
      };
      setText(cell.el, cell.label);
      toggleClass(cell.el, 'on', cell.on);
      return cell;
    });
    const curIdx = this.cells.findIndex(c => c.on);
    this.index = curIdx >= 0 ? curIdx : 0;
    this.el.classList.remove('hidden');
    if (this.parent) {
      toggleClass(this.parent, 'picker-open', true);
      const found = Array.prototype.slice.call(this.parent.querySelectorAll('.setting.focus, .srow.focus, .scat.focus'));
      found.forEach(e => e.classList.remove('focus'));
      this.suspended = (this.suspended || []).concat(found);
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
    this.cells.forEach((c, i) => toggleClass(c.el, 'focus', i === this.index));
  }

  onKey(action) {
    if (!this.isOpen) return false;
    const n = this.cells.length;
    if (action === 'back') {
      const fn = this.onClose;
      this.onClose = null;
      this.close();
      if (fn) fn();
      return true;
    }
    if (!n) return true;
    if (action === 'left') {
      if (this.index % LETTER_COLS > 0) this.index -= 1;
    } else if (action === 'right') {
      if (this.index % LETTER_COLS < LETTER_COLS - 1 && this.index + 1 < n) this.index += 1;
    } else if (action === 'up') {
      if (this.index - LETTER_COLS >= 0) this.index -= LETTER_COLS;
    } else if (action === 'down') {
      if (this.index + LETTER_COLS < n) {
        this.index += LETTER_COLS;
      } else if (Math.floor(this.index / LETTER_COLS) < Math.floor((n - 1) / LETTER_COLS)) {
        this.index = n - 1;
      }
    } else if (action === 'enter') {
      const cell = this.cells[this.index];
      this.onClose = null;
      this.close();
      if (cell && this.onPick) this.onPick(cell.value);
      return true;
    }
    this.render();
    return true;
  }
}
