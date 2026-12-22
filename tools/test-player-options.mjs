import assert from 'node:assert/strict';
import { test } from 'node:test';

const noop = () => {};
class Element {
  children = [];
  classList = new Set();
  style = {};
  dataset = {};
  attributes = new Map();
  text = '';
  constructor() {
    this.classList.contains = name => this.classList.has(name);
    this.classList.remove = name => this.classList.delete(name);
    this.classList.toggle = (name, on) => on ? this.classList.add(name) : this.classList.delete(name);
  }
  set className(value) {
    this.classList.clear();
    value.split(' ').forEach(name => this.classList.add(name));
  }
  set textContent(value) { this.text = value; this.children = []; }
  get textContent() { return this.text + this.children.map(el => el.textContent).join(''); }
  set innerHTML(value) { this.textContent = ''; }
  setAttribute(name, value) { this.attributes.set(name, value); }
  appendChild(el) { this.children.push(el); el.parentNode = this; }
  removeChild(el) { this.children = this.children.filter(child => child !== el); }
  querySelectorAll(selector) {
    const classes = selector.slice(1).split('.');
    return this.children.flatMap(el => [
      ...(classes.every(name => el.classList.has(name)) ? [el] : []),
      ...el.querySelectorAll(selector),
    ]);
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0]; }
}

globalThis.window = {};
globalThis.document = {
  documentElement: new Element(), createElement: () => new Element(),
  addEventListener: noop, removeEventListener: noop,
};
const storage = new Map();
globalThis.localStorage = {
  getItem: key => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, value),
  removeItem: key => storage.delete(key),
};

const { PlayerScreen } = await import('../app/js/screens/player.js');
const { session } = await import('../app/js/session.js');
const { set } = await import('../app/js/util/store.js');
const { subOffset } = await import('../app/js/player/subprefs.js');

const settle = () => new Promise(resolve => setImmediate(resolve));
const keys = (screen, ...actions) => actions.forEach(action => assert.equal(screen.onKey(action), true));
const byClass = (screen, selector) => screen.el.querySelector(selector);
const heading = screen => byClass(screen, '.opts-heading').textContent;
const focused = screen => byClass(screen, '.opts-row.focus');
const rowLabel = row => row.querySelector('.opts-label').textContent;
const optionsOpen = screen => byClass(screen, '.options-menu').attributes.get('aria-hidden') === 'false';

async function playback(t, {
  audio = true, subtitles = false, episode = false, chapters = 0, versions = false, holdSeek = false,
  embedded = false, quality,
} = {}) {
  const stream = [];
  if (audio) stream.push({ streamType: 2, id: 1, codec: 'aac', displayTitle: 'English Stereo' });
  if (subtitles) stream.push({ streamType: 3, id: 2, codec: 'srt', displayTitle: 'English', key: '/sub.srt' });
  if (embedded) stream.push({ streamType: 3, id: 2, index: 0, codec: 'srt', displayTitle: 'English' });
  const file = {
    id: 'm1', height: 1080, bitrate: 24000, videoCodec: 'h264', container: 'mp4',
    Part: [{ id: 'p1', key: '/p1.mp4', Stream: stream }],
  };
  const item = {
    ratingKey: 'item', type: episode ? 'episode' : 'movie', title: 'Test video', duration: 600000,
    Media: versions ? [{ ...file, title: 'Theatrical' }, { ...file, id: 'm2', title: 'Extended' }] : [file],
    Chapter: Array.from({ length: chapters }, (_, i) => ({ startTimeOffset: i * 10000 })),
  };
  if (episode) Object.assign(item, { parentRatingKey: 'season', grandparentRatingKey: 'show', index: 2, parentIndex: 1 });
  session.server = {
    metadata: async () => item,
    children: async () => [item, { type: 'episode', ratingKey: 'next', parentIndex: 1, index: 3, title: 'Next episode' }],
    url: key => key === '/sub.srt' ? 'data:text/plain,1%0A00:00:00,000%20-->%2000:00:04,000%0ACaption' : key,
    image: () => '',
    timeline: noop,
    searchSubtitles: async () => [],
    downloadSubtitle: async () => {},
  };
  const conversions = [];
  if (embedded) {
    session.server.embeddedTextUrls = () => [];
    session.server.prepareTranscode = async (_, options) => {
      conversions.push(options.subtitleStreamID);
      return { url: '/test.m3u8' };
    };
    session.server.stopTranscode = noop;
  }
  let listener;
  const seeks = [];
  let finishSeek;
  globalThis.webapis = { avplay: {
    open: noop, close: noop, stop: noop, play: noop, pause: noop, setSilentSubtitle: noop,
    setDisplayRect: noop, setDisplayMethod: noop, setListener: value => { listener = value; },
    prepareAsync: ready => ready(),
    seekTo(ms, ready) {
      seeks.push(ms);
      if (holdSeek) finishSeek = ready;
      else ready();
    },
    getCurrentTime: () => 0,
  } };
  const screen = PlayerScreen(item, { subtitleStreamID: subtitles || embedded ? 2 : undefined, quality });
  t.after(() => { screen.destroy(); session.server = null; storage.clear(); });
  screen.onShow();
  await settle();
  assert.equal(byClass(screen, '.player-error').classList.contains('hidden'), true);
  return { screen, get listener() { return listener; }, seeks, conversions, completeSeek: () => finishSeek() };
}

