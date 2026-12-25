import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clock24, shownFailure, friendlyNetError, uuid } from '../app/js/util/format.js';

test('clock24 pads hours and minutes', () => {
  assert.equal(clock24(new Date(2026, 11, 23, 9, 5)), '09:05');
  assert.equal(clock24(new Date(2026, 11, 23, 21, 40)), '21:40');
});

test('shownFailure spots a failure sentence', () => {
  assert.equal(shownFailure('Couldn\'t load the subtitles'), true);
  assert.equal(shownFailure('Playback failed: no decoder'), true);
  assert.equal(shownFailure('Subtitles added'), false);
});

test('friendlyNetError hides browser fetch wording', () => {
  assert.equal(friendlyNetError(new Error('Failed to fetch'), 'Can\'t reach GitHub. Check the TV\'s connection.'),
    'Can\'t reach GitHub. Check the TV\'s connection.');
  assert.equal(friendlyNetError(new Error('HTTP 500'), 'fallback'), 'HTTP 500');
});

test('uuid is a version-4 id from crypto.getRandomValues', () => {
  const seen = new Set();
  for (let i = 0; i < 20; i++) {
    const id = uuid();
    assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    seen.add(id);
  }
  assert.equal(seen.size, 20);
});
