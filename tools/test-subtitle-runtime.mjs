import assert from 'node:assert/strict';
import { test } from 'node:test';
globalThis.window = {};
const store = new Map();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: key => store.get(key) || null,
    setItem: (key, value) => store.set(key, value),
    removeItem: key => store.delete(key),
  },
});
const { createSubtitleRuntime } = await import('../app/js/player/subtitle-runtime.js');

const item = { ratingKey: 'item' };
const sidecar = { id: 2, key: '/old.srt', codec: 'srt' };
const embedded = { id: 3, index: 4, codec: 'ass' };
const srt = '1\n00:00:01,000 --> 00:00:02,000\nCaption\n';
const flush = () => new Promise(resolve => setImmediate(resolve));

function playerSubtitles(t) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'] });
  const state = { text: '', signs: '', ms: 0 };
  const notices = [];
  const refreshed = [];
  const burn = [];
  const runtime = createSubtitleRuntime({
    time: () => state.ms,
    showText: text => { state.text = text; },
    showSigns: signs => { state.signs = signs; },
    notify: text => notices.push(text),
    onRefresh: (stream, fresh) => refreshed.push({ stream, fresh }),
    onEmbeddedFailure: stream => burn.push(stream),
  });
  t.after(() => { runtime.reset(); store.clear(); });

  function select(stream, server, { mode = 'direct', burned = false } = {}) {
    runtime.select({ item, mediaIndex: 0, stream, server, mode, burned });
  }
  return { runtime, state, notices, refreshed, burn, select };
}

test('loaded sidecar cues respect timing offsets and survive a seek without downloading again', async t => {
  const { runtime, state, select } = playerSubtitles(t);
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(srt));
  const server = { url: key => key };
  select(sidecar, server);
  await flush();

  state.ms = 1100;
  t.mock.timers.tick(120);
  assert.equal(state.text, 'Caption');
  runtime.setOffset(sidecar.id, 250);
  t.mock.timers.tick(120);
  assert.equal(state.text, '');
  state.ms = 1250;
  t.mock.timers.tick(120);
  assert.equal(state.text, 'Caption');

  runtime.reset({ keepTrack: true });
  assert.equal(state.text, '');
  state.ms = 2200;
  select(sidecar, server);
  t.mock.timers.tick(120);
  assert.equal(state.text, 'Caption');
  assert.equal(fetch.mock.callCount(), 1);
});

test('native sign and dialogue timers are independent and clear on seek or track change', t => {
  const { runtime, state, select } = playerSubtitles(t);
  select(embedded);
  runtime.onNativeCue('{\\an8}Sign', 600);
  runtime.onNativeCue('Dialogue', 200);
  t.mock.timers.tick(200);
  assert.equal(state.text, '');
  assert.equal(state.signs, 'Sign');

  runtime.reset({ keepTrack: true });
  runtime.onNativeCue('During seek', 0);
  assert.equal(state.text, '');
  assert.equal(state.signs, '');
  select(embedded);
  runtime.onNativeCue('{\\an8}New sign', 0);
  t.mock.timers.tick(600);
  assert.equal(state.signs, 'New sign');
  select(null);
  runtime.onNativeCue('After deselection', 0);
  assert.equal(state.signs, '');
  assert.equal(state.text, '');
});

test('embedded fetch tries successive URLs and ignores an obsolete failure without burning or toasting', async t => {
  const { runtime, notices, burn, select } = playerSubtitles(t);
  let rejectOld;
  const fetch = t.mock.method(globalThis, 'fetch', url => {
    if (url === '/html') return Promise.resolve(new Response('<p>Not a subtitle</p>'));
    return new Promise((_, reject) => { rejectOld = reject; });
  });
  select(embedded, { embeddedTextUrls: () => ['/html', '/old'] }, { mode: 'hls' });
  await flush();
  assert.deepEqual(fetch.mock.calls.map(call => call.arguments[0]), ['/html', '/old']);
  const signal = fetch.mock.calls[1].arguments[1].signal;
  runtime.reset({ keepTrack: true });
  assert.equal(signal.aborted, true);
  select(null);
  rejectOld(new Error('old network failure'));
  await flush();
  assert.deepEqual(notices, []);
  assert.deepEqual(burn, []);

  select(embedded, { embeddedTextUrls: () => [] }, { mode: 'hls' });
  await flush();
  assert.deepEqual(burn, [embedded]);
});

test('refresh waits are canceled, reused across seeks and protected from stale metadata failures', async t => {
  const { runtime, notices, refreshed, select } = playerSubtitles(t);
  let rejectMetadata;
  const fresh = { ratingKey: item.ratingKey, Media: [] };
  const metadata = t.mock.fn();
  metadata.mock.mockImplementationOnce(() => new Promise((_, reject) => { rejectMetadata = reject; }));
  metadata.mock.mockImplementation(async () => fresh);
  const refresh = t.mock.fn(async () => {});
  const server = { url: key => key, refresh, metadata, invalidate() {} };
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 404 }));

  select(sidecar, server);
  await flush();
  runtime.reset({ keepTrack: true });
  t.mock.timers.tick(6000);
  await flush();
  assert.equal(metadata.mock.callCount(), 0);

  select(sidecar, server);
  await flush();
  t.mock.timers.tick(1);
  await flush();
  assert.equal(refresh.mock.callCount(), 1);
  assert.equal(metadata.mock.callCount(), 1);

  select(null);
  rejectMetadata(new Error('old metadata failure'));
  await flush();
  assert.deepEqual(refreshed, []);
  assert.deepEqual(notices, ['Subtitle file changed on the server, reloading it…']);

  select(sidecar, server);
  await flush();
  t.mock.timers.tick(1);
  await flush();
  assert.equal(refresh.mock.callCount(), 1);
  assert.deepEqual(refreshed, [{ stream: sidecar, fresh }]);
});

test('a rejected refresh on the current selection reports an error without an unhandled rejection', async t => {
  const { notices, select } = playerSubtitles(t);
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 404 }));
  const refresh = t.mock.fn(async () => { throw new Error('refresh failed'); });
  const server = { url: key => key, refresh };
  select(sidecar, server);
  await flush();
  assert.match(notices[1], /Couldn't reload the subtitles \(refresh failed\)/);
  select(null);
  select(sidecar, server);
  await flush();
  assert.equal(refresh.mock.callCount(), 1);
  assert.match(notices[2], /Couldn't load the subtitles/);
});
