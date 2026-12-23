// Horizontal, virtualized row. A single ring moves with the horizontal track
// and settles at the first visible frame.
import { h, setText, setTransform, toggleClass } from '../util/dom.js';
import { createTile, fillTile, prefetchTile, KINDS } from './tile.js';
import { isFast } from '../input.js';

const GAP = 32;
const LEFT = 80;
const BEHIND = 2;   // tiles kept to the left of focus (one is peeking on screen)
const AHEAD = 3;    // posters warmed past the last tile (twice that while a key is held)

export class Row {
  constructor({ title, kind = 'poster', items = [], caption = false, captionH, search = false, inset = LEFT, onFocus, onSelect }) {
    this.kind = kind;
    this.size = KINDS[kind];
    this.step = this.size.w + GAP;
    this.items = items;
    this.index = 0;
    this.lastIndex = 0;
    this.active = false;
    this.title = title || '';
    this.onFocus = onFocus;
    this.onSelect = onSelect;

    this.el = h('section', 'row row-' + kind);
    this.titleEl = h('h2', 'row-title', this.el);
    setText(this.titleEl, this.title);
    this.titleEl.style.marginLeft = inset + 'px';
    if (!title) this.titleEl.classList.add('hidden');
    const clip = h('div', 'row-clip', this.el);
    clip.style.left = (inset - 10) + 'px';
    this.track = h('div', 'row-track', clip);
    this.ring = h('div', 'ring', this.track);
    this.ring.style.width = (this.size.w + 16) + 'px';
    this.ring.style.height = (this.size.h + 16) + 'px';

    this.captionH = captionH != null ? captionH : (caption ? 64 : 0);
    const internal = kind === 'wide' && caption;
    const contentH = internal ? this.size.h : this.size.h + (caption ? this.captionH + 10 : 0);
    clip.style.height = (contentH + (internal ? 20 : 10)) + 'px';
    this.height = (title ? 52 : 0) + contentH + (internal ? 26 : 16);
    this.el.style.height = this.height + 'px';

    const visible = Math.ceil((1920 - inset) / this.step);
    this.poolSize = visible + BEHIND + 2;
    this.pool = [];
    for (let i = 0; i < this.poolSize; i++) {
      const tile = createTile(kind, { caption, captionH: this.captionH, search });
      tile.index = -1;
      this.track.appendChild(tile.el);
      this.pool.push(tile);
    }
    this.render();
  }

  setItems(items, keepKey) {
    this.items = items;
    if (keepKey) {
      const i = items.findIndex(it => it.ratingKey === keepKey);
      this.index = i >= 0 ? i : Math.min(this.index, Math.max(0, items.length - 1));
    } else {
      this.index = Math.min(this.index, Math.max(0, items.length - 1));
    }
    for (const t of this.pool) { t.index = -1; t.item = undefined; }
    this.render();
  }

  setTitle(title) {
    this.title = title || '';
    setText(this.titleEl, this.title);
  }

  current() {
    return this.items[this.index];
  }

  setActive(on) {
    this.active = on;
    toggleClass(this.el, 'active', on);
    toggleClass(this.ring, 'on', on && !!this.items.length);
    this.markHot();
  }

  markHot() {
    for (const t of this.pool) {
      toggleClass(t.el, 'hot', this.active && t.index === this.index);
      // `cur` stays on the focused tile even when the row is not the active zone,
      // so the episode summary can be written onto it before Down lands there.
      toggleClass(t.el, 'cur', t.index === this.index && t.index >= 0);
    }
  }

  focusIndex(i) {
    if (!this.items.length) return;
    this.index = Math.max(0, Math.min(this.items.length - 1, i));
    this.render();
    if (this.onFocus) this.onFocus(this.current(), this);
  }

  // Returns false at the edges so the parent can decide what to do.
  move(dx) {
    const next = this.index + dx;
    if (next < 0 || next >= this.items.length) return false;
    this.index = next;
    this.render();
    if (this.onFocus) this.onFocus(this.current(), this);
    return true;
  }

  select() {
    if (this.onSelect && this.current()) this.onSelect(this.current(), this);
  }

  render() {
    const first = Math.max(0, this.index - BEHIND);
    const last = Math.min(this.items.length, first + this.poolSize);
    for (let i = first; i < last; i++) {
      const tile = this.pool[i % this.poolSize];
      if (tile.index !== i) {
        tile.index = i;
        setTransform(tile.el, 'translateX(' + i * this.step + 'px)');
        tile.el.style.visibility = '';
      }
      fillTile(tile, this.items[i]);
    }
    // Slots not covering any item this frame.
    for (const tile of this.pool) {
      if (tile.index < first || tile.index >= last) {
        tile.index = -1;
        tile.el.style.visibility = 'hidden';
      }
    }
    setTransform(this.track, 'translateX(' + (-this.index * this.step) + 'px)');
    setTransform(this.ring, 'translateX(' + this.index * this.step + 'px)');
    toggleClass(this.ring, 'on', this.active && !!this.items.length);
    toggleClass(this.el, 'empty', !this.items.length);   // no ring over an empty row
    this.markHot();
    // Posters about to scroll in, in the direction you're going.
    const dir = this.index < this.lastIndex ? -1 : 1;
    this.lastIndex = this.index;
    const n = isFast() ? AHEAD * 2 : AHEAD;
    for (let k = 0; k < n; k++) {
      const i = dir > 0 ? last + k : first - 1 - k;
      if (i < 0 || i >= this.items.length) break;
      prefetchTile(this.kind, this.items[i]);
    }
  }
}
