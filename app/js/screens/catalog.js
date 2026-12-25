// A movie or show that isn't on your server: details and a way to get it.
// From Plex's catalog: "Add to Watchlist" (with watchlist-sync running, the add
// is synced right away so Sonarr/Radarr start on it within seconds). From
// Sonarr/Radarr (Jellyfin, through watchlist-sync): "Request" adds it there.
import { h, setText, toggleClass, setTransform } from '../util/dom.js';
import { TitleArt } from '../ui/title-art.js';
import { session, isJellyfin } from '../session.js';
import { metaLine } from '../util/format.js';
import * as icons from '../ui/icons.js';
import * as discover from '../plex/discover.js';
import * as watchlist from '../plex/watchlist.js';
import * as downloads from '../plex/downloads.js';
import * as requests from '../plex/requests.js';
import { warn, log, error } from '../util/log.js';
import * as router from '../router.js';
import { openItem, playItem } from '../nav.js';
import { enabled as kidsOn } from '../util/kids.js';
import { mountCrumb, mountClock } from '../ui/rail.js';
import { showLogo } from '../ui/logo.js';
import { Picker } from '../ui/picker.js';

export function CatalogScreen(initial) {
  const el = h('div', 'screen detail catalog');
  const art = new TitleArt(el);
  const crumb = mountCrumb(el);
  const stopClock = mountClock(el);
  const body = h('div', 'title-head catalog-head', el);
  const badge = h('div', 'catalog-eyebrow', body);
  badge.textContent = initial.type === 'show' ? 'Series' : 'Film';
  const name = h('div', 'catalog-name', body);
  const logo = h('img', 'catalog-logo', name);
  const title = h('h1', 'catalog-title', name);
  const meta = h('div', 'catalog-meta', body);
  const tags = h('div', 'catalog-tags', body);
  const summary = h('p', 'catalog-summary', body);
  const buttonsEl = h('div', 'catalog-actions', body);
  const note = h('div', 'catalog-feedback', body);
  const tastePicker = new Picker(el);
  const card = h('aside', 'catalog-card', el);
  h('h2', '', card).textContent = 'Availability';
  const availability = h('div', 'catalog-availability', card);
  const dl = h('div', 'catalog-dl', card);
  const dlText = h('div', 'catalog-dl-text', dl);
  const dlBar = h('div', 'bar catalog-dl-bar', dl);
  const dlFill = h('i', '', dlBar);
  let wasDownloading = false;

  let item = initial;
  let listed = null;          // on the Watchlist? null = unknown yet
  let saved = false;          // native Jellyfin saved list
  let busy = false;
  let buttons = [];
  let buttonIndex = 0;
  let alive = true;
  let visible = false;
  let trailer = null;
  let trailerOwner = null;
  let loadGen = 0;
  let checked = null;
  let checking = true;
  let checkFailed = false;
  let canSearch = false;
  let unsubRequests;
  const id = initial.ratingKey; // the 24-hex catalog id (Plex) or 'movie:TMDB' / 'show:TVDB'
  const arr = !!initial.arr;    // from Sonarr/Radarr: requested there directly
  const svc = initial.type === 'show' ? 'Sonarr' : 'Radarr';
  const recommendationSource = initial.recommendationSource;
  if (['recommended', 'hidden-gems', 'trending', 'popular', 'ai-search'].includes(recommendationSource)) {
    watchlist.aiEvent('open', recommendationSource).catch(() => {});
  }

  function renderInfo() {
    setText(title, item.title);
    showLogo(logo, title, item, path => item.Image && session.server ? session.server.image(path, 640, 140, { format: 'png' }) : '');
    setText(meta, metaLine(item));
    const genres = (item.Genre || []).slice(0, 3).map(g => g.tag);
    const people = (item.Director || []).slice(0, 1).map(d => 'Directed by ' + d.tag)
      .concat((item.Role || []).length ? ['Starring ' + item.Role.slice(0, 3).map(r => r.tag).join(', ')] : []);
    setText(tags, genres.concat(people).join('   ·   '));
    setText(summary, item.summary || '');
    if (item.aiReason && (!note.textContent || note.textContent.indexOf('Why recommended:') === 0)) {
      setText(note, 'Why recommended: ' + item.aiReason);
    }
    if (visible) art.set(session.server, item);
  }

  function playableItem(record) {
    if (checked && (!record || checked.at >= (record.checkedAt || 0))) return checked.availability.item;
    return record && record.state && record.state.playable;
  }

  function renderButtons(focusKey) {
    // Buttons can appear late (Trailer, availability): stay on the same button, not index.
    const keep = focusKey || (buttons[buttonIndex] && buttons[buttonIndex].key);
    buttonsEl.innerHTML = '';
    buttons = [];
    const add = (icon, label, run, key = 'acquire') => {
      const b = h('div', 'btn', buttonsEl);
      b.innerHTML = icon;
      h('span', '', b).textContent = label;
      buttons.push({ el: b, run, key });
    };
    const record = arr && requests.tracked(item);
    const playable = playableItem(record);
    const active = downloads.find(item);
    const locked = kidsOn();
    if (busy) add(icons.uncheck, 'One moment…', () => {}, 'busy');
    else if (arr) {
      if (playable) add(icons.play, 'Ready to play', () => openItem(playable));
      if (!locked && checking && !playable) {
        add(icons.uncheck, 'Checking availability…', () => {});
      } else if (!locked && checkFailed) {
        add(icons.uncheck, 'Check again', load, playable ? 'check' : 'acquire');
      } else if (!locked && !checking && checked && checked.source) {
        if (!playable && item.arrStatus === 'none' && (!item.tasteReason || checked.availability.status === 'missing')) {
          add(icons.download, 'Request', () => requestIt(false));
        }
        if (item.missingFiles && canSearch && (!active || active.estimated) && !downloads.unavailable(item.type)) {
          add(icons.download, 'Search again', () => requestIt(true), 'search-again');
        }
        if (!buttons.length) add(icons.check, item.arrStatus === 'have' ? 'Waiting for library'
          : item.arrStatus === 'none' ? 'Check again' : 'Requested', load);
      } else if (!locked && !playable) {
        add(icons.uncheck, 'Check again', load);
      }
      if (!locked && isJellyfin()) {
        add(saved ? icons.check : icons.download, saved ? 'Saved  ·  Remove' : 'Save', saved ? unsaveIt : saveIt, 'save');
      }
    }
    else if (!locked && listed) add(icons.check, 'On your Watchlist  ·  Remove', remove);
    else if (!locked) add(icons.download, 'Add to Watchlist', addIt);
    if (trailer) add(icons.film, 'Trailer', () => playItem(trailer, { offset: 0 }), 'trailer');
    add(icons.info, 'More info', openInfo, 'info');
    if (!locked && arr && watchlist.baseUrl()) add(icons.quality, 'Your taste', openTaste, 'taste');
    const kept = keep ? buttons.findIndex(b => b.key === keep) : -1;
    if (kept >= 0) buttonIndex = kept;
    buttonIndex = Math.min(buttonIndex, buttons.length - 1);
    buttons.forEach((b, i) => toggleClass(b.el, 'focus', i === buttonIndex));
  }

  function openInfo() {
    router.open(() => import('./info.js').then(m => () => m.InfoScreen(item)));
  }

  function openTaste() {
    if (kidsOn()) return;
    watchlist.aiAllowed().then(ok => {
      if (!alive || !ok || kidsOn()) return;
      tastePicker.open('Improve your recommendations', [
        { label: 'More like this', value: 'more' },
        { label: 'Less like this', value: 'less' },
        { label: 'Hide from recommendations', value: 'hide' },
        { label: 'Clear my feedback', value: 'clear' },
      ], sendTaste);
    }, () => {});
  }

  async function sendTaste(action) {
    if (busy || kidsOn()) return;
    const focusKey = 'taste';
    busy = true;
    renderButtons(focusKey);
    try {
      await watchlist.feedback(item, action);
      if (alive) {
        setText(note, action === 'more' ? 'Your AI will recommend more titles like this.' :
          action === 'less' ? 'Your AI will recommend fewer titles like this.' :
          action === 'hide' ? 'This title will be hidden from AI suggestions.' :
          'Your preference for this title was cleared.');
      }
    } catch (e) {
      if (alive) setText(note, 'Could not save taste feedback: ' + e.message);
    } finally {
      busy = false;
      if (alive) renderButtons(focusKey);
    }
  }

  async function addIt() {
    if (busy) return;
    const focusKey = buttons[buttonIndex] && buttons[buttonIndex].key;
    busy = true;
    setText(note, '');
    renderButtons();
    try {
      await discover.addToWatchlist(id);
      if (!alive) return;
      listed = true;
      showDownload();
      log('watchlist add', item.title);
      setText(note, 'Added to your Watchlist.');
      await nudge();
    } catch (e) {
      error('watchlist add failed', e);
      if (alive) setText(note, 'Couldn\'t add it: ' + e.message);
    } finally {
      busy = false;
      if (alive) renderButtons(focusKey);
    }
  }

  async function saveIt() {
    if (busy || kidsOn()) return;
    const server = session.server;
    const focusKey = buttons[buttonIndex] && buttons[buttonIndex].key;
    busy = true;
    setText(note, '');
    renderButtons();
    try {
      await watchlist.nativeSave(item);
      if (!alive || session.server !== server || kidsOn()) return;
      saved = true;
      setText(note, 'Saved to your list. This does not request a download.');
    } catch (e) {
      error('save failed', e);
      if (alive && session.server === server && !kidsOn()) setText(note, 'Couldn\'t save it: ' + e.message);
    } finally {
      busy = false;
      if (alive) renderButtons(focusKey);
    }
  }

  async function unsaveIt() {
    if (busy || kidsOn()) return;
    const server = session.server;
    const focusKey = buttons[buttonIndex] && buttons[buttonIndex].key;
    busy = true;
    renderButtons();
    try {
      await watchlist.nativeRemove(item);
      if (!alive || session.server !== server || kidsOn()) return;
      saved = false;
      setText(note, 'Removed from your saved list.');
    } catch (e) {
      error('unsave failed', e);
      if (alive && session.server === server && !kidsOn()) setText(note, 'Couldn\'t remove it: ' + e.message);
    } finally {
      busy = false;
      if (alive) renderButtons(focusKey);
    }
  }

  async function requestIt(search) {
    if (busy) return;
    const server = session.server;
    const focusKey = buttons[buttonIndex] && buttons[buttonIndex].key;
    let authFailed = false;
    busy = true;
    setText(note, '');
    renderButtons();
    try {
      const r = await requests.acquire(item, { search });
      if (!alive || session.server !== server || kidsOn()) return;
      log('requested', item.title, r.status);
      const label = {
        'dry-run': 'Dry run is on in Orama Server.',
        pending: 'Waiting for approval in Orama Server.',
        'already-there': svc + ' already tracks this title.',
        added: 'Requested from ' + svc + '.',
        searching: svc + ' is searching for files.',
        active: svc + ' already has work in progress for this title.',
        have: 'This title is available or has files already.',
        'not-tracked': svc + ' has no matching entry.',
        unmonitored: 'This title is unmonitored in ' + svc + '.',
        unavailable: 'Could not verify availability. Check the companion connection.',
      }[r.status];
      setText(note, label || 'Check request status in Orama Server.');
      if (['pending', 'already-there', 'added', 'searching', 'active', 'have'].includes(r.status) &&
          ['recommended', 'hidden-gems', 'trending', 'popular', 'ai-search'].includes(recommendationSource)) {
        watchlist.aiEvent('request', recommendationSource).catch(() => {});
      }
    } catch (e) {
      error('request failed', e);
      if (e && (e.status === 401 || e.status === 403)) authFailed = true;
      if (alive && session.server === server && !kidsOn()) setText(note, 'Couldn\'t request it: ' + e.message);
    } finally {
      busy = false;
      if (alive) {
        renderButtons(focusKey);
        showDownload();
        if (!authFailed) load();
      }
    }
  }

  // Ask watchlist-sync to sync now instead of on its next cycle.
  async function nudge() {
    const what = item.type === 'show' ? 'Sonarr' : 'Radarr';
    if (!watchlist.baseUrl()) {
      setText(note, 'Added to your Watchlist.');
      return;
    }
    try {
      await watchlist.syncNow();
      if (alive) setText(note, 'Added to your Watchlist. Orama Server is sending it to ' + what + ' now.');
    } catch (e) {
      error('watchlist nudge failed', e);
      if (alive) setText(note, 'Added to your Watchlist. Orama Server will pick it up on its next sync (' + e.message + ').');
    }
  }

  async function remove() {
    if (busy) return;
    busy = true;
    renderButtons();
    try {
      await discover.removeFromWatchlist(id);
      if (!alive) return;
      listed = false;
      showDownload();
      // watchlist-sync never deletes on removal (see its README).
      setText(note, 'Removed from your Watchlist. Anything already sent to Sonarr/Radarr stays there.');
    } catch (e) {
      error('watchlist remove failed', e);
      if (alive) setText(note, 'Couldn\'t remove it: ' + e.message);
    } finally {
      busy = false;
      if (alive) renderButtons();
    }
  }

  async function loadTrailer(playable) {
    const key = playable && !kidsOn() ? playable.ratingKey : null;
    if (key === trailerOwner) return;
    trailerOwner = key;
    trailer = null;
    if (!key || !session.server || !session.server.extras) return;
    try {
      const extras = await session.server.extras(key);
      if (!alive || playable.ratingKey !== trailerOwner) return;
      trailer = extras.find(it => it.subtype === 'trailer' || Number(it.extraType) === 1) || null;
      renderButtons();
    } catch (e) { /* Extras aren't available for every title. */ }
  }

  async function load() {
    const gen = ++loadGen;
    const server = session.server;
    art.cancelSample();
    if (arr) {
      checking = true;
      checkFailed = false;
      showDownload();
      const savedP = isJellyfin() && watchlist.jellyfinTrusted()
        ? watchlist.nativeList().catch(e => { warn('saved list failed', e.message); return null; })
        : Promise.resolve(null);
      const [result, capabilities, savedItems] = await Promise.all([
        requests.inspectRequest(item, { fresh: true }).catch(e => { warn('availability failed', e.message); return null; }),
        watchlist.info().catch(() => null),
        savedP,
      ]);
      if (!alive || gen !== loadGen || session.server !== server || kidsOn()) return;
      if (savedItems) {
        saved = savedItems.some(row => item.type === 'show' ? Number(row.tvdb) === Number(item.tvdb) : Number(row.tmdb) === Number(item.tmdb));
      }
      checking = false;
      checkFailed = !result;
      if (!result) {
        if (visible) art.set(session.server, item);
        showDownload();
        return;
      }
      checked = result;
      canSearch = !!(capabilities && capabilities.search_again);
      if (result.source) {
        const reason = item.aiReason;
        const source = item.recommendationSource;
        item = Object.assign({}, item, result.source);
        if (reason && !item.aiReason) item.aiReason = reason;
        if (source && !item.recommendationSource) item.recommendationSource = source;
        renderInfo();
      }
      else if (visible) art.set(session.server, item);
      showDownload();
      return;
    }
    // Full details and Watchlist state in parallel; the search result already
    // has enough to paint.
    const [full, state] = await Promise.all([
      discover.item(id).catch(e => { warn('catalog item failed', e.message); return null; }),
      discover.onWatchlist(id).catch(e => { warn('watchlist state failed', e.message); return false; }),
    ]);
    if (!alive || gen !== loadGen || session.server !== server || kidsOn()) return;
    if (full) {
      item = Object.assign({}, initial, full);
      if (initial.aiReason && !item.aiReason) item.aiReason = initial.aiReason;
      if (initial.recommendationSource && !item.recommendationSource) item.recommendationSource = initial.recommendationSource;
      renderInfo();
      showDownload();
    }
    else if (visible) art.set(session.server, item);
    listed = state;
    renderButtons();
    showDownload();
  }

  function showDownload() {
    const record = arr && requests.tracked(item);
    const d = downloads.find(item) || (record && record.state && record.state.queue);
    if (arr) {
      const playable = playableItem(record);
      const label = playable ? 'Ready'
        : d && d.status === 'downloading' ? downloads.describe(d)
        : record || item.arrStatus === 'requested' ? 'Requested'
        : checkFailed ? 'Availability unavailable'
        : checking ? 'Checking…'
        : !checked || checked.availability.status === 'unknown' ? 'Availability unconfirmed' : 'Not available';
      setText(availability, label);
      loadTrailer(playable);
      renderButtons();
      if (record || d || checked) {
        const status = record ? requests.describeRequest(record, d)
          : d ? downloads.describe(d)
          : playable ? 'Ready to play'
          : item.arrStatus === 'have' ? 'Importing · waiting for your library'
          : item.arrStatus === 'requested' ? 'Waiting for files'
          : !checked.source || checked.availability.status === 'unknown' ? 'Library availability unconfirmed' : '';
        setText(dlText, status === label || label === 'Availability unconfirmed' ? '' : status);
        toggleClass(dl, 'on', !!status);
        const progress = d && ['downloading', 'paused', 'stalled'].includes(d.status) ? (d.progress || 0) / 100 : 0;
        toggleClass(dlBar, 'on', progress > 0);
        setTransform(dlFill, 'scaleX(' + Math.max(0.01, progress).toFixed(3) + ')');
        toggleClass(dl, 'failed', !!d && d.status === 'failed');
      } else toggleClass(dl, 'on', false);
      return;
    }
    setText(availability, d ? downloads.describe(d) : listed ? 'On Watchlist' : listed == null ? 'Checking…' : 'Not available');
    if (d) {
      wasDownloading = true;
      setText(dlText, '');
      const p = d.status === 'downloading' || d.status === 'paused' || d.status === 'stalled' ? (d.progress || 0) / 100 : 0;
      toggleClass(dlBar, 'on', p > 0);
      setTransform(dlFill, 'scaleX(' + Math.max(0.01, p).toFixed(3) + ')');
      toggleClass(dl, 'on', true);
      toggleClass(dl, 'failed', d.status === 'failed');
    } else if (wasDownloading) {
      // Left the queue after importing: Plex picks it up on its next scan.
      setText(dlText, downloads.unavailable(item.type) ? 'Status temporarily unavailable' : 'Checking your library');
      toggleClass(dlBar, 'on', false);
    } else if ((listed || item.arrStatus === 'requested') && downloads.isSupported() === false) {
      setText(dlText, 'Update Orama Server to see download progress here');
      toggleClass(dlBar, 'on', false);
      toggleClass(dl, 'on', true);
    } else {
      toggleClass(dl, 'on', false);
    }
  }
  const unsubDownloads = downloads.subscribe(showDownload);

  renderInfo();
  renderButtons();
  load();

  return {
    el,
    name: 'catalog',
    get crumb() { return item.title; },
    onShow(screen) {
      visible = true;
      crumb.set(screen.from);
      renderInfo();
      if (arr && !unsubRequests) unsubRequests = requests.subscribeRequests(showDownload, item);
    },
    onHide() {
      visible = false;
      art.clear();
      if (unsubRequests) { unsubRequests(); unsubRequests = null; }
    },
    onKey(action) {
      if (tastePicker.isOpen) return tastePicker.onKey(action);
      if (action === 'left') { buttonIndex = Math.max(0, buttonIndex - 1); renderButtons(); return true; }
      if (action === 'right') { buttonIndex = Math.min(buttons.length - 1, buttonIndex + 1); renderButtons(); return true; }
      if (action === 'enter' && buttons[buttonIndex]) { buttons[buttonIndex].run(); return true; }
      if (action === 'info') { openInfo(); return true; }
      if (action === 'up' || action === 'down') return true;
      return false;
    },
    destroy() { alive = false; art.clear(); stopClock(); unsubDownloads(); if (unsubRequests) unsubRequests(); },
  };
}
