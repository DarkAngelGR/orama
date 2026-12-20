// "More info": everything Plex knows about a title, on one page. Works for
// library items (with file details) and catalog items (not on your server).
// Up/Down scroll the page; Back closes it.
import { h, setText, setTransform } from '../util/dom.js';
import { mountClock, mountCrumb } from '../ui/rail.js';
import { metaLine, duration, episodeLabel } from '../util/format.js';
import { scores } from '../util/ratings.js';
import * as router from '../router.js';
import { versionRows } from '../player/options.js';

const STEP = 240;    // px per Up/Down press
const CAST_MAX = 24;

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
  'August', 'September', 'October', 'November', 'December'];

// "2024-02-27" -> "27 February 2024"
export function longDate(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || '');
  if (!m) return '';
  return Number(m[3]) + ' ' + MONTHS[Number(m[2]) - 1] + ' ' + m[1];
}

const tags = list => (list || []).map(t => t.tag).filter(Boolean);

function size(bytes) {
  if (!bytes) return '';
  const gb = bytes / 1073741824;
  return gb >= 1 ? gb.toFixed(1) + ' GB' : Math.round(bytes / 1048576) + ' MB';
}

function resolution(r) {
  if (!r) return '';
  if (/^4k$/i.test(r)) return '4K';
  if (/^\d+$/.test(r)) return r + 'p';
  return r.toUpperCase();
}

// One line per version on the server, e.g.
// "4K HEVC Dolby Vision  ·  MKV  ·  28.4 GB  ·  42 Mbps".
// With several versions, numbered and named as in the Version picker:
// "2. Final Cut · 4K Dolby Vision  ·  HEVC · TrueHD Atmos 7.1 · 58 GB".
function fileLines(item) {
  if ((item.Media || []).length > 1) {
    return versionRows(item.Media).map((r, i) => (i + 1) + '. ' + r.label + '  ·  ' + r.detail);
  }
  return (item.Media || []).map(m => {
    const part = (m.Part || [])[0] || {};
    const video = (part.Stream || []).find(s => s.streamType === 1);
    const parts = [video && video.displayTitle ? video.displayTitle
      : [resolution(m.videoResolution), (m.videoCodec || '').toUpperCase()].filter(Boolean).join(' ')];
    if (m.container) parts.push(m.container.toUpperCase());
    if (part.size) parts.push(size(part.size));
    if (m.bitrate) parts.push((m.bitrate / 1000).toFixed(m.bitrate >= 10000 ? 0 : 1) + ' Mbps');
    return parts.filter(Boolean).join('  ·  ');
  }).filter(Boolean);
}

// Distinct track names of one kind (2 = audio, 3 = subtitles) across versions.
function trackList(item, type) {
  const seen = new Set();
  (item.Media || []).forEach(m => ((m.Part || [])[0] || {}).Stream && m.Part[0].Stream
    .filter(s => s.streamType === type)
    .forEach(s => seen.add(type === 3 ? (s.language || s.displayTitle || 'Unknown') : (s.displayTitle || s.language || 'Unknown'))));
  return Array.from(seen);
}

// [label, value] pairs for the right-hand column; empty values are dropped.
export function facts(item) {
  const out = [];
  const add = (label, value) => { if (value) out.push([label, value]); };
  if (item.type === 'episode') {
    add('Show', item.grandparentTitle);
    add('Episode', episodeLabel(item) + (item.title ? '  ' + item.title : ''));
    add('Aired', longDate(item.originallyAvailableAt));
  } else if (item.type === 'show') {
    add('First aired', longDate(item.originallyAvailableAt) || item.year);
    add('Seasons', item.childCount);
    add('Episodes', item.leafCount);
  } else {
    add('Released', longDate(item.originallyAvailableAt) || item.year);
  }
  if (item.type !== 'show') add('Runtime', duration(item.duration));
  add('Rated', item.contentRating);
  add('Ratings', scores(item).map(s => s.label).join('\n'));
  add('Genres', tags(item.Genre).join(', '));
  add(tags(item.Director).length > 1 ? 'Directors' : 'Director', tags(item.Director).join(', '));
  add('Written by', tags(item.Writer).slice(0, 4).join(', '));
  add('Produced by', tags(item.Producer).slice(0, 4).join(', '));
  add(item.type === 'show' ? 'Network' : 'Studio', item.studio);
  add('Country', tags(item.Country).join(', '));
  if (item.originalTitle && item.originalTitle !== item.title) add('Original title', item.originalTitle);
  const files = fileLines(item);
  add(files.length > 1 ? 'Versions' : 'File', files.join('\n'));
  add('Audio', trackList(item, 2).slice(0, 6).join('\n'));
  add('Subtitles', trackList(item, 3).slice(0, 10).join(', '));
  return out;
}

