// Vertical, virtualized poster grid for whole libraries.
// The track moves by transform. Rows are recycled and share the track's layer.
import { h, setTransform, toggleClass } from '../util/dom.js';
import { createTile, fillTile, prefetchTile, KINDS } from './tile.js';
import { isFast } from '../input.js';

export const GRID_LAYOUT = { top: 234, height: 846, gapX: 36, gapY: 28, captionH: 32 };

export class Grid {
  constructor({ cols = 7, kind = 'grid', gapX = 36, gapY = 28, captionH = 32, top = 234, height = 846, getItem, total = 0, onFocus, onSelect, onNeed, waitForItems = false }) {
    this.cols = cols;
    this.size = KINDS[kind];
    this.stepX = this.size.w + gapX;
    this.stepY = this.size.h + (captionH === 32 ? 8 : 10) + captionH + gapY;
    this.getItem = getItem;
    this.total = total;
    this.onFocus = onFocus;
    this.onSelect = onSelect;
    this.onNeed = onNeed;
    // Paged data: focus never lands on a slot whose title hasn't loaded. It
    // waits on the last loaded one and moves when the page arrives.
    this.waitForItems = waitForItems;
    this.pending = null;
    this.index = 0;
    this.lastRow = 0;
    this.active = true;
    this.kind = kind;
    this.scrollRow = 0;

    this.el = h('div', 'grid');
    this.el.style.top = top + 'px';
    this.el.style.height = height + 'px';
    this.track = h('div', 'grid-track', this.el);
    this.ring = h('div', 'ring on', this.track);
    this.ring.style.top = '0px';
    this.ring.style.width = (this.size.w + 16) + 'px';
    this.ring.style.height = (this.size.h + 16) + 'px';
    this.ring.style.transformOrigin = 'center center';

    this.visibleRows = Math.ceil(height / this.stepY) + 1;
    this.poolRows = this.visibleRows + 2;
    this.rows = [];
    for (let r = 0; r < this.poolRows; r++) {
      const rowEl = h('div', 'grid-row', this.track);
      const tiles = [];
      for (let c = 0; c < cols; c++) {
        const tile = createTile(kind, { caption: true, captionH });
        setTransform(tile.el, 'translateX(' + c * this.stepX + 'px)');
        rowEl.appendChild(tile.el);
        tiles.push(tile);
      }
      this.rows.push({ el: rowEl, tiles, row: -1 });
    }
    this.render();
  }

  get rowCount() {
    return Math.ceil(this.total / this.cols);
  }

  setTotal(total) {
    this.total = total;
    if (this.index >= total) this.index = Math.max(0, total - 1);   // never focus a slot that is gone
    this.refresh();
  }

  current() {
    return this.getItem(this.index);
  }

  // Data for some rows arrived: re-fill whatever is on screen.
  refresh() {
    for (const r of this.rows) r.row = -1;
    this.render();
    const p = this.pending;
    if (p != null && (p >= this.total || this.getItem(p))) {
      this.pending = null;
      if (p < this.total) this.focusIndex(p);
    }
  }

  move(dx, dy) {
    const col = this.index % this.cols;
    let next = this.index;
    if (dx) {
      if (col + dx < 0 || col + dx >= this.cols) return false;
      next += dx;
    }
    if (dy) next += dy * this.cols;
    if (next < 0) return false;
    if (next >= this.total) {
      // Moving down into a short last row lands on its last item.
      if (dy > 0 && Math.floor(next / this.cols) < this.rowCount) next = this.total - 1;
      else return false;
    }
    if (next === this.index) return false;
    this.focusIndex(next);
    return true;
  }

  focusIndex(i) {
    const next = Math.max(0, Math.min(this.total - 1, i));
    if (this.waitForItems && !this.getItem(next)) {
      this.pending = next;   // pressing again asks again, which also retries a failed page
      if (this.onNeed) this.onNeed(next, next, true);   // explicit: may retry a failed page
      return;
    }
    this.pending = null;
    this.index = next;
    this.render();
    if (this.onFocus) this.onFocus(this.current(), this.index);
  }

  select() {
    const item = this.current();
    if (item && this.onSelect) this.onSelect(item, this.index);
  }

  // Only the ring drops when another zone takes focus.
  setActive(on) {
    this.active = !!on;
    toggleClass(this.ring, 'on', this.active);
    this.markHot();
  }

  markHot() {
    for (const slot of this.rows) {
      if (slot.row < 0) continue;
      for (let c = 0; c < this.cols; c++) {
        toggleClass(slot.tiles[c].el, 'hot', this.active && slot.row * this.cols + c === this.index);
      }
    }
  }

  render() {
    // While loading, the ring stays on the first placeholder.
    toggleClass(this.el, 'empty', this.total === 0 && !this.loading);
    const focusRow = Math.floor(this.index / this.cols);
    // Keep the focused row second from the top (first row at the very top).
    this.scrollRow = Math.max(0, focusRow - 1);
    const firstRow = Math.max(0, this.scrollRow - 1);
    const lastRow = Math.min(this.rowCount, firstRow + this.poolRows);

    for (let r = firstRow; r < lastRow; r++) {
      const slot = this.rows[r % this.poolRows];
      const same = slot.row === r;
      if (same) {
        for (let c = 0; c < this.cols; c++) toggleClass(slot.tiles[c].el, 'hot', this.active && r * this.cols + c === this.index);
        continue;
      }
      slot.row = r;
      slot.el.style.visibility = '';
      setTransform(slot.el, 'translateY(' + r * this.stepY + 'px)');
      for (let c = 0; c < this.cols; c++) {
        const i = r * this.cols + c;
        const tile = slot.tiles[c];
        if (i < this.total) {
          tile.el.style.visibility = '';
          fillTile(tile, this.getItem(i) || null);
          toggleClass(tile.el, 'hot', this.active && i === this.index);
        } else {
          tile.el.style.visibility = 'hidden';
          toggleClass(tile.el, 'hot', false);
        }
      }
    }
    for (const slot of this.rows) {
      if (slot.row < firstRow || slot.row >= lastRow) {
        slot.row = -1;
        slot.el.style.visibility = 'hidden';
      }
    }
    if (this.onNeed) this.onNeed(firstRow * this.cols, lastRow * this.cols + this.cols * 4);
    // Posters for the rows about to scroll in, in the direction you're going
    // (three rows while a key is held, so fast scrolling shows fewer blanks).
    const up = focusRow < this.lastRow;
    this.lastRow = focusRow;
    const ahead = isFast() ? 3 : 1;
    for (let k = 0; k < ahead; k++) {
      const r = up ? firstRow - 1 - k : lastRow + k;
      if (r < 0 || r >= this.rowCount) break;
      for (let c = 0; c < this.cols; c++) {
        const it = r * this.cols + c < this.total && this.getItem(r * this.cols + c);
        if (it) prefetchTile(this.kind, it);
      }
    }

    setTransform(this.track, 'translateY(' + (-this.scrollRow * this.stepY) + 'px)');
    const col = this.index % this.cols;
    setTransform(this.ring, 'translate(' + (col * this.stepX - 8) + 'px,' + (focusRow * this.stepY - 8) + 'px)');
  }
}
