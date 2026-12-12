import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pickRandom, unseen, shufflePool, watchStatus, orderByStatus } from '../app/js/util/pick.js';

test('pickRandom stays inside the list and is fixed when the roll is', () => {
  assert.equal(pickRandom([], () => 0), null);
  assert.equal(pickRandom(null, () => 0), null);
  assert.equal(pickRandom(['a', 'b', 'c'], () => 0), 'a');
  assert.equal(pickRandom(['a', 'b', 'c'], () => 0.34), 'b');
  assert.equal(pickRandom(['a', 'b', 'c'], () => 0.99), 'c');
  assert.equal(pickRandom(['a', 'b', 'c'], () => 1), 'c');
  assert.equal(pickRandom(['a', 'b', 'c'], () => -2), 'a');
  assert.equal(pickRandom(['a'], () => NaN), 'a');
});

test('unseen drops episodes already played in this shuffle', () => {
  const eps = [{ ratingKey: 1 }, { ratingKey: '2' }, { ratingKey: 3 }, null, {}];
  assert.deepEqual(unseen(eps, [1, '3']).map(e => e.ratingKey), ['2']);
  assert.equal(unseen([], ['1']).length, 0);
  assert.equal(unseen(eps, []).length, 3);
});

test('shufflePool skips watched episodes unless the whole show is being rewatched', () => {
  const eps = [{ ratingKey: '1', viewCount: 2 }, { ratingKey: '2' }, { ratingKey: '3', viewCount: 0 }, { ratingKey: '4', viewCount: 1 }];
  assert.deepEqual(shufflePool(eps, [], false).map(e => e.ratingKey), ['2', '3']);
  assert.deepEqual(shufflePool(eps, ['2'], false).map(e => e.ratingKey), ['3']);
  assert.equal(shufflePool(eps, ['2', '3'], false).length, 0);
  assert.deepEqual(shufflePool(eps, ['2'], true).map(e => e.ratingKey), ['1', '3', '4']);
});

test('watchlist status prefers the library, then an active download', () => {
  assert.deepEqual(watchStatus(true, { status: 'downloading', progress: 10 }), { status: 'ready', label: 'Ready to watch' });
  assert.deepEqual(watchStatus(false, { status: 'downloading', progress: 42.8 }), { status: 'downloading', label: 'Downloading 42%' });
  assert.deepEqual(watchStatus(false, { status: 'downloading', progress: 0 }), { status: 'downloading', label: 'Downloading 0%' });
  assert.deepEqual(watchStatus(false, { status: 'queued', progress: 0 }), { status: 'waiting', label: 'Waiting' });
  assert.deepEqual(watchStatus(false, null), { status: 'waiting', label: 'Waiting' });
  const ordered = orderByStatus([
    { id: 1, status: 'waiting' },
    { id: 2, status: 'ready' },
    { id: 3, status: 'downloading' },
    { id: 4, status: 'ready' },
    { id: 5, status: 'other' },
  ]);
  assert.deepEqual(ordered.map(x => x.id), [2, 4, 3, 1, 5]);
});
