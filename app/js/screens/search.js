// Search across the server. Focusing the input brings up the TV keyboard
// (Samsung IME or the webOS virtual keyboard); results update as you type.
import { h, setText, setTransform, toggleClass } from '../util/dom.js';
import { Rail } from '../ui/rail.js';
import { dress } from '../ui/season.js';
import { activateRail } from '../nav.js';
import { Row } from '../ui/row.js';
import { session, isJellyfin } from '../session.js';
import { openItem, playItem, openCatalog, openPerson } from '../nav.js';
import * as discover from '../plex/discover.js';
import * as watchlist from '../plex/watchlist.js';
import { parse as parseSmart, label as smartLabel, matches as smartMatches } from '../util/smart.js';
import { error, warn } from '../util/log.js';
import * as icons from '../ui/icons.js';
import { useAmbience } from '../ui/backdrop.js';
import { enabled as kidsOn, filterHubs, filterItems } from '../util/kids.js';
import { Picker } from '../ui/picker.js';
import { libraryItem, openTitleMenu, holdHint } from '../ui/tilemenu.js';
import { notice } from '../ui/notice.js';
import * as store from '../util/store.js';
import { toPlex } from '../plex/jellyfin.js';

const CATALOG_MAX = 20;
const IME_DONE = 65376;
const IME_CANCEL = 65385;

const EXAMPLES = ['Unwatched movies', '80s horror', 'Best sci-fi shows'];
const EMPTY_KEY = 'searchHistory';

