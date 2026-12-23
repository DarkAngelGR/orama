// A whole library as a virtualized poster grid, loaded page by page.
// Up from the top row reaches Sort, Show and Filter (Left / Right pick one,
// OK changes it; the yellow button changes the sort too, on remotes that have
// one). All three are remembered per library and profile. CH▲/CH▼ jump by letter
// (title sort) or by page. Hold OK opens the title menu.
import { h, setText, setTransform, toggleClass } from '../util/dom.js';
import { Rail } from '../ui/rail.js';
import { dress } from '../ui/season.js';
import * as store from '../util/store.js';
import { Grid, GRID_LAYOUT } from '../ui/grid.js';
import { Picker, LetterPicker } from '../ui/picker.js';
import { libraryItem, openTitleMenu, holdHint } from '../ui/tilemenu.js';
import { useAmbience } from '../ui/backdrop.js';
import { session, isJellyfin } from '../session.js';
import { enabled as kidsOn, filterItems, listingFilter } from '../util/kids.js';
import { activateRail, openItem, playItem } from '../nav.js';
import * as router from '../router.js';
import { pickRandom } from '../util/pick.js';
import { error } from '../util/log.js';
import { lettersIfCurrent } from '../util/shape.js';
import { focusLine } from '../ui/tile.js';
import { notice } from '../ui/notice.js';
import { plexLetterParams, jellyfinListingParams, hasActiveFilters, filterBits } from '../plex/filters.js';

const PAGE = 140;
const SORTS = [
  { id: 'titleSort', label: 'A–Z' },
  { id: 'addedAt:desc', label: 'Recently added' },
  { id: 'originallyAvailableAt:desc', label: 'Release date' },
  { id: 'audienceRating:desc', label: 'Rating' },
];

// Sort and filter per library and profile, newest last, capped.
const MAX_VIEWS = 100;

function viewKey(section) {
  return ((session.user && session.user.uuid) || '') + ':' + (session.server ? session.server.name : '') + ':' + section.key;
}

function savedView(section) {
  return (store.get('libView', {}) || {})[viewKey(section)] || {};
}

const FILTER_KEYS = ['genre', 'genreTitle', 'year', 'yearTitle', 'decade', 'decadeTitle', 'resolution', 'resolutionTitle', 'contentRating', 'contentRatingTitle'];

function saveView(section, view) {
  const all = store.get('libView', {}) || {};
  const key = viewKey(section);
  delete all[key];
  if (view.sort !== SORTS[0].id || view.unwatched || view.layout === 'landscape' || hasActiveFilters(view)) {
    const stored = { sort: view.sort, unwatched: !!view.unwatched };
    if (view.layout === 'landscape') stored.layout = view.layout;
    FILTER_KEYS.forEach(k => { if (view[k]) stored[k] = view[k]; });
    all[key] = stored;
  }
  const keys = Object.keys(all);
  keys.slice(0, Math.max(0, keys.length - MAX_VIEWS)).forEach(k => delete all[k]);
  store.set('libView', keys.length ? all : undefined);
}

