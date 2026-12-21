// Image loading tuned for a slow TV CPU:
//  - a few downloads at a time, newest request first (what's on screen now
//    matters more than what scrolled past),
//  - requests for nodes that were recycled before loading are dropped,
//  - decode() runs off the main thread before the image is attached, so
//    attaching never stalls a frame.
const MAX_ACTIVE = 6;
const LOADED_MAX = 800;

const queue = [];
let active = 0;
const loaded = new Map(); // url -> true, in insertion order for LRU trimming
const warming = new Set(); // prefetches queued or downloading

function remember(url) {
  loaded.delete(url);
  loaded.set(url, true);
  if (loaded.size > LOADED_MAX) loaded.delete(loaded.keys().next().value);
}

function attach(img, url, instant) {
  img.src = url;
  if (instant) {
    img.classList.add('in', 'now');
  } else {
    img.classList.remove('now');
    img.classList.add('in');
  }
}

function pump() {
  while (active < MAX_ACTIVE && queue.length) {
    const job = queue.pop();
    if (job.img._want !== job.url) { warming.delete(job.url); continue; }
    active++;
    const loader = new Image();
    loader.src = job.url;
    const done = ok => {
      active--;
      if (job.sink) warming.delete(job.url);
      if (ok) {
        remember(job.url);
        if (job.img._want === job.url) attach(job.img, job.url, false);
      }
      pump();
    };
    if (loader.decode) loader.decode().then(() => done(true), () => done(false));
    else { loader.onload = () => done(true); loader.onerror = () => done(false); }
  }
}

// Point an <img> at a URL. Empty url clears it.
export function load(img, url) {
  if (img._want === url) return;
  img._want = url;
  if (!url) {
    img.classList.remove('in');
    img.removeAttribute('src');
    return;
  }
  if (loaded.has(url)) {
    attach(img, url, true);
    return;
  }
  img.classList.remove('in');
  queue.push({ img, url });
  trim();
  pump();
}

// Oldest first out: those are prefetches (queued at the front) and posters that scrolled past.
function trim() {
  if (queue.length <= 200) return;
  queue.splice(0, queue.length - 200).forEach(j => { if (j.sink) warming.delete(j.url); });
}

// Warm the cache without a target element (e.g. the next page of a grid).
export function prefetch(url) {
  if (!url || loaded.has(url) || warming.has(url)) return;
  warming.add(url);
  const sink = { _want: url, classList: { add() {}, remove() {} } };
  queue.unshift({ img: sink, url, sink: true });
  trim();
  pump();
}

function tmdbVariant(path, size) {
  const match = /^https:\/\/image\.tmdb\.org\/t\/p\/[^/]+\/(.+)$/i.exec(path);
  return match ? 'https://image.tmdb.org/t/p/' + size + '/' + match[1] : '';
}

// Restrict palette downloads to known small TMDB variants or a server resize.
export function paletteImage(server, path) {
  if (!path) return '';
  const tmdb = tmdbVariant(path, 'w92');
  if (tmdb) return tmdb;
  const url = server && server.image(path, 64, 96, { quality: 75 });
  return url && url !== path ? url : '';
}

export function tileImage(server, path, width, height) {
  if (!server || !path) return '';
  const url = server.image(path, width, height);
  if (url !== path) return url;
  const variant = width <= 185 ? 'w185' : width <= 342 ? 'w342' : 'w500';
  return tmdbVariant(path, variant) || url;
}

// Plex transcodes outside URLs. Jellyfin passes them through, so only use
// external aperture art when the source has a known, bounded variant.
export function apertureImage(server, path) {
  if (!server || !path) return '';
  const url = server.image(path, 1280, 720);
  if (!url || url !== path || !/^https?:/i.test(path)) return url;
  return tmdbVariant(path, 'w780');
}