export function SearchScreen() {
  const el = h('div', 'screen search');
  const rail = Rail(el, { current: 'search', onActivate: activateRail });
  const ambience = useAmbience();
  const bar = h('div', 'search-bar', el);
  const icon = h('div', 'search-icon', bar);
  icon.innerHTML = icons.search;
  const input = h('input', 'search-input', bar);
  input.type = 'text';
  input.placeholder = 'Search titles or describe what you want to watch';
  input.setAttribute('autocomplete', 'off');
  const ring = h('div', 'ring', bar);
  const chips = h('div', 'search-chips', el);
  const status = h('div', 'search-status', el);
  const choices = h('div', 'search-choices', el);
  const clip = h('div', 'search-rows', el);
  const retryBtn = h('div', 'btn search-retry-btn hidden', el);
  retryBtn.textContent = 'Retry';
  const picker = new Picker(el);
  const track = h('div', 'rows-track', clip);

  let rows = [];
  let rowIndex = -1; // -1 = input
  let timer = 0;
  let suggestions = [];
  let choiceRow = -1;
  let choiceCol = 0;
  let retry = false;
  let query = '';
  let generation = 0;

  function paintChoices() {
    choices.textContent = '';
    suggestions = [];
    choiceRow = -1;
    choiceCol = 0;
    const add = (title, items) => {
      const row = h('div', 'search-choice-row', choices);
      if (title) h('h2', '', row).textContent = title;
      items.forEach(item => {
        item.el = h('div', 'btn search-choice', row);
        item.el.textContent = item.label;
      });
      suggestions.push(items);
    };
    if (retry && !rows.length) {
      add('', [{ label: 'Retry', run: () => run(query) }]);
    } else if (!query) {
      const entry = label => ({ label, run: () => { input.value = label; run(label, true); } });
      add('Try', EXAMPLES.map(entry));
      const recent = store.get(EMPTY_KEY, {})[profile()] || [];
      if (recent.length) add('Recent searches', recent.map(entry));
    }
  }

  function profile() {
    return (session.server && session.server.id || '') + ':' + (session.user && session.user.uuid || '') + ':' + (kidsOn() ? 'kids' : 'adult');
  }

  function remember(q) {
    const history = store.get(EMPTY_KEY, {});
    const key = profile();
    history[key] = [q].concat((history[key] || []).filter(it => it !== q)).slice(0, 4);
    store.set(EMPTY_KEY, history);
  }

  async function run(q, save) {
    clearTimeout(timer);
    const changed = query !== q;
    query = q;
    const gen = ++generation;
    if (q.length >= 2 && save) remember(q);
    retry = false;
    paintChoices();
    chips.textContent = '';
    if (changed || q.length < 2) {
      pinnedFocus = null;
      setRows([]);
    } else render();
    if (q.length < 2) { setText(status, ''); return; }
    setText(status, 'Searching…');

    const kids = kidsOn();
    let failed = false;
    const groupFailed = (label, fallback) => e => {
      warn(label, e.message);
      failed = true;
      return fallback;
    };
    const filterOnly = genreList && (p => p && !p.personGuess)(parseSmart(q, genreList));
    const catalog = kids || filterOnly ? Promise.resolve([])
      : (isJellyfin() ? arrSearch(q, groupFailed) : discover.search(q)).catch(groupFailed('catalog search failed', []));
    const smart = smartRow(q).catch(groupFailed('smart search failed', null));
    const people = peopleRow(q).catch(groupFailed('people search failed', null));
    // Search natural-language descriptions only, not every title keystroke.
    // The AI ranks metadata asynchronously and never blocks local library search.
    const descriptive = !kids && q.length >= 12 && q.trim().split(/\s+/).length >= 3;
    const ai = descriptive
      ? watchlist.aiSearch(q).catch(e => { warn('AI discovery unavailable', e.message); return []; })
      : Promise.resolve([]);
    let groups = [];
    let sm = null;
    let person = null;
    let elsewhere = null;
    let aiHub = null;
    const publish = () => {
      if (gen !== generation || kids !== kidsOn()) return;
      const hubs = [sm].concat(groups, [person, elsewhere, aiHub]).filter(Boolean);
      setRows(hubs);
      if (sm && !chips.children.length) {
        sm.chips.forEach(label => h('span', 'search-chip', chips).textContent = label);
      }
      if (hubs.length && !retry) setText(status, '');
    };
    const smartDone = smart.then(result => { sm = result; publish(); });
    const peopleDone = people.then(result => { person = result; publish(); });
    try {
      const hubs = await session.server.search(q);
      if (gen !== generation) return;
      groups = titleRows(kidsOn() ? filterHubs(hubs) : hubs);
      publish();
    } catch (e) {
      error('search failed', e);
      failed = true;
    }
    await smartDone;
    if (gen !== generation) return;
    const candidates = await notOwned(await catalog, sm ? [sm].concat(groups) : groups);
    if (gen !== generation) return;
    if (candidates.length && !kidsOn()) {
      elsewhere = {
        hubIdentifier: 'catalog', title: 'Not on your server',
        Metadata: candidates.slice(0, CATALOG_MAX).map(item => Object.assign({}, item, {
          tileBadge: item.UserState && item.UserState.watchlistedAt ? 'On Watchlist'
            : item.arrStatus === 'requested' ? 'Requested'
            : item.arr || watchlist.baseUrl() ? 'Request' : '',
        })),
        onSelect: openCatalog,
      };
      publish();
      if (!isJellyfin()) {
        discover.listWatchlist().then(list => {
          if (gen !== generation) return;
          const listed = new Set(list.map(item => item.ratingKey));
          elsewhere.Metadata = elsewhere.Metadata.map(item => listed.has(item.ratingKey)
            ? { ...item, tileBadge: 'On Watchlist' } : item);
          publish();
        }, () => {});
      }
    }
    await peopleDone;
    if (gen !== generation) return;
    const aiItems = await ai;
    if (gen !== generation || kids !== kidsOn()) return;
    if (aiItems.length && !kidsOn()) {
      aiHub = {
        hubIdentifier: 'ai-search', title: 'AI picks for your description',
        Metadata: aiItems.slice(0, 20), onSelect: openCatalog,
      };
      publish();
      watchlist.aiEvent('served', 'ai-search', Math.min(120, aiItems.length)).catch(() => {});
    }
    if (failed) {
      retry = true;
      paintChoices();
      setText(status, rows.length ? 'Some results couldn’t load' : 'Search failed');
      render();
    } else if (!rows.length) setText(status, 'Nothing found for “' + q + '”');
  }

  function titleRows(hubs) {
    const rank = { movie: 1, show: 2, episode: 3 };
    const list = hubs.filter(hub => hub.Metadata && hub.Metadata.length).slice()
      .sort((a, b) => (rank[a.type] || 0) - (rank[b.type] || 0));
    if (isJellyfin() && list.length) {
      const top = list.slice(0, 3).map(hub => hub.Metadata[0]);
      list.unshift({ hubIdentifier: 'top', title: 'Top hits', Metadata: top });
    }
    return list;
  }

  async function peopleRow(q) {
    if (kidsOn()) return null;
    const server = session.server;
    let people;
    if (isJellyfin()) {
      const result = await server.req('/Persons', { params: { searchTerm: q, limit: 20, userId: server.userId } });
      people = (result.Items || []).map(raw => {
        const item = toPlex(raw);
        return item && { ...item, filter: 'person=' + encodeURIComponent(item.ratingKey) };
      }).filter(Boolean);
    } else {
      const result = await server.get('/hubs/search', { query: q, limit: 20 });
      const seen = new Set();
      people = [];
      (result.Hub || []).forEach(hub => {
        if (!['actor', 'director', 'person'].includes(hub.type)) return;
        (hub.Directory || hub.Metadata || []).forEach(entry => {
          const id = entry.id || entry.ratingKey;
          const title = entry.tag || entry.title;
          if (!id || !title || seen.has(id)) return;
          seen.add(id);
          people.push({
            ratingKey: id, type: 'person', title, thumb: entry.thumb, tagKey: entry.tagKey || '',
            filter: entry.filter || (hub.type === 'director' ? 'director=' : 'actor=') + encodeURIComponent(id),
          });
        });
      });
    }
    return people.length ? { hubIdentifier: 'people', title: 'People', type: 'person', Metadata: people, onSelect: openPerson } : null;
  }

  let genreList = null;
  async function smartRow(q) {
    const server = session.server;
    if (!server.smartSearch) return null;
    if (!genreList) genreList = await server.genreNames().catch(() => []);
    const f = parseSmart(q, genreList);
    if (!f) return null;
    let person = null;
    if (f.person) {
      person = await server.findPerson(f.person, f.personRole === 'director' ? 'director' : 'actor').catch(() => null);
      if (!person) return null;      // not a name after all: just a title search
      if (f.personRole === undefined && person.role) f.personRole = person.role;
    }
    const seen = new Set();
    let items = filterItems(await server.smartSearch(f, person)).filter(it => {
      if (seen.has(it.ratingKey) || !smartMatches(f, it)) return false;
      seen.add(it.ratingKey);
      return true;
    });
    const rating = it => it.audienceRating || it.rating || 0;
    if (f.sort === 'newest') items.sort((a, b) => (b.year || 0) - (a.year || 0));
    else if (f.sort === 'oldest') items.sort((a, b) => (a.year || 9999) - (b.year || 9999));
    else items.sort((a, b) => rating(b) - rating(a));
    items = items.slice(0, 60);
    if (!items.length) return null;
    const label = smartLabel(f, person && person.name);
    const split = label.indexOf(': ');
    const applied = split === -1 ? [label] : [label.slice(0, split)].concat(label.slice(split + 2).split(' · '));
    return { title: label, chips: applied, type: 'mixed', hubIdentifier: 'smart', Metadata: items };
  }

  // Movies and shows from Radarr/Sonarr, alternating, minus what's downloaded.
  async function arrSearch(q, groupFailed) {
    if (!watchlist.baseUrl()) return [];
    const [movies, shows] = await Promise.all([
      watchlist.lookup('movie', { q }).catch(groupFailed('radarr lookup failed', [])),
      watchlist.lookup('show', { q }).catch(groupFailed('sonarr lookup failed', [])),
    ]);
    const a = (movies || []).filter(m => m.arrStatus !== 'have');
    const b = (shows || []).filter(m => m.arrStatus !== 'have');
    const out = [];
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      if (a[i]) out.push(a[i]);
      if (b[i]) out.push(b[i]);
    }
    return out;
  }

  // Catalog results minus what this server already has (matched by plex://
  // guid: first against the results above, then asking the server).
  async function notOwned(items, hubs) {
    if (!items.length) return [];
    const local = new Set();
    hubs.forEach(hub => hub.Metadata.forEach(m => {
      if (m.guid) local.add(m.guid);
      (m.Guid || []).forEach(g => g.id && local.add(m.type + ':' + g.id));
    }));
    let rest = items.filter(m => !(m.guid && local.has(m.guid)) &&
      !(m.arr && (m.Guid || []).some(g => local.has(m.type + ':' + g.id))));
    try {
      for (const [type, kind] of [[1, 'movie'], [2, 'show']]) {
        const guids = rest.filter(m => m.type === kind && m.guid).map(m => m.guid);
        if (!guids.length) continue;
        const owned = await session.server.ownedGuids(guids, type);
        rest = rest.filter(m => !owned.has(m.guid));
      }
    } catch (e) {
      warn('owned check failed', e.message);
    }
    return rest;
  }

  let pinnedFocus = null;
  function pinFocus() {
    const row = rows[rowIndex];
    const item = row && row.current();
    pinnedFocus = item ? { hubId: row.hubId, ratingKey: item.ratingKey } : pinnedFocus;
  }
  function restorePinnedFocus() {
    if (!pinnedFocus) return false;
    for (let i = 0; i < rows.length; i++) {
      const at = rows[i].items.findIndex(it => it.ratingKey === pinnedFocus.ratingKey);
      if (at < 0) continue;
      rowIndex = i;
      rows[i].focusIndex(at);
      return true;
    }
    return false;
  }

  function setRows(hubs) {
    if (rowIndex >= 0) pinFocus();
    const keepKey = pinnedFocus && pinnedFocus.ratingKey;
    const previous = new Map(rows.map(row => [row.hubId, row]));
    let y = 0;
    rows = hubs.map(hub => {
      const id = hub.hubIdentifier || hub.title;
      let row = previous.get(id);
      previous.delete(id);
      if (row) {
        const item = row.current();
        row.setItems(hub.Metadata, (item && item.ratingKey) || keepKey);
      } else {
        const kind = hub.type === 'episode' ? 'episode' : hub.type === 'person' ? 'person' : 'poster';
        row = new Row({
          title: hub.title, kind, search: true, caption: true, items: hub.Metadata,
          onSelect: hub.onSelect || openItem,
        });
        row.hubId = id;
        track.appendChild(row.el);
      }
      setTransform(row.el, 'translateY(' + y + 'px)');
      row.y = y;
      y += row.height;
      return row;
    });
    previous.forEach(row => row.el.remove());
    if (!restorePinnedFocus()) {
      if (!rows.length) rowIndex = -1;
      else if (rowIndex >= 0) rowIndex = Math.min(rowIndex, rows.length - 1);
    }
    render();
  }

  function render() {
    rows.forEach((r, i) => r.setActive(i === rowIndex));
    const focusedItem = rows[rowIndex] && rows[rowIndex].current();
    if (rowIndex >= 0 && focusedItem && !retry) setText(status, holdHint(focusedItem, 'Open'));
    suggestions.forEach((cells, r) => cells.forEach((choice, c) => {
      toggleClass(choice.el, 'focus', r === choiceRow && c === choiceCol);
    }));
    toggleClass(ring, 'on', rowIndex < 0 && choiceRow < 0);
    const retryBelow = retry && rows.length > 0;
    toggleClass(retryBtn, 'hidden', !retryBelow);
    toggleClass(retryBtn, 'focus', retryBelow && choiceRow === 0 && rowIndex < 0);
    toggleClass(choices, 'search-retry', retry && !rows.length);
    toggleClass(clip, 'search-with-retry', false);
    const y = rowIndex > 0 ? rows[rowIndex].y : 0;
    setTransform(track, 'translateY(' + (-y) + 'px)');
  }

  function openResultMenu() {
    const row = rows[rowIndex];
    const it = row && row.current();
    if (!libraryItem(it)) return;
    openTitleMenu(picker, it, { continueRow: !!it.viewOffset, kids: kidsOn() }, {
      open: openItem,
      play: playItem,
      server: session.server,
      notice,
      refresh: () => row.setItems(row.items),
      onError: e => error('tile action failed', e),
    });
  }

  function finishEditing() {
    input.blur();
    clearTimeout(timer);
    run(input.value.trim(), true);
  }

  input.addEventListener('input', () => {
    clearTimeout(timer);
    generation++;
    timer = setTimeout(() => run(input.value.trim()), 350);
  });
  input.addEventListener('keydown', e => {
    if (e.keyCode === IME_DONE && !e.defaultPrevented) finishEditing();
    else if (e.keyCode === IME_CANCEL && !e.defaultPrevented) input.blur();
  });

  paintChoices();
  render();

  // The library's genres, for smart search, fetched while you type.
  if (session.server && session.server.genreNames) session.server.genreNames().then(g => { genreList = g; }, () => {});
  if (session.server && session.server.sections) session.server.sections().then(list => rail.setSections(list || []), () => {});

  function openRail() {
    rail.openRail();
    toggleClass(el, 'rail-open', true);
  }

  let shownProfile = profile();
  let shownEpoch = watchlist.recommendationEpoch();
  let visible = false;
  function refreshIfStale() {
    const current = profile();
    const epoch = watchlist.recommendationEpoch();
    if (current !== shownProfile || epoch !== shownEpoch) {
      const profileChanged = current !== shownProfile;
      shownProfile = current;
      shownEpoch = epoch;
      // A Hide (or other taste change) should refresh results in place. Clearing
      // every row would drop focus onto the search field.
      if (profileChanged) {
        pinnedFocus = null;
        setRows([]);
      }
      run(profileChanged ? String(input.value || '').trim() : query);
    }
  }
  const stopEpoch = watchlist.onRecommendationEpoch(() => { if (visible) refreshIfStale(); });
  return {
    el,
    name: 'search',
    crumb: 'Search',
    onShow() {
      visible = true;
      refreshIfStale();
      ambience.restore();
      rail.paintWho();
      rail.syncServer();
      dress(el);
      if (!input.value) input.focus();
    },
    onHide() { visible = false; input.blur(); },
    wantsHold() {
      return rowIndex >= 0 && !picker.isOpen && !rail.isOpen() && libraryItem(rows[rowIndex] && rows[rowIndex].current());
    },
    onKey(action) {
      if (picker.isOpen) return picker.onKey(action);
      if (rail.isOpen()) {
        const handled = rail.onKey(action);
        toggleClass(el, 'rail-open', rail.isOpen());
        return handled !== false;
      }
      if (action === 'hold') { openResultMenu(); return true; }
      if (document.activeElement === input) {
        if (action === 'back') input.blur();
        else if (action === 'enter' || action === 'down') finishEditing();
        return true;
      }
      if (choiceRow >= 0) {
        if (action === 'back') return false;
        if (retry && rows.length) {
          if (action === 'up') { choiceRow = -1; rowIndex = rows.length - 1; }
          else if (action === 'enter') run(query);
          render();
          return true;
        }
        if (action === 'up') choiceRow--;
        else if (action === 'left') choiceCol = Math.max(0, choiceCol - 1);
        else if (action === 'right') choiceCol = Math.min(suggestions[choiceRow].length - 1, choiceCol + 1);
        else if (action === 'down') {
          if (choiceRow < suggestions.length - 1) choiceRow++;
          else if (rows.length) { choiceRow = -1; rowIndex = 0; }
        } else if (action === 'enter') suggestions[choiceRow][choiceCol].run();
        if (choiceRow >= 0) choiceCol = Math.min(choiceCol, suggestions[choiceRow].length - 1);
        render();
        return true;
      }
      if (rowIndex < 0) {
        if (action === 'up') openRail();
        else if (action === 'down' || action === 'right') {
          if (suggestions.length && (action === 'down' || !rows.length)) { choiceRow = 0; choiceCol = 0; }
          else if (rows.length) rowIndex = 0;
          else if (retry) { choiceRow = 0; choiceCol = 0; }
          render();
        } else if (action === 'enter') input.focus();
        else if (action === 'back') return false;
        return true;
      }
      const row = rows[rowIndex];
      switch (action) {
        case 'left': row.move(-1); return true;
        case 'right': row.move(1); return true;
        case 'up':
          rowIndex--;
          if (rowIndex < 0) pinnedFocus = null;
          render();
          return true;
        case 'down':
          if (rowIndex < rows.length - 1) { rowIndex++; render(); }
          else if (retry) { rowIndex = -1; choiceRow = 0; choiceCol = 0; pinnedFocus = null; render(); }
          return true;
        case 'enter': row.select(); return true;
        case 'play': case 'playpause': {
          const it = row.current();
          if (it && (it.catalog || it.arr)) openCatalog(it);
          else if (libraryItem(it)) playItem(it);
          return true;
        }
      }
      return false;
    },
    destroy() { visible = false; stopEpoch(); clearTimeout(timer); generation++; rail.destroy(); },
  };
}