test('More and Down from Play show all available categories and restore their invoking control', async t => {
  const { screen } = await playback(t, { episode: true, chapters: 1, versions: true });
  keys(screen, 'down', 'down');
  assert.equal(heading(screen), 'Options');
  assert.deepEqual(screen.el.querySelectorAll('.opts-row').filter(row => !row.classList.has('hidden')).map(rowLabel),
    ['Audio', 'Subtitles', 'Quality / Version', 'Chapters', 'Episodes', 'Sleep']);
  assert.equal(focused(screen).querySelector('.opts-detail').textContent, 'English Stereo');
  keys(screen, 'down', 'down', 'right');
  assert.equal(heading(screen), 'Quality / Version');
  assert.match(rowLabel(focused(screen)), /^Theatrical/);
  assert.equal(screen.el.querySelectorAll('.opts-row.on').filter(row => !row.classList.has('hidden')).length, 2);
  keys(screen, 'back');
  assert.equal(heading(screen), 'Options');
  assert.equal(rowLabel(focused(screen)), 'Quality / Version');
  keys(screen, 'enter', 'left', 'back');
  assert.equal(optionsOpen(screen), false);
  assert.ok(byClass(screen, '.osd-pp.focus'));
  keys(screen, 'right', 'right', 'right', 'right', 'right', 'right', 'enter');
  assert.equal(heading(screen), 'Options');
  keys(screen, 'back');
  assert.ok(byClass(screen, '.osd-more.focus'));
});

test('direct choices open on the current value and scroll to the last chapter', async t => {
  const { screen, seeks } = await playback(t, { chapters: 12, audio: false });
  keys(screen, 'pause', 'down', 'right', 'right', 'right', 'enter');
  assert.equal(heading(screen), 'Chapters');
  assert.ok(focused(screen).classList.has('on'));
  assert.equal(byClass(screen, '.opts-count').textContent, '1 / 12');
  keys(screen, 'back');
  assert.match(byClass(screen, '.osd-pill.focus').textContent, /^Chapters/);
  keys(screen, 'enter', 'left');
  assert.equal(heading(screen), 'Options');
  assert.equal(rowLabel(focused(screen)), 'Chapters');
  assert.equal(screen.el.querySelectorAll('.opts-label').some(label => label.textContent === 'Audio'), false);
  keys(screen, 'enter', ...Array(12).fill('down'));
  assert.equal(byClass(screen, '.opts-count').textContent, '12 / 12');
  assert.equal(rowLabel(focused(screen)), 'Chapter 12');
  assert.equal(byClass(screen, '.opts-list').style.height, '368px');
  assert.equal(focused(screen).style.transform, 'translateY(310px)');
  keys(screen, 'enter');
  assert.equal(optionsOpen(screen), false);
  await settle();
  assert.deepEqual(seeks, [110000]);
});

test('subtitle timing and search return to their rows, and a playback error dismisses Options', async t => {
  const { screen, listener } = await playback(t, { subtitles: true });
  keys(screen, 'down', 'right', 'right', 'enter');
  assert.equal(heading(screen), 'Subtitles');
  assert.equal(byClass(screen, '.opts-count').textContent, '');
  keys(screen, 'down', 'enter', 'right', 'back');
  assert.equal(subOffset(2), 250);
  assert.match(rowLabel(focused(screen)), /^Timing/);
  assert.equal(focused(screen).classList.has('adjusting'), false);
  keys(screen, 'down', 'enter');
  assert.equal(heading(screen), 'Subtitle language');
  keys(screen, 'back');
  assert.equal(heading(screen), 'Subtitles');
  assert.equal(rowLabel(focused(screen)), 'Search subtitles…');
  let finishSearch;
  t.mock.method(session.server, 'searchSubtitles', () => new Promise(resolve => { finishSearch = resolve; }));
  keys(screen, 'enter', 'enter');
  assert.match(heading(screen), /^Searching for /);
  set('forceDirect', true);
  listener.onerror('test failure');
  finishSearch([{ title: 'Late result' }]);
  await settle();
  assert.equal(optionsOpen(screen), false);
  assert.match(byClass(screen, '.player-error').textContent, /test failure/);
  assert.equal(byClass(screen, '.osd-pill.focus'), undefined);
});

test('a direct seek cancels a pending subtitle read and restarts it once the seek completes', async t => {
  let rejectOld;
  const fetch = t.mock.method(globalThis, 'fetch', () => new Promise((_, reject) => {
    if (!rejectOld) rejectOld = reject;
  }));
  const { screen, seeks, completeSeek } = await playback(t, { subtitles: true, chapters: 2, holdSeek: true });
  assert.equal(fetch.mock.callCount(), 1);
  const oldSignal = fetch.mock.calls[0].arguments[1].signal;
  keys(screen, 'down', 'right', 'right', 'right', 'right', 'enter', 'down', 'enter');
  assert.deepEqual(seeks, [10000]);
  assert.equal(oldSignal.aborted, true);
  rejectOld(new Error('old network failure'));
  await settle();
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(byClass(screen, '.toast').textContent, 'Chapter 2');

  completeSeek();
  await settle();
  assert.equal(fetch.mock.callCount(), 2);
  assert.equal(fetch.mock.calls[1].arguments[1].signal.aborted, false);
});

test('Original renders native subtitles again after an HLS burn fallback', async t => {
  const playbackState = await playback(t, { embedded: true, quality: '1080p-20' });
  const { screen, conversions } = playbackState;
  assert.deepEqual(conversions, [undefined, 2]);
  const text = byClass(screen, '.subs-text');
  playbackState.listener.onsubtitlechange(0, 'Ignored from HLS');
  assert.equal(text.textContent, '');

  keys(screen, 'down', 'right', 'right', 'right', 'enter', 'up');
  assert.equal(rowLabel(focused(screen)), 'Original');
  keys(screen, 'enter');
  await settle();
  assert.equal(byClass(screen, '.osd-play-mode').textContent, 'Direct Play');
  playbackState.listener.onsubtitlechange(0, 'Native dialogue');
  assert.equal(text.textContent, 'Native dialogue');
  assert.deepEqual(conversions, [undefined, 2]);
});
