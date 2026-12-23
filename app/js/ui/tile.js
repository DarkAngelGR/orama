// Poster / landscape tiles. A tile node is created once and re-filled as it is
// recycled; fill() only touches the DOM for fields that changed.
import { h, setText, show, setTransform, toggleClass } from '../util/dom.js';
import { load, prefetch, tileImage } from './images.js';
import { session } from '../session.js';
import { progress, episodeLabel, episodeStatus, duration } from '../util/format.js';
import { ratingLabel } from '../util/rated.js';

export const KINDS = {
  poster: { w: 220, h: 330 },
  wide: { w: 418, h: 235 },
  grid: { w: 216, h: 324 },
  land: { w: 360, h: 202 },
  'grid-land': { w: 400, h: 225 },
  episode: { w: 384, h: 216 },
  person: { w: 176, h: 176 },
};

export function createTile(kind, { caption = false, captionH = 64, search = false } = {}) {
  const size = KINDS[kind];
  const el = h('div', 'tile tile-' + kind);
  const internal = kind === 'wide' && caption;
  el.style.width = size.w + 'px';
  el.style.height = (internal ? size.h : size.h + (caption ? captionH + (captionH === 32 ? 8 : 10) : 0)) + 'px';
  const frame = h('div', 'tile-frame', el);
  frame.style.width = size.w + 'px';
  frame.style.height = size.h + 'px';
  const img = h('img', 'tile-img', frame);
  const ph = h('div', 'tile-ph', frame);
  img.alt = '';
  const badge = h('div', 'tile-badge', frame);
  const bar = h('div', 'tile-bar', frame);
  const fill = h('i', '', bar);
  let cap = null;
  let sub = null;
  if (caption) {
    if (internal) {
      const foot = h('div', 'tile-foot', frame);
      cap = h('div', 'tile-cap', foot);
      sub = h('div', 'tile-sub', foot);
      foot.appendChild(bar);
    } else {
      cap = h('div', 'tile-cap', el);
      if (captionH === 32) el.classList.add('tile-single-caption');
      else sub = h('div', 'tile-sub', el);
    }
  }
  return { el, img, ph, badge, bar, fill, cap, sub, kind, size, search, item: null };
}

// "S3 · E4 · 18m left", "1h 12m left", or just "S3 · E4".
export function noteFor(item) {
  const parts = [];
  if (item.type === 'episode') parts.push(episodeLabel(item));
  if (item.viewOffset && item.duration > item.viewOffset) parts.push(duration(Math.max(60000, item.duration - item.viewOffset)) + ' left');
  return parts.join(' · ');
}

function initials(name) {
  return String(name || '').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase();
}

const WIDE = { wide: true, land: true, episode: true, 'grid-land': true };

// A wide tile with no wide art left: the poster, shown whole rather than cropped.
function posterInWide(item, kind) {
  return !!WIDE[kind] && item.type !== 'person' && item.type !== 'episode' && !item.art;
}

function artFor(item, kind) {
  if (item.type === 'person') return item.thumb;
  if (WIDE[kind]) {
    if (item.type === 'episode') return item.thumb || item.grandparentArt || item.art;
    return item.art || item.thumb;
  }
  if (item.type === 'episode') return item.grandparentThumb || item.parentThumb || item.thumb;
  if (item.type === 'season') return item.thumb || item.parentThumb;
  return item.thumb;
}

function titleFor(item, kind) {
  if (item.type === 'episode' && kind !== 'episode') return item.grandparentTitle || item.title;
  return item.title;
}

function subFor(item, kind) {
  if (item.note) return item.note;
  if (kind === 'wide' && noteFor(item)) return noteFor(item);
  if (item.type === 'person') return item.role || '';
  if (item.type === 'episode') {
    return kind === 'episode' ? episodeLabel(item).replace(' · ', '') + '  ' + item.title
      : episodeLabel(item) + '  ' + item.title;
  }
  if (item.type === 'season') return item.leafCount ? item.leafCount + ' episodes' : '';
  return item.year || '';
}

// A compact, passive line for the title under grid focus.
export function focusLine(item, hideRating) {
  if (!item) return '';
  const genres = (item.Genre || []).slice(0, 3).map(g => g.tag).filter(Boolean).join(', ');
  return [item.title, item.year, duration(item.duration), genres, hideRating ? '' : ratingLabel(item)].filter(Boolean).join(' · ');
}