export function InfoScreen(item) {
  const el = h('div', 'screen info');
  const crumb = mountCrumb(el);
  const stopClock = mountClock(el);
  const head = h('div', 'info-head', el);
  const title = h('h1', 'info-title', head);
  const meta = h('div', 'info-meta', head);
  const view = h('div', 'info-view', el);
  const track = h('div', 'info-track', view);
  const hint = h('div', 'info-hint', el);
  let offset = 0;
  let maxOffset = 0;

  const isEpisode = item.type === 'episode';
  const name = isEpisode ? item.grandparentTitle || item.title : item.title || item.name;
  setText(title, name);
  setText(meta, metaLine(item));

  function section(label, cls) {
    const node = h('section', 'info-section' + (cls ? ' ' + cls : ''), track);
    h('h2', '', node).textContent = label;
    return node;
  }

  const overview = section('Overview');
  if (item.tagline) h('div', 'info-tagline', overview).textContent = item.tagline;
  if (isEpisode && item.title) h('div', 'info-tagline', overview).textContent = episodeLabel(item) + ' · ' + item.title;
  h('p', 'info-summary', overview).textContent = item.summary || 'No description available.';

  const crewLabels = ['Director', 'Directors', 'Written by', 'Produced by'];
  const fileLabels = ['File', 'Versions', 'Audio', 'Subtitles'];
  const details = facts(item);
  function showFacts(parent, entries) {
    const list = h('div', 'info-facts', parent);
    entries.forEach(([label, value]) => {
      const row = h('div', 'info-fact', list);
      if (label !== 'File') h('div', 'info-label', row).textContent = label;
      h('div', 'info-value', row).textContent = String(value);
    });
  }
  showFacts(overview, details.filter(([label]) => !crewLabels.includes(label) && !fileLabels.includes(label)));

  const crew = details.filter(([label]) => crewLabels.includes(label));
  const cast = (item.Role || []).slice(0, CAST_MAX);
  if (crew.length || cast.length) {
    const people = section('Cast & crew');
    if (crew.length) showFacts(people, crew);
    const grid = h('div', 'info-cast', people);
    cast.forEach(r => {
      const c = h('div', 'info-person', grid);
      h('div', 'info-name', c).textContent = r.tag;
      if (r.role) h('div', 'info-role', c).textContent = r.role;
    });
  }

  const files = details.filter(([label]) => fileLabels.includes(label));
  if (files.length) showFacts(section('File', 'info-file'), files);

  function scroll(dir) {
    const next = Math.max(0, Math.min(maxOffset, offset + dir * STEP));
    if (next === offset) return;
    offset = next;
    setTransform(track, 'translate3d(0,' + -offset + 'px,0)');
    renderHint();
  }

  function renderHint() {
    setText(hint, maxOffset === 0 ? '' : offset >= maxOffset ? '▲  Scroll up' : offset === 0 ? '▼  More below' : '▲ ▼  Scroll');
  }

  return {
    el,
    name: 'info',
    crumb: item.title || item.name,
    onShow(screen) {
      crumb.set(screen && screen.from);
      maxOffset = Math.max(0, track.offsetHeight - view.clientHeight);
      renderHint();
    },
    destroy: stopClock,
    onKey(action) {
      if (action === 'down' || action === 'right') { scroll(1); return true; }
      if (action === 'up' || action === 'left') { scroll(-1); return true; }
      if (action === 'enter' || action === 'info') { router.back(); return true; }
      return false;
    },
  };
}
