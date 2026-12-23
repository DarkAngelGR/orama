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
globalThis.requestAnimationFrame = fn => setTimeout(fn, 0);
globalThis.cancelAnimationFrame = id => clearTimeout(id);
const noticeHost = new Element();
globalThis.document = {
  documentElement: new Element(), body: noticeHost, createElement: () => new Element(),
  getElementById: () => noticeHost,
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
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function waitFor(check, ms = 2500) {
  const start = Date.now();
  while (Date.now() - start < ms) {
    if (check()) return;
    await wait(25);
  }
  throw new Error('timed out');
}
const keys = (screen, ...actions) => actions.forEach(action => assert.equal(screen.onKey(action), true));
const byClass = (screen, selector) => screen.el.querySelector(selector);
const heading = screen => byClass(screen, '.opts-heading').textContent;
const focused = screen => byClass(screen, '.opts-row.focus');
const rowLabel = row => row.querySelector('.opts-label').textContent;
const optionsOpen = screen => byClass(screen, '.options-menu').attributes.get('aria-hidden') === 'false';
const visibleLabels = screen => screen.el.querySelectorAll('.opts-row').filter(row => !row.classList.has('hidden')).map(rowLabel);
const noticeText = () => {
  const notice = noticeHost.children[0];
  return notice && notice.classList.has('on') ? notice.textContent : '';
};

async function playback(t, {
  audio = true, subtitles = false, extraSubs = 0, episode = false, chapters = 0, versions = false, holdSeek = false,
  embedded = false, transcode = embedded, dolbyVision = false, quality,
} = {}) {
  const stream = [];
  if (dolbyVision) stream.push({ streamType: 1, DOVIPresent: true, DOVIProfile: 5 });
  if (audio) stream.push({ streamType: 2, id: 1, codec: 'aac', displayTitle: 'English Stereo' });
  if (subtitles) stream.push({ streamType: 3, id: 2, codec: 'srt', displayTitle: 'English', key: '/sub.srt' });
  if (embedded) stream.push({ streamType: 3, id: 2, index: 0, codec: 'srt', displayTitle: 'English' });
  for (let i = 0; i < extraSubs; i++) {
    stream.push({ streamType: 3, id: 10 + i, codec: 'srt', displayTitle: 'Track ' + (i + 1), key: '/extra-' + i + '.srt' });
  }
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
    url: key => (key === '/sub.srt' || key === '/new.srt')
      ? 'data:text/plain,1%0A00:00:00,000%20-->%2000:00:04,000%0ACaption' : key,
    image: () => '',
    timeline: noop,
    invalidate: noop,
    searchSubtitles: async () => [],
    downloadSubtitle: async () => {},
  };
  const conversions = [];
  if (transcode) {
    session.server.embeddedTextUrls = () => [];
    session.server.prepareTranscode = async (_, options) => {
      conversions.push(options.subtitleStreamID);
      return { url: '/test.m3u8' };
    };
    session.server.stopTranscode = noop;
  }
  let listener;
  const seeks = [];
  const opens = [];
  const pauses = [];
  let finishSeek;
  globalThis.webapis = { avplay: {
    open: url => { opens.push(url); }, close: noop, stop: noop,
    play: () => { pauses.push('play'); }, pause: () => { pauses.push('pause'); }, setSilentSubtitle: noop,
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
  return {
    screen, item, stream, file, get listener() { return listener; }, seeks, conversions, opens, pauses,
    completeSeek: () => finishSeek(),
  };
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

test('codec and bitrate stay in Options Playback, not on the OSD line', async t => {
  const { screen } = await playback(t);
  assert.equal(byClass(screen, '.osd-play-mode').textContent, 'Direct Play');
  keys(screen, 'down', 'down', 'down', 'down', 'down', 'down', 'down', 'down', 'right');
  assert.equal(heading(screen), 'Playback');
  assert.match(rowLabel(focused(screen)), /Direct Play/);
  assert.match(focused(screen).querySelector('.opts-detail').textContent, /H\.264|Mbps|AAC/);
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
  assert.equal(rowLabel(focused(screen)), 'English · external');
  assert.equal(byClass(screen, '.opts-count').textContent, '');
  keys(screen, 'down', 'enter', 'right', 'back');
  assert.equal(subOffset(2), 250);
  assert.match(rowLabel(focused(screen)), /^Timing/);
  assert.equal(focused(screen).classList.has('adjusting'), false);
  keys(screen, 'up', 'up', 'up', 'enter');
  assert.equal(heading(screen), 'Subtitle language');
  keys(screen, 'back');
  assert.equal(heading(screen), 'Subtitles');
  assert.equal(rowLabel(focused(screen)), 'Search subtitles…');
  let finishSearch;
  t.mock.method(session.server, 'searchSubtitles', () => new Promise(resolve => { finishSearch = resolve; }));
  keys(screen, 'enter', 'enter');
  assert.match(heading(screen), /^Searching /);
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

function openSubtitles(screen, fromMore) {
  if (fromMore) keys(screen, 'down', 'down', 'down', 'enter');
  else keys(screen, 'down', 'right', 'right', 'enter');
}

function downloadedItem(item, title, codec = 'srt') {
  const file = item.Media[0];
  const next = {
    streamType: 3, id: 9, codec, displayTitle: title, title, languageCode: 'eng', key: '/new.srt',
  };
  return {
    ...item,
    Media: [{ ...file, Part: [{ ...file.Part[0], Stream: file.Part[0].Stream.concat([next]) }] }, ...item.Media.slice(1)],
  };
}

test('subtitle search opens on the current track, keeps Search first, and works from More', async t => {
  const { screen } = await playback(t, { subtitles: true, extraSubs: 10 });
  openSubtitles(screen, false);
  assert.equal(heading(screen), 'Subtitles');
  assert.equal(rowLabel(focused(screen)), 'English · external');
  assert.equal(focused(screen).classList.has('on'), true);
  assert.equal(visibleLabels(screen)[0], 'Search subtitles…');
  assert.equal(byClass(screen, '.opts-count').textContent, '3 / 14');
  keys(screen, 'pause');
  assert.equal(screen.el.classList.contains('paused'), true);
  assert.equal(optionsOpen(screen), true);
  keys(screen, 'play');
  assert.equal(screen.el.classList.contains('paused'), false);
  keys(screen, 'back', 'right', 'right', 'enter');
  assert.equal(heading(screen), 'Options');
  keys(screen, 'down', 'enter');
  assert.equal(heading(screen), 'Subtitles');
  assert.equal(rowLabel(focused(screen)), 'English · external');
});

test('search results can change language, retry, and step back without dropping the pick', async t => {
  const { screen } = await playback(t, { subtitles: true });
  const searches = [];
  t.mock.method(session.server, 'searchSubtitles', async (_, code) => {
    searches.push(code);
    if (code === 'en' && searches.filter(c => c === 'en').length === 1) return [];
    return [
      { title: 'First hit', providerTitle: 'OpenSubtitles', language: code === 'el' ? 'ell' : 'eng' },
      { title: 'Second hit', providerTitle: 'OpenSubtitles', language: code === 'el' ? 'ell' : 'eng' },
    ];
  });
  openSubtitles(screen, false);
  keys(screen, 'up', 'up', 'enter');
  assert.equal(heading(screen), 'Subtitle language');
  assert.equal(rowLabel(focused(screen)), 'English');
  keys(screen, 'enter');
  await waitFor(() => heading(screen) === 'No English subtitles found');
  assert.deepEqual(visibleLabels(screen), ['Try again', 'Change language']);
  keys(screen, 'enter');
  await waitFor(() => heading(screen) === 'English subtitles');
  assert.equal(visibleLabels(screen)[0], 'Change language');
  keys(screen, 'down', 'down');
  assert.equal(rowLabel(focused(screen)), 'Second hit');
  assert.equal(focused(screen).querySelector('.opts-detail').textContent, 'OpenSubtitles');
  assert.equal(focused(screen).classList.has('on'), false);
  keys(screen, 'back');
  assert.equal(heading(screen), 'Subtitle language');
  assert.equal(rowLabel(focused(screen)), 'English');
  keys(screen, 'down');
  assert.equal(rowLabel(focused(screen)), 'Greek');
  keys(screen, 'enter');
  await waitFor(() => heading(screen) === 'Greek subtitles');
  keys(screen, 'up', 'enter');
  assert.equal(heading(screen), 'Subtitle language');
  keys(screen, 'back');
  assert.equal(rowLabel(focused(screen)), 'Search subtitles…');
});

test('canceled searches and downloads cannot replace a newer result or its subtitle', async t => {
  const { screen, item, opens } = await playback(t, { subtitles: true });
  let finishSearch;
  let downloadSignal;
  const downloads = [];
  t.mock.method(session.server, 'searchSubtitles', () => new Promise(resolve => { finishSearch = resolve; }));
  t.mock.method(session.server, 'downloadSubtitle', (_, hit, { signal }) => {
    downloads.push(hit.key);
    if (hit.key === 'second') return Promise.resolve();
    downloadSignal = signal;
    return new Promise((_, reject) => signal.addEventListener('abort', () => {
      const err = new Error('aborted');
      err.name = 'AbortError';
      reject(err);
    }));
  });
  openSubtitles(screen, false);
  keys(screen, 'up', 'up', 'enter', 'enter');
  assert.match(heading(screen), /^Searching /);
  keys(screen, 'back');
  assert.equal(heading(screen), 'Subtitle language');
  finishSearch([{ title: 'Stale hit', language: 'eng' }]);
  await settle();
  assert.equal(heading(screen), 'Subtitle language');

  t.mock.method(session.server, 'searchSubtitles', async () => ([
    { key: 'first', title: 'First hit', providerTitle: 'OpenSubtitles', language: 'eng' },
    { key: 'second', title: 'Second hit', providerTitle: 'OpenSubtitles', language: 'eng' },
  ]));
  keys(screen, 'enter');
  await waitFor(() => heading(screen) === 'English subtitles');
  keys(screen, 'enter');
  await waitFor(() => downloadSignal && /^Downloading /.test(heading(screen)));
  keys(screen, 'enter');
  assert.equal(downloadSignal.aborted, true);
  assert.equal(heading(screen), 'English subtitles');
  assert.equal(rowLabel(focused(screen)), 'Best match');

  // The canceled request still wrote on the server. It is the only new track
  // when the second request polls for the first time.
  let polls = 0;
  session.server.metadata = async () => {
    if (!downloads.includes('second')) return item;
    polls++;
    return downloadedItem(item, 'Second hit');
  };
  t.mock.timers.enable({ apis: ['setTimeout'] });
  keys(screen, 'down', 'enter');
  await settle();
  t.mock.timers.tick(800);
  await settle();
  assert.equal(polls, 1);
  assert.match(heading(screen), /^Downloading /);
  for (let i = 0; i < 7; i++) {
    t.mock.timers.tick(1500);
    await settle();
  }
  t.mock.timers.reset();
  assert.equal(heading(screen), 'Subtitles');
  assert.match(rowLabel(focused(screen)), /^Second hit/);
  assert.match(rowLabel(screen.el.querySelector('.opts-row.on')), /^English/);
  t.mock.method(globalThis, 'fetch', async () => ({
    ok: true,
    text: async () => '1\n00:00:00,000 --> 00:00:04,000\nChosen cue',
    headers: { get: () => 'text/plain' },
  }));
  keys(screen, 'enter');
  assert.match(byClass(screen, '.osd-pill.focus').textContent, /^Subtitles/);
  await waitFor(() => byClass(screen, '.subs-text').textContent === 'Chosen cue');
  assert.deepEqual(downloads, ['first', 'second']);
  assert.equal(opens.length, 1);
});

test('a failed download returns to the same result, and success keeps one video with new cues', async t => {
  const { screen, item, opens } = await playback(t, { subtitles: true, versions: true });
  let downloads = 0;
  t.mock.method(session.server, 'searchSubtitles', async () => ([
    { key: 'live', title: 'Live hit', providerTitle: 'OpenSubtitles', language: 'eng' },
  ]));
  t.mock.method(session.server, 'downloadSubtitle', async () => {
    downloads += 1;
    if (downloads === 1) {
      const err = new Error('nope');
      err.status = 500;
      throw err;
    }
  });
  t.mock.method(globalThis, 'fetch', async () => ({
    ok: true,
    text: async () => '1\n00:00:00,000 --> 00:00:04,000\nDownloaded cue',
    headers: { get: () => 'text/plain' },
  }));
  openSubtitles(screen, false);
  keys(screen, 'up', 'up', 'enter', 'enter');
  await waitFor(() => heading(screen) === 'English subtitles');
  keys(screen, 'down', 'enter');
  await waitFor(() => heading(screen) === 'English subtitles' && downloads === 1);
  assert.equal(rowLabel(focused(screen)), 'Best match');
  let downloaded = false;
  let failedPoll = false;
  t.mock.method(session.server, 'downloadSubtitle', async () => { downloaded = true; });
  session.server.metadata = async () => {
    if (!downloaded) return item;
    if (!failedPoll) {
      failedPoll = true;
      throw new Error('temporary metadata failure');
    }
    const updated = downloadedItem(item, 'Live hit');
    return { ...updated, Media: updated.Media.slice().reverse() };
  };
  keys(screen, 'enter');
  await waitFor(() => byClass(screen, '.subs-text') && byClass(screen, '.subs-text').textContent === 'Downloaded cue', 4500);
  assert.equal(optionsOpen(screen), false);
  assert.equal(opens.length, 1);
  assert.match(byClass(screen, '.osd-pill.focus').textContent, /^Subtitles/);
  assert.equal(byClass(screen, '.osd-play-mode').textContent, 'Direct Play');
  keys(screen, 'right', 'enter');
  assert.match(rowLabel(focused(screen)), /^Theatrical/);
});

test('a metadata 404 keeps an accepted download separate from a later result', async t => {
  const { screen, item } = await playback(t, { subtitles: true, extraSubs: 10 });
  let downloaded;
  session.server.searchSubtitles = async () => [
    { key: 'first', title: 'First hit', language: 'eng' },
    { key: 'second', title: 'Second hit', language: 'eng' },
  ];
  session.server.downloadSubtitle = async (_, hit) => { downloaded = hit.key; };
  session.server.metadata = async () => {
    if (downloaded === 'first') throw Object.assign(new Error('metadata missing'), { status: 404 });
    return downloaded === 'second' ? downloadedItem(item, 'Second hit') : item;
  };
  openSubtitles(screen, false);
  keys(screen, 'up', 'up', 'enter', 'enter');
  await settle();
  assert.equal(heading(screen), 'English subtitles');
  t.mock.timers.enable({ apis: ['setTimeout'] });
  try {
    keys(screen, 'enter');
    await settle();
    t.mock.timers.tick(800);
    await settle();
    t.mock.timers.tick(1500);
    await settle();
    assert.equal(heading(screen), 'English subtitles');
    keys(screen, 'down', 'enter');
    await settle();
    t.mock.timers.tick(800);
    await settle();
    assert.match(heading(screen), /^Downloading /);
    for (let i = 0; i < 7; i++) {
      t.mock.timers.tick(1500);
      await settle();
    }
    assert.equal(heading(screen), 'Subtitles');
    assert.match(rowLabel(focused(screen)), /^Second hit/);
    assert.equal(focused(screen).classList.has('on'), false);
  } finally {
    t.mock.timers.reset();
  }
});

test('a late error from the outgoing stream cannot interrupt paused subtitle conversion', async t => {
  const playbackState = await playback(t, { transcode: true });
  const { screen, item, opens, conversions, pauses } = playbackState;
  let downloaded = false;
  session.server.searchSubtitles = async () => [{ key: 'picture', title: 'Picture track', language: 'eng' }];
  session.server.downloadSubtitle = async () => { downloaded = true; };
  session.server.metadata = async () => downloaded ? downloadedItem(item, 'Picture track', 'pgs') : item;
  const prepare = session.server.prepareTranscode;
  let release;
  session.server.prepareTranscode = async (...args) => {
    await new Promise(resolve => { release = resolve; });
    return prepare(...args);
  };
  openSubtitles(screen, false);
  keys(screen, 'up', 'up', 'enter', 'enter');
  await waitFor(() => heading(screen) === 'English subtitles');
  keys(screen, 'pause', 'enter');
  await waitFor(() => release);
  playbackState.listener.onerror('outgoing stream closed');
  assert.equal(byClass(screen, '.player-error').classList.contains('hidden'), true);
  assert.equal(opens.length, 1);
  assert.doesNotMatch(noticeText(), /subtitles added/);
  release();
  await waitFor(() => opens.length === 2 && screen.el.classList.contains('paused'));
  assert.deepEqual(conversions, [9]);
  assert.deepEqual(pauses, ['play', 'pause', 'play', 'pause']);
});

test('a failed subtitle conversion keeps pause through Dolby Vision fallback', async t => {
  const playbackState = await playback(t, { transcode: true, dolbyVision: true });
  const { screen, item, opens, pauses } = playbackState;
  let downloaded = false;
  session.server.searchSubtitles = async () => [{ key: 'picture', title: 'Picture track', language: 'eng' }];
  session.server.downloadSubtitle = async () => { downloaded = true; };
  session.server.metadata = async () => downloaded ? downloadedItem(item, 'Picture track', 'pgs') : item;
  let completeFallback;
  webapis.avplay.prepareAsync = ready => {
    if (opens.length === 2) {
      playbackState.listener.onerror('Dolby Vision conversion failed');
      return;
    }
    completeFallback = ready;
  };
  openSubtitles(screen, false);
  keys(screen, 'up', 'up', 'enter', 'enter');
  await waitFor(() => heading(screen) === 'English subtitles');
  keys(screen, 'pause', 'enter');
  await waitFor(() => completeFallback);
  assert.doesNotMatch(noticeText(), /subtitles added/);
  completeFallback();
  await waitFor(() => opens.length === 3 && screen.el.classList.contains('paused') && /subtitles added/.test(noticeText()));
  assert.match(byClass(screen, '.osd-play-mode').textContent, /^Direct Play/);
  assert.deepEqual(pauses, ['play', 'pause', 'play', 'pause']);
});