// Warm the poster a tile of this kind would show for `item` (just off screen, about to scroll in).
export function prefetchTile(kind, item) {
  const server = session.server;
  const path = item && server && artFor(item, kind);
  if (path) prefetch(tileImage(server, path, KINDS[kind].w, KINDS[kind].h));
}

function paintCaption(tile, item) {
  if (!tile.cap) return;
  const kind = tile.kind;
  if (kind === 'grid' || kind === 'grid-land') {
    setText(tile.cap, titleFor(item, kind));
    if (tile.sub) {
      setText(tile.sub, item.note || [item.year, duration(item.duration)].filter(Boolean).join(' · '));
      toggleClass(tile.sub, 'tile-ready', item.status === 'ready');
    }
    return;
  }
  if (tile.search && kind === 'episode' && item.type === 'episode') {
    setText(tile.cap, item.title);
    setText(tile.sub, [item.grandparentTitle, noteFor(item)].filter(Boolean).join(' · '));
    return;
  }
  if (kind === 'episode' && item.type === 'episode') {
    const name = item.title || '';
    // Top rated mixes seasons, so the caption names the season. Normal seasons stay "4 · Title".
    const n = item.showRating
      ? [episodeLabel(item), name].filter(Boolean).join(' · ')
      : (item.index != null && item.index !== '' ? item.index + ' · ' + name : name);
    setText(tile.cap, n);
    const star = item.showRating ? ratingLabel(item) : '';
    setText(tile.sub, [star, episodeStatus(item)].filter(Boolean).join(' · '));
    return;
  }
  if (kind === 'episode') {
    const mins = item.duration ? Math.round(item.duration / 60000) + 'm' : '';
    setText(tile.cap, item.title || item.extraLabel || '');
    setText(tile.sub, [item.extraLabel, mins].filter(Boolean).join('  ·  '));
    return;
  }
  setText(tile.cap, titleFor(item, kind));
  setText(tile.sub, subFor(item, kind));
}

export function fillTile(tile, item) {
  // Same item still refreshes the caption: the focused episode's one-line
  // summary is written onto the subtitle after this, and must not stick
  // once the tile is no longer current.
  if (tile.item === item) {
    if (item && tile.kind === 'episode') paintCaption(tile, item);
    return;
  }
  tile.item = item;
  if (!item) {
    load(tile.img, '');
    setText(tile.ph, '');
    show(tile.bar, false);
    show(tile.badge, false);
    if (tile.cap) setText(tile.cap, '');
    if (tile.sub) setText(tile.sub, '');
    return;
  }
  const kind = tile.kind;
  const server = session.server;
  const path = artFor(item, kind);
  // The web layer is 1920x1080, so tile size is exactly the pixels we need.
  load(tile.img, tileImage(server, path, tile.size.w, tile.size.h));
  toggleClass(tile.img, 'fit', posterInWide(item, kind));
  setText(tile.ph, item.type === 'person' ? initials(item.title) : titleFor(item, kind));

  let p = progress(item);
  // Watched episode stills carry a full bar; the check moves into the subtitle.
  if (kind === 'episode' && item.type === 'episode' && item.viewCount && !item.viewOffset) p = 1;
  show(tile.bar, p > 0.01);
  if (p > 0.01) setTransform(tile.fill, 'scaleX(' + p.toFixed(3) + ')');

  // Unwatched episode count on shows/seasons, check on watched items.
  let badge = '';
  if (item.tileBadge) badge = item.tileBadge;
  else if ((item.type === 'show' || item.type === 'season') && item.leafCount) {
    const left = item.leafCount - (item.viewedLeafCount || 0);
    badge = left > 0 ? String(left) : '✓';
  } else if (item.viewCount && !item.viewOffset && item.type !== 'show' && kind !== 'episode') {
    badge = '✓';
  }
  show(tile.badge, !!badge);
  setText(tile.badge, badge);
  toggleClass(tile.badge, 'done', badge === '✓');

  paintCaption(tile, item);
  const name = tile.cap && tile.cap.textContent ? tile.cap.textContent : titleFor(item, kind);
  if (tile.el.setAttribute) tile.el.setAttribute('aria-label', name || '');
}
