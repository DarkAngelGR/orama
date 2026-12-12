// A poster grid for one list: a library's collections, one collection, or a
// playlist. Selecting a title opens its detail page.
import { h, setText, toggleClass } from '../util/dom.js';
import { Rail, mountClock } from '../ui/rail.js';
import { dress } from '../ui/season.js';
import { activateRail, openItem, playItem } from '../nav.js';
import { Grid } from '../ui/grid.js';
import { useAmbience } from '../ui/backdrop.js';
import { session } from '../session.js';
import { error } from '../util/log.js';

const GRID_TOP = 168;
const GRID_H = 880;
const GRID_COLS = 7;
const GRID_GAP_X = 28;
const GRID_GAP_Y = 18;
const GRID_CAP = 58;

export function BrowseScreen({ title, section, load, empty, onSelect }) {
  const el = h('div', 'screen library');
  const stopClock = mountClock(el);
  const current = section ? String(section.key) : 'home';
  const rail = Rail(el, { current, onActivate: activateRail });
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
    cols: GRID_COLS, gapX: GRID_GAP_X, gapY: GRID_GAP_Y, captionH: GRID_CAP,
    top: GRID_TOP, height: GRID_H, total: 0,
    getItem: i => items[i],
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
      items = list;
      grid.index = 0;
      grid.setTotal(items.length);
      grid.setActive(items.length > 0);
      toggleClass(grid.ring, 'on', items.length > 0);
      setText(count, items.length ? String(items.length) : '');
      setText(statusEl, items.length ? '' : (empty || 'Nothing here'));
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

  function openRail() {
    rail.openRail();
    toggleClass(el, 'rail-open', true);
  }

  if (session.server && session.server.sections) {
    session.server.sections().then(list => rail.setSections(list || []), () => {});
  }
  reload();

  return {
    el,
    name: 'browse',
    onShow() { ambience.restore(); rail.paintWho(); rail.syncServer(); dress(el); },
    destroy() { generation++; stopClock(); rail.destroy(); },
    onKey(action) {
      if (rail.isOpen()) {
        const handled = rail.onKey(action);
        toggleClass(el, 'rail-open', rail.isOpen());
        return handled !== false;
      }
      switch (action) {
        case 'left': if (!grid.move(-1, 0)) openRail(); return true;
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
