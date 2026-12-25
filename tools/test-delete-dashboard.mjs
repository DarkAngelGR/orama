import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

globalThis.window = {};
globalThis.localStorage = new Map();
localStorage.getItem = key => localStorage.get(key) ?? null;
localStorage.setItem = (key, value) => localStorage.set(key, value);
localStorage.removeItem = key => localStorage.delete(key);

const { session } = await import('../app/js/session.js');
const watchlist = await import('../app/js/plex/watchlist.js');

const HERE = path.dirname(fileURLToPath(import.meta.url));

test('a refused library delete tells the TV to use the dashboard', async () => {
  session.server = { uri: 'http://192.168.1.10:32400', owned: true };
  watchlist.setMode('manual');
  watchlist.setManualUrl('http://192.168.1.10:8789');
  watchlist.setPassword('tv-secret');
  globalThis.fetch = async () => ({
    status: 403,
    ok: false,
    json: async () => ({ error: 'This TV login cannot use that' }),
  });
  await assert.rejects(
    () => watchlist.deleteTitle({ kind: 'movie', tmdb: 1, title: 'Dune' }),
    e => e.status === 403 && e.message === 'Delete from the dashboard.',
  );
  const detail = fs.readFileSync(path.join(HERE, '../app/js/screens/detail.js'), 'utf8');
  assert.match(detail, /e\.status === 403\) throw new Error\('Delete from the dashboard\.'\)/);
});
