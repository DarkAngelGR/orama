// A poster grid for one list: a library's collections, one collection, or a
// playlist. Selecting a title opens its detail page.
import { h, setText, toggleClass } from '../util/dom.js';
import { mountCrumb, mountClock } from '../ui/rail.js';
import { dress } from '../ui/season.js';
import { openItem, playItem } from '../nav.js';
import { Grid, GRID_LAYOUT } from '../ui/grid.js';
import { focusLine } from '../ui/tile.js';
import { enabled as kidsOn } from '../util/kids.js';
import { useAmbience } from '../ui/backdrop.js';
import { error } from '../util/log.js';

export function BrowseScreen({ title, load, empty, onSelect }) {
  const el = h('div', 'screen library browse');
  const stopClock = mountClock(el);
  const crumb = mountCrumb(el);
  const ambience = useAmbience();
  const head = h('header', 'lib-head', el);
  h('h1', 'lib-title', head).textContent = title || '';
  const count = h('div', 'lib-count', head);
  const statusEl = h('div', 'lib-focus', el);
  // With nothing in the grid, OK loads again: this button shows that it will.
  const retryBtn = h('div', 'btn focus grid-retry hidden', el);
  const showRetry = label => { setText(retryBtn, label || ''); toggleClass(retryBtn, 'hidden', !label); };

  let items = [];
  let generation = 0;

  const grid = new Grid({
    ...GRID_LAYOUT,
    getItem: i => items[i],
    onFocus: item => setText(statusEl, focusLine(item, kidsOn())),
    onSelect: item => { if (onSelect) onSelect(item); else openItem(item); },
  });
  el.appendChild(grid.el);

  async function reload() {
    const gen = ++generation;
    setText(statusEl, 'Loading…');
    showRetry('');
    try {
      const list = (await load()) || [];
      if (gen !== generation) return;
      const key = grid.current() && grid.current().ratingKey;
      items = list;
      const kept = key ? items.findIndex(it => it.ratingKey === key) : -1;
      if (kept >= 0) grid.index = kept;
      grid.setTotal(items.length);
      grid.setActive(items.length > 0);
      setText(count, items.length ? String(items.length) : '');
      setText(statusEl, items.length ? focusLine(grid.current(), kidsOn()) : (empty || 'Nothing here'));
      showRetry(items.length ? '' : 'Refresh');
    } catch (e) {
      if (gen !== generation) return;
      error('browse failed', title, e);
      items = [];
      grid.setTotal(0);
      setText(count, '');
      setText(statusEl, 'Couldn\'t load this (' + (e.message || e) + ').');
      showRetry('Try again');
    }
  }

  reload();

  return {
    el,
    name: 'browse',
    crumb: title,
    onShow(screen) { ambience.restore(); crumb.set(screen.from); dress(el); },
    destroy() { generation++; stopClock(); },
    onKey(action) {
      switch (action) {
        case 'left': grid.move(-1, 0); return true;
        case 'right': grid.move(1, 0); return true;
        case 'up': if (grid.index >= grid.cols) grid.move(0, -1); return true;
        case 'down': grid.move(0, 1); return true;
        case 'enter':
          if (!items.length) { reload(); return true; }
          grid.select();
          return true;
        case 'play': case 'playpause': {
          const it = grid.current();
          if (it && it.type !== 'collection' && it.type !== 'playlist') playItem(it);
          return true;
        }
        case 'back': return false;
      }
      return false;
    },
  };
}
