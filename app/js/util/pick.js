// Pure list helpers for Shuffle, Surprise me, and the Watchlist screen.
// `rng` returns a number in [0, 1). Tests pass their own so the pick is fixed.

const RANK = { ready: 0, downloading: 1, waiting: 2 };

export function pickRandom(items, rng) {
  const list = items || [];
  if (!list.length) return null;
  const roll = typeof rng === 'function' ? Number(rng()) : Math.random();
  let i = Math.floor(roll * list.length);
  if (!isFinite(i) || i < 0) i = 0;
  if (i >= list.length) i = list.length - 1;
  return list[i];
}

// Episodes not yet played in this shuffle. `played` is a list of rating keys.
export function unseen(items, played) {
  const skip = {};
  (played || []).forEach(id => { if (id != null && id !== '') skip[String(id)] = 1; });
  return (items || []).filter(it => it && it.ratingKey != null && it.ratingKey !== '' && !skip[String(it.ratingKey)]);
}

// What Shuffle may play next. Watched episodes only count when the whole show
// was already watched as the shuffle started (`rewatch`).
export function shufflePool(items, played, rewatch) {
  return unseen(items, played).filter(it => rewatch || !it.viewCount);
}

// inLibrary wins. Only an active download with progress is "Downloading N%".
export function watchStatus(inLibrary, download) {
  if (inLibrary) return { status: 'ready', label: 'Ready to watch' };
  if (download && download.status === 'downloading') {
    const pct = Math.max(0, Math.floor(Number(download.progress) || 0));
    return { status: 'downloading', label: 'Downloading ' + pct + '%' };
  }
  return { status: 'waiting', label: 'Waiting' };
}

export function orderByStatus(items) {
  return (items || []).map((row, i) => ({ row, i })).sort((a, b) => {
    const ar = a.row && Object.prototype.hasOwnProperty.call(RANK, a.row.status) ? RANK[a.row.status] : 3;
    const br = b.row && Object.prototype.hasOwnProperty.call(RANK, b.row.status) ? RANK[b.row.status] : 3;
    return ar - br || a.i - b.i;
  }).map(x => x.row);
}