export function LibraryScreen(section) {
  const el = h('div', 'screen library');
  const rail = Rail(el, { current: String(section.key), onActivate: activateRail });
  const ambience = useAmbience();
  const head = h('header', 'lib-head', el);
  h('h1', 'lib-title', head).textContent = section.title;
  const count = h('div', 'lib-count', head);
  const controls = h('div', 'lib-controls', head);
  const sortEl = h('div', 'btn lib-sort', controls);
  const showEl = h('div', 'btn lib-show', controls);
  const viewEl = h('div', 'btn lib-view', controls);
  const filterEl = h('div', 'btn lib-filter', controls);
  const browseEl = h('div', 'btn lib-browse', controls);
  browseEl.textContent = 'Browse';
  const jumpEl = h('div', 'btn lib-jump hidden', controls);
  jumpEl.textContent = 'Jump';
  const header = [sortEl, showEl, viewEl, filterEl, browseEl, jumpEl];
  const picker = new Picker(el);
  const letterPicker = new LetterPicker(el);
  const focusInfo = h('div', 'lib-focus', el);
  const retryButton = h('div', 'btn grid-retry hidden', el);
  retryButton.textContent = 'Retry';
  const lettersEl = h('div', 'lib-letters', el);
  let letterNodes = [];

  const saved = savedView(section);
  let sortIndex = Math.max(0, SORTS.findIndex(s => s.id === saved.sort));
  let unwatched = !!saved.unwatched;
  let layout = saved.layout === 'landscape' ? 'landscape' : 'poster';
  const filters = {};
  FILTER_KEYS.forEach(k => { if (saved[k]) filters[k] = saved[k]; });
  let onSort = false;        // header controls own focus
  let headIndex = 0;
  let filterLists = null;
  let pages = new Map();     // page -> 'loading' | true
  let items = [];
  let letters = [];          // [{ title: 'A', start: 0 }]
  let generation = 0;
  let indexedTotal = 0;

  const type = section.type === 'show' ? 2 : 1;

  // The Grid calls back while it's being built (before `grid` is assigned);
  // those early calls are skipped, and reload() below loads the first page.
  let grid = null;
  function makeGrid(index = 0) {
    const old = grid;
    let building = true;
    grid = new Grid({
      ...GRID_LAYOUT,
      cols: layout === 'landscape' ? 4 : 7,
      kind: layout === 'landscape' ? 'grid-land' : 'grid',
      gapX: 28,
      getItem: i => items[i],
      onFocus: item => {
        markLetter();
        if (item) {
          ambience.set(item.UltraBlurColors);
          paintItem(item);
        }
      },
      onSelect: item => openItem(item),
      waitForItems: true,
      onNeed: (start, end, explicit) => {
        if (building) return;
        for (let p = Math.floor(start / PAGE); p <= Math.floor(end / PAGE); p++) loadPage(p, explicit);
      },
    });
    if (old) old.el.replaceWith(grid.el);
    else el.appendChild(grid.el);
    grid.index = index;
    grid.setTotal(old ? old.total : 0);
    grid.setActive(!onSort);
    building = false;
  }
  makeGrid();

  function paintItem(item = grid.current()) {
    if (!item) return;
    status(holdHint(item, 'Open') + (focusLine(item, kidsOn()) ? ' · ' + focusLine(item, kidsOn()) : ''));
  }

  // Static poster boxes in the grid's slots until the first page arrives.
  // Painted under the grid so the focus ring still sits on the first cell.
  let placeholders = null;
  function showPlaceholders() {
    grid.loading = true;
    toggleClass(grid.el, 'empty', false);
    if (placeholders) return;
    const { size, stepX, stepY } = grid;
    const rows = Math.ceil((GRID_LAYOUT.height - 10) / stepY);
    const ph = h('div', 'lib-ph');
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < grid.cols; c++) {
        const box = h('div', 'lib-ph-tile', ph);
        box.style.width = size.w + 'px';
        box.style.height = size.h + 'px';
        setTransform(box, 'translate(' + (c * stepX) + 'px,' + (r * stepY) + 'px)');
      }
    }
    el.insertBefore(ph, grid.el);
    placeholders = ph;
  }
  function hidePlaceholders() {
    grid.loading = false;
    toggleClass(grid.el, 'empty', grid.total === 0);
    if (!placeholders) return;
    placeholders.remove();
    placeholders = null;
  }

  // What's going on while the first page isn't there yet.
  let failures = 0;
  let retryTimer = 0;
  // Server pages retry on their own schedule, so a failing prefetch never
  // cancels the retry of the page focus is waiting for.
  const pageFails = new Map();    // page → failures in a row
  const pageTimers = new Map();   // page → retry timer
  function clearPageRetries() {
    pageTimers.forEach(t => clearTimeout(t));
    pageTimers.clear();
    pageFails.clear();
  }
  function status(text) {
    setText(focusInfo, text);
  }

  // A failed load is retried with OK from the grid, so the hint says how from the header.
  let retryMsg = '';
  function paintRetry() {
    toggleClass(retryButton, 'hidden', !retryMsg);
    toggleClass(retryButton, 'focus', !!retryMsg && !onSort);
    grid.setActive(!onSort && !retryMsg);
    if (retryMsg) status(retryMsg);
  }

  // explicit: a key press asked for this page (focus is waiting on it), so it
  // may cut a retry delay short. Prefetches wait for the retry timer.
  async function loadPage(p, explicit) {
    if (kidsOn()) { loadKids((p + 1) * PAGE, explicit); return; }
    if (pages.has(p)) return;
    if (explicit) {
      clearTimeout(pageTimers.get(p));
      pageTimers.delete(p);
      if ((pageFails.get(p) || 0) > 3) pageFails.delete(p);   // a fresh round of tries
    } else if (pageTimers.has(p) || (pageFails.get(p) || 0) > 3) {
      return;
    }
    if (grid.total && p * PAGE >= grid.total) return;
    pages.set(p, 'loading');
    const gen = generation;
    if (p === 0 && !items.length) showPlaceholders();
    try {
      const res = await session.server.items(section.key, p * PAGE, PAGE, { sort: SORTS[sortIndex].id, type, unwatched, filters });
      if (gen !== generation) return;
      const page = res.items;
      const total = res.total;
      page.forEach((it, i) => { items[p * PAGE + i] = it; });
      pages.set(p, true);
      failures = 0;
      pageFails.delete(p);
      if (p === 0) {
        hidePlaceholders();
        retryMsg = '';   // recovered: no retry hint
        paintRetry();
        if (page.length) status('');
      }
      if (p === 0 && !page.length) {
        if (!onSort) setSortFocus(true);   // an empty grid shows no focus: the header takes it
        status(hasActiveFilters(filters) ? 'Nothing matches these filters'
          : unwatched ? 'Nothing unwatched in ' + section.title : section.title + ' is empty');
      }
      if (grid.total !== total) {
        grid.setTotal(total);
        setText(count, String(total));
      } else {
        grid.refresh();
      }
      if (p === 0) {
        paintLetters();
        if (page[0]) grid.onFocus(grid.current());
      }
    } catch (e) {
      error('library page failed', section.title, p, e);
      if (gen !== generation) return;   // the new view's pages are not this request's
      pages.delete(p);
      // Try again by itself a few times (the server may be busy scanning).
      const n = (pageFails.get(p) || 0) + 1;
      pageFails.set(p, n);
      const why = /abort/i.test(e.name + e.message) ? 'the server took too long' : e.message;
      clearTimeout(pageTimers.get(p));
      pageTimers.delete(p);
      if (n <= 3) {
        if (p === 0 && !items.length) {
          hidePlaceholders();
          toggleClass(grid.el, 'empty', false);   // the ring stays where OK will retry
          status('Couldn\'t load ' + section.title + ' (' + why + '). Trying again…');
        }
        pageTimers.set(p, setTimeout(() => { pageTimers.delete(p); if (gen === generation) loadPage(p); }, 2000 * n));
      } else if (p === 0 && !items.length) {
        hidePlaceholders();
        toggleClass(grid.el, 'empty', false);   // the ring stays where OK will retry
        retryMsg = 'Couldn\'t load ' + section.title + ' (' + why + ').';
        paintRetry();
      } else if (grid.pending != null && Math.floor(grid.pending / PAGE) === p) {
        // Focus waits on a title of this page: say why it isn't moving.
        status('Couldn\'t load more titles (' + why + '). Press again to try again.');
      }
    }
  }

  function emptyStatus() {
    return hasActiveFilters(filters) ? 'Nothing matches these filters'
      : unwatched ? 'Nothing unwatched in ' + section.title : section.title + ' is empty';
  }

  // Kids Mode filters titles on the TV, so a server page can lose any number of
  // them (all, even). Kept titles are packed densely instead of by server page:
  // fetch pages in order until enough are kept, so there are no gaps and a
  // library is only called empty once every page was checked.
  let kidsOffset = 0;
  let kidsDone = false;
  let kidsBusy = false;
  let kidsWant = 0;
  function publishKids() {
    if (!items.length || grid.total === items.length) return;
    const first = !grid.total;
    hidePlaceholders();
    retryMsg = '';
    status('');
    paintRetry();
    grid.setTotal(items.length);
    setText(count, String(items.length) + (kidsDone ? '' : '+'));
    if (first) grid.onFocus(grid.current());
  }

  let kidsRetrying = false;   // a retry timer is set: scrolling waits for it
  async function loadKids(want, explicit) {
    kidsWant = Math.max(kidsWant, want);
    if (kidsBusy || kidsDone) return;
    if (!explicit && (kidsRetrying || failures > 3)) return;
    if (explicit) { clearTimeout(retryTimer); kidsRetrying = false; if (failures > 3) failures = 0; }
    kidsBusy = true;
    const gen = generation;
    if (!items.length) showPlaceholders();
    try {
      while (!kidsDone && items.length < kidsWant) {
        const res = await session.server.items(section.key, kidsOffset, PAGE, { sort: SORTS[sortIndex].id, type, unwatched, filters });
        if (gen !== generation) return;
        const got = res.items || [];
        kidsOffset += PAGE;
        got.forEach(it => { if (!it.librarySectionID) it.librarySectionID = section.key; });
        filterItems(got, section.key).forEach(it => items.push(it));
        if (!got.length || kidsOffset >= res.total) kidsDone = true;
        publishKids();   // show what is kept so far, page by page
      }
      failures = 0;
      const first = !grid.total;
      hidePlaceholders();
      retryMsg = '';
      if (items.length) paintItem();
      if (kidsDone && !items.length) {
        if (!onSort) setSortFocus(true);   // an empty grid shows no focus: the header takes it
        status(emptyStatus());
      }
      if (grid.total !== items.length) grid.setTotal(items.length);
      else grid.refresh();
      setText(count, items.length ? String(items.length) + (kidsDone ? '' : '+') : '');
      if (first && items[0]) grid.onFocus(grid.current());
    } catch (e) {
      if (gen !== generation) return;
      error('kids library page failed', section.title, kidsOffset, e);
      // Titles kept before the failure are shown, so OK never opens a hidden one.
      if (items.length && grid.total !== items.length) {
        hidePlaceholders();
        grid.setTotal(items.length);
        setText(count, items.length + '+');
        status('');
      }
      failures++;
      const why = /abort/i.test(e.name + e.message) ? 'the server took too long' : e.message;
      clearTimeout(retryTimer);
      if (failures <= 3) {
        if (!items.length) {
          hidePlaceholders();
          toggleClass(grid.el, 'empty', false);   // the ring stays where OK will retry
          status('Couldn\'t load ' + section.title + ' (' + why + '). Trying again…');
        }
        kidsRetrying = true;
        retryTimer = setTimeout(() => { kidsRetrying = false; if (gen === generation) loadKids(kidsWant, true); }, 2000 * failures);
      } else if (!items.length) {
        hidePlaceholders();
        toggleClass(grid.el, 'empty', false);
        retryMsg = 'Couldn\'t load ' + section.title + ' (' + why + ').';
        paintRetry();
      } else {
        // The kept titles stay; Down at the end of them tries again.
        status('Couldn\'t load more titles (' + why + '). Press Down at the end to try again.');
      }
    } finally {
      if (gen === generation) kidsBusy = false;
    }
    // More was asked for while this ran (scrolling).
    if (gen === generation && !kidsDone && !failures && items.length < kidsWant) loadKids(kidsWant);
  }

  async function loadLetters() {
    const gen = generation;
    // Drop the previous index immediately. A reply for the old sort can still
    // be in flight, and applying it would jump by the wrong titles.
    letters = [];
    indexedTotal = 0;
    paintLetters();
    if (SORTS[sortIndex].id !== 'titleSort') return;
    // Kids Mode packs only the allowed titles, so server letter offsets would land wrong.
    if (kidsOn()) return;
    try {
      const kind = isJellyfin() ? 'jellyfin' : 'plex';
      const kids = listingFilter(kind, section.key);
      const params = kind === 'jellyfin'
        ? Object.assign({ type }, jellyfinListingParams({ filters, unwatched, kids }))
        : plexLetterParams({ type, unwatched, filters, kids });
      const mc = await session.server.get('/library/sections/' + section.key + '/firstCharacter', params);
      const next = lettersIfCurrent(gen, generation, mc && mc.Directory);
      if (next && next.length) {
        const buckets = mc.Directory;
        if (buckets.some(bucket => !bucket || !Number.isSafeInteger(Number(bucket.size)) || Number(bucket.size) < 0)) return;
        indexedTotal = buckets.reduce((total, bucket) => total + (Number(bucket.size) || 0), 0);
        letters = next.filter((l, i) => Number(buckets[i].size) > 0)
          .map(l => ({ title: /^[a-z]$/i.test(l.title) ? l.title.toUpperCase() : '#', start: l.start }));
      }
      if (gen === generation) paintLetters();
    } catch (e) { /* letter jump just won't work */ }
  }

  function hasLetterIndex() {
    return letters.length > 0 && grid.total > 0 && indexedTotal === grid.total;
  }

  // The grid keeps every contiguous run in server order. The picker offers
  // each label once, targeting its first run without shifting any offsets.
  function jumpLetters() {
    const seen = new Set();
    return letters.filter(letter => {
      if (seen.has(letter.title)) return false;
      seen.add(letter.title);
      return true;
    });
  }

  function letterIndex() {
    return letters.findIndex((l, i) => grid.index >= l.start && (!letters[i + 1] || grid.index < letters[i + 1].start));
  }

  function paintLetters() {
    lettersEl.textContent = '';
    const valid = hasLetterIndex();
    letterNodes = (valid ? jumpLetters() : []).map(l => {
      const s = h('span', '', lettersEl);
      s.textContent = l.title;
      return s;
    });
    toggleClass(jumpEl, 'hidden', !valid);
    if (!valid && letterPicker.isOpen) letterPicker.close();
    if (!valid && headIndex === 5) { headIndex = 4; setSortFocus(onSort); }
    markLetter();
  }

  function markLetter() {
    if (!letterNodes.length || !grid) return;
    const current = letters[letterIndex()];
    letterNodes.forEach(node => toggleClass(node, 'on', !!current && node.textContent === current.title));
  }

  function paintControls() {
    setText(sortEl, 'Sort: ' + SORTS[sortIndex].label);
    setText(showEl, 'Show: ' + (unwatched ? 'Unwatched' : 'All'));
    setText(viewEl, 'View: ' + (layout === 'landscape' ? 'Landscape' : 'Poster'));
    const bits = filterBits(filters);
    setText(filterEl, bits.length ? 'Filter: ' + bits.join(' · ') : 'Filter');
  }

  function reload() {
    generation++;
    retryMsg = '';
    paintRetry();
    failures = 0;
    clearTimeout(retryTimer);
    clearPageRetries();
    pages = new Map();
    items = [];
    status('');   // empty / retry messages only stay while true
    kidsOffset = 0;
    kidsDone = false;
    kidsBusy = false;
    kidsWant = 0;
    kidsRetrying = false;
    paintControls();
    setText(count, '');
    grid.total = 0;
    grid.index = 0;
    grid.pending = null;
    grid.refresh();
    loadPage(0);
    loadLetters();
  }
  reload();
  if (session.server && session.server.sections) {
    session.server.sections().then(list => rail.setSections(list || []), () => {});
  }

  function currentView() {
    return Object.assign({ sort: SORTS[sortIndex].id, unwatched, layout }, filters);
  }

  function setSortFocus(on) {
    onSort = on;
    if (on) grid.pending = null;
    header.forEach((button, i) => toggleClass(button, 'focus', on && i === headIndex));
    paintRetry();
  }

  function openRail() {
    rail.openRail();
    toggleClass(el, 'rail-open', true);
  }

  function cycleSort(dir) {
    sortIndex = (sortIndex + dir + SORTS.length) % SORTS.length;
    saveView(section, currentView());
    reload();
  }

  function openSort() {
    picker.open('Sort', SORTS.map((sort, i) => ({ label: sort.label, value: i, on: i === sortIndex })), value => {
      if (value !== sortIndex) cycleSort(value - sortIndex);
    });
  }

  function openShow() {
    picker.open('Show', [
      { label: 'All', value: false, on: !unwatched },
      { label: 'Unwatched', value: true, on: unwatched },
    ], value => {
      if (value === unwatched) return;
      unwatched = value;
      saveView(section, currentView());
      reload();
    });
  }

  function openView() {
    picker.open('View', ['poster', 'landscape'].map(value => ({
      label: value === 'poster' ? 'Poster' : 'Landscape', value, on: layout === value,
    })), value => {
      if (value === layout) return;
      const index = grid.index;
      const pending = grid.pending;
      const loading = grid.loading;
      layout = value;
      saveView(section, currentView());
      hidePlaceholders();
      makeGrid(index);
      if (loading) showPlaceholders();
      if (pending != null) grid.focusIndex(pending);
      paintRetry();
      paintControls();
    });
  }

  function openJump() {
    if (!hasLetterIndex()) return;
    const current = letters[letterIndex()];
    letterPicker.open(jumpLetters(), current && current.title, choice => {
      setSortFocus(false);
      grid.focusIndex(choice.start);
    });
  }

  function rememberFilters() {
    saveView(section, currentView());
    reload();
  }

  function clearOne(field) {
    filters[field] = undefined;
    filters[field + 'Title'] = undefined;
    if (field === 'year' || field === 'decade') {
      filters.year = undefined; filters.yearTitle = undefined;
      filters.decade = undefined; filters.decadeTitle = undefined;
    }
  }

  function chooseFilterValue(field, opt) {
    clearOne(field);
    if (opt && opt.key) {
      const slot = opt.field || field;
      filters[slot] = opt.key;
      filters[slot + 'Title'] = opt.title || opt.key;
    }
    rememberFilters();
  }

  function openValuePicker(field, title, values) {
    const any = field === 'year' ? !filters.year && !filters.decade : !filters[field];
    const opts = [{ label: 'Any', value: null, on: any }].concat(values.map(v => ({
      label: v.title, value: v, on: filters[v.field || field] === v.key,
    })));
    picker.open(title, opts, opt => chooseFilterValue(field, opt));
  }

  function yearValues(lists) {
    const decades = (lists.decade || []).map(d => Object.assign({ field: 'decade' }, d));
    const years = (lists.year || []).map(d => Object.assign({ field: 'year' }, d));
    return decades.concat(years);
  }

  function openBrowseMenu() {
    const opts = [
      { label: 'Collections', value: 'collections' },
      { label: 'Playlists', value: 'playlists' },
    ];
    if (section.type !== 'show') opts.push({ label: 'Surprise me', value: 'surprise' });
    picker.open('Browse', opts, value => {
      if (value === 'collections') openCollections();
      else if (value === 'playlists') openPlaylists();
      else if (value === 'surprise') surprise();
    });
  }

  function openBrowse(opts) {
    router.open(() => import('./browse.js').then(m => () => m.BrowseScreen(Object.assign({ section }, opts))));
  }

  function openCollections() {
    openBrowse({
      title: 'Collections',
      load: () => session.server.collections(section.key),
      empty: 'No collections in ' + section.title,
      onSelect: col => openBrowse({
        title: col.title || 'Collection',
        load: async () => {
          const list = await session.server.children(col.ratingKey);
          list.forEach(it => { if (it && !it.librarySectionID) it.librarySectionID = section.key; });
          return filterItems(list, section.key);
        },
        empty: 'This collection is empty',
        onSelect: openItem,
      }),
    });
  }

  function openPlaylists() {
    openBrowse({
      title: 'Playlists',
      load: () => session.server.playlists(),
      empty: 'No video playlists',
      onSelect: pl => openBrowse({
        title: pl.title || 'Playlist',
        load: async () => {
          const list = await session.server.playlistItems(pl.ratingKey);
          list.forEach(it => { if (it && !it.librarySectionID) it.librarySectionID = section.key; });
          return filterItems(list, section.key);
        },
        empty: 'This playlist is empty',
        onSelect: openItem,
      }),
    });
  }

  // A random unwatched movie from the titles this library is already showing.
  // shortcut: the first 200 matches; page further if a library needs a deeper draw.
  async function surprise() {
    const gen = generation;
    setText(focusInfo, 'Picking a movie…');
    try {
      const res = await session.server.items(section.key, 0, 200, {
        sort: SORTS[sortIndex].id, type: 1, unwatched: true, filters,
      });
      if (gen !== generation) return;
      const pool = filterItems(res.items || [], section.key).filter(it => it && !it.viewCount);
      const pick = pickRandom(pool);
      if (!pick) setText(focusInfo, 'No unwatched movies match');
      else { setText(focusInfo, ''); openItem(pick); }
    } catch (e) {
      if (gen === generation) setText(focusInfo, 'Couldn\'t pick a movie (' + (e.message || e) + ')');
    }
  }

  async function openFilters() {
    const gen = generation;
    if (!filterLists) {
      setText(focusInfo, 'Loading filters…');
      try {
        filterLists = await session.server.sectionFilters(section.key);
      } catch (e) {
        error('library filters failed', e);
        filterLists = {};
      }
      if (gen !== generation) return;
      const loadedEmpty = !items.length && (kidsOn() ? kidsDone : pages.get(0) === true);
      if (retryMsg) paintRetry();
      else if (loadedEmpty) status(emptyStatus());   // keep saying why the grid is empty
      else paintItem();
      // Focus moved on while loading: opening now would show two focused things.
      if (!onSort || headIndex !== 3 || rail.isOpen() || picker.isOpen) return;
    }
    const lists = filterLists || {};
    const mark = title => title ? ' · ' + title : '';
    const opts = [];
    if (lists.genre && lists.genre.length) opts.push({ label: 'Genre' + mark(filters.genreTitle), value: 'genre' });
    if ((lists.year && lists.year.length) || (lists.decade && lists.decade.length)) {
      opts.push({ label: 'Year' + mark(filters.yearTitle || filters.decadeTitle), value: 'year' });
    }
    if (lists.resolution && lists.resolution.length) opts.push({ label: 'Resolution' + mark(filters.resolutionTitle), value: 'resolution' });
    if (!isJellyfin() && lists.contentRating && lists.contentRating.length) {
      opts.push({ label: 'Content rating' + mark(filters.contentRatingTitle), value: 'contentRating' });
    }
    if (hasActiveFilters(filters)) opts.push({ label: 'Clear filters', value: 'clear' });
    if (items.length) paintItem();
    if (!opts.length) opts.push({ label: 'No filters for this library', value: 'none' });
    picker.open('Filter', opts, value => {
      if (value === 'none') return;
      if (value === 'clear') {
        FILTER_KEYS.forEach(k => { filters[k] = undefined; });
        rememberFilters();
        return;
      }
      if (value === 'year') openValuePicker('year', 'Year', yearValues(lists));
      else if (value === 'genre') openValuePicker('genre', 'Genre', lists.genre);
      else if (value === 'resolution') openValuePicker('resolution', 'Resolution', lists.resolution);
      else if (value === 'contentRating') openValuePicker('contentRating', 'Content rating', lists.contentRating);
    });
  }

  function openGridMenu() {
    const it = grid.current();
    if (!libraryItem(it)) return;
    openTitleMenu(picker, it, { continueRow: !!it.viewOffset, kids: kidsOn() }, {
      open: openItem,
      play: playItem,
      server: session.server,
      notice,
      refresh: () => grid.refresh(),
      onError: e => error('tile action failed', e),
    });
  }

  function jump(dir) {
    if (hasLetterIndex()) {
      const li = Math.max(0, Math.min(letters.length - 1, letterIndex() + dir));
      grid.focusIndex(letters[li].start);
      markLetter();
    } else {
      grid.focusIndex(grid.index + dir * grid.cols * 3);
    }
  }

  return {
    el,
    name: 'library',
    crumb: section.title,
    onShow() { ambience.restore(); rail.paintWho(); rail.syncServer(); dress(el); },
    destroy() { generation++; clearTimeout(retryTimer); clearPageRetries(); rail.destroy(); },
    wantsHold() {
      return !onSort && !picker.isOpen && !letterPicker.isOpen && !rail.isOpen() && libraryItem(grid.current());
    },
    onKey(action) {
      if (picker.isOpen) return picker.onKey(action);
      if (letterPicker.isOpen) return letterPicker.onKey(action);
      if (rail.isOpen()) {
        const handled = rail.onKey(action);
        toggleClass(el, 'rail-open', rail.isOpen());
        return handled !== false;
      }
      if (action === 'hold') { openGridMenu(); return true; }
      if (onSort) {
        switch (action) {
          case 'enter':
            [openSort, openShow, openView, openFilters, openBrowseMenu, openJump][headIndex]();
            return true;
          case 'left':
            headIndex = Math.max(0, headIndex - 1); setSortFocus(true); return true;
          case 'right':
            headIndex = Math.min(hasLetterIndex() ? 5 : 4, headIndex + 1); setSortFocus(true); return true;
          case 'yellow': cycleSort(1); return true;
          // An empty grid has nothing to focus: stay on the header.
          case 'down': if (items.length || retryMsg) setSortFocus(false); return true;
          case 'up': openRail(); return true;
        }
        return false;
      }
      switch (action) {
        case 'left': grid.move(-1, 0); return true;
        case 'right': grid.move(1, 0); return true;
        case 'up':
          if (grid.index < grid.cols) setSortFocus(true);
          else grid.move(0, -1);
          return true;
        case 'down':
          // Kids Mode packs titles as pages arrive: Down past the last kept one asks
          // for more (and tries again after a failure) while the server has more.
          if (!grid.move(0, 1) && kidsOn() && !kidsDone && items.length) {
            loadKids(items.length + PAGE, true);
          }
          return true;
        case 'pageup': jump(-1); return true;
        case 'pagedown': jump(1); return true;
        case 'enter':
          if (!items.length) { reload(); return true; } // nothing loaded: try again
          grid.select(); return true;
        case 'play': case 'playpause': if (grid.current()) playItem(grid.current()); return true;
        case 'yellow': cycleSort(1); return true;
      }
      return false;
    },
  };
}
