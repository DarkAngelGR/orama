// Home, library and a title page, against tools/mock-jellyfin.mjs.
//
//   node tools/screenshots.mjs            compare with tools/screens-baseline
//   node tools/screenshots.mjs --update   write those pictures instead
//   ORAMA_APP=build/app-webos node tools/screenshots.mjs   check a bundled build
//
// Playwright is not a dependency of this repo. Install it somewhere else and
// point PLAYWRIGHT_MODULE at its index.js (the CI workflow does this on Ubuntu).
// Baselines from Windows will not match: the poster font and the WebGL backdrop differ.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodePng, compareRgba, encodePng } from './pngdiff.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASELINE = path.join(ROOT, 'tools', 'screens-baseline');
const DIFF = path.join(ROOT, 'tools', 'screens-diff');
const SHOTS = [
  '1-home', '1b-home-open-page', '2-home-next-row', '3-home-bar', '4-library',
  '5-library-last-column', '6-detail', '7-detail-card', '8-show-episodes',
];
const TOL = 24;
const MAX_FRACTION = 0.005;
const HELP = [
  'Playwright is not installed in this repo. From an empty directory:',
  '  npm init -y && npm install --no-save playwright@1.49.1 && npx playwright install chromium',
  '  PLAYWRIGHT_MODULE=/that/dir/node_modules/playwright/index.js node tools/screenshots.mjs',
].join('\n');

function startMock() {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(ROOT, 'tools', 'mock-jellyfin.mjs'), path.resolve(ROOT, process.env.ORAMA_APP || 'app')], {
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    let buf = '';
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill();
      reject(new Error('mock Jellyfin did not start'));
    }, 10000);
    child.stdout.on('data', d => {
      buf += d;
      const m = /MOCK (http:\/\/127\.0\.0\.1:\d+)/.exec(buf);
      if (!m || settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ child, base: m[1] });
    });
    child.on('exit', code => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new Error('mock Jellyfin exited ' + code));
    });
  });
}

function loadPlaywright() {
  const spec = process.env.PLAYWRIGHT_MODULE;
  if (!spec) throw new Error(HELP);
  try {
    return createRequire(import.meta.url)(spec);
  } catch (e) {
    throw new Error(HELP + '\n\n' + (e && e.message));
  }
}

async function press(page, key) {
  await page.keyboard.press(key);
  // input.js applies a key on the next frame, and a second press before that replaces it.
  await page.evaluate(() => new Promise(resolve => {
    requestAnimationFrame(() => requestAnimationFrame(resolve));
  }));
}

// Check focus after the track has settled, including the edges of its clip.
async function assertRingFits(page, ringSel, clipSel) {
  const message = await page.evaluate(({ ringSel, clipSel }) => {
    const ring = document.querySelector(ringSel);
    const clip = ring && ring.closest(clipSel);
    if (!ring || !clip) return 'focus ring missing';
    for (let el = ring; el; el = el.parentElement) {
      for (const anim of el.getAnimations()) {
        try { anim.finish(); } catch (e) { /* an infinite animation has no end */ }
      }
    }
    if (getComputedStyle(ring).opacity === '0') return 'focus is invisible: ' + ringSel;
    const r = ring.getBoundingClientRect();
    const c = clip.getBoundingClientRect();
    const boxes = [
      ['clip', c],
      ['viewport', { top: 0, left: 0, right: 1920, bottom: 1080 }],
    ];
    const slack = 1;
    for (const [name, box] of boxes) {
      const edges = [
        ['top', r.top, box.top, r.top < box.top - slack],
        ['left', r.left, box.left, r.left < box.left - slack],
        ['bottom', r.bottom, box.bottom, r.bottom > box.bottom + slack],
        ['right', r.right, box.right, r.right > box.right + slack],
      ];
      for (const [edge, got, limit, bad] of edges) {
        if (!bad) continue;
        const cmp = edge === 'top' || edge === 'left' ? '<' : '>';
        return 'focus ring clipped: ring ' + edge + ' ' + Math.round(got) + ' ' + cmp + ' ' + name + ' ' + edge + ' ' + Math.round(limit);
      }
    }
    return '';
  }, { ringSel, clipSel });
  if (message) throw new Error(message);
}

async function saveFailure(page, err) {
  mkdirSync(DIFF, { recursive: true });
  try {
    await page.screenshot({ path: path.join(DIFF, 'failure.png'), animations: 'disabled', caret: 'hide' });
  } catch (e) { /* page may already be gone */ }
  let text = '';
  try { text = await page.evaluate(() => (document.body && document.body.innerText || '').slice(0, 2000)); }
  catch (e) { /* same */ }
  writeFileSync(path.join(DIFF, 'failure.txt'), String(err && err.stack || err) + '\n\n' + text);
}

async function shoot(page, base) {
  const shots = new Map();
  const pressKey = key => press(page, key);
  const home = '.screen.home:not(.hidden)';
  const lib = '.screen.library:not(.hidden)';
  const detail = '.screen.detail:not(.hidden)';
  async function capture(name, screen, focus, clip) {
    await page.waitForSelector(screen + ' ' + focus);
    await page.waitForFunction(sel => {
      const root = document.querySelector(sel);
      return root && [...root.querySelectorAll('.tile-img[src], .hero-img.on, .ep-img[src]')]
        .every(i => i.complete && i.naturalWidth > 0);
    }, screen);
    await page.evaluate(() => document.fonts.ready);
    await assertRingFits(page, screen + ' ' + focus, clip || '.screen');
    shots.set(name, await page.screenshot({ animations: 'disabled', caret: 'hide', scale: 'css' }));
  }
  async function homeShot(mode, name, hint) {
    await page.goto(base + '/seed?' + mode);
    await page.waitForURL(/\/index\.html$/);
    await page.waitForFunction(() => !document.getElementById('splash'));
    await page.waitForSelector(home + ' .hero-img.on');
    await page.waitForFunction(expected => {
      const first = document.querySelector('.home .row');
      return first && first.querySelector('.row-title').textContent === 'Continue Watching'
        && first.querySelector('.hot .tile-cap')?.textContent === 'Night Harbor'
        && document.querySelector('.home-hint').textContent.startsWith(expected);
    }, hint);
    await capture(name, home, '.row.active .ring.on', '.row-clip');
  }
  // Start the app before the fixture writes any account data. A seeded account
  // with no saved preference would exercise the upgrade path instead.
  await page.goto(base + '/index.html');
  await page.waitForFunction(() => localStorage.getItem('ss.cwResumeDefault') === 'true');
  await homeShot('fresh', '1-home', 'OK Resume');
  await homeShot('page', '1b-home-open-page', 'OK Open page');
  const firstArt = await page.locator(home + ' .hero-img.on').getAttribute('src');
  await pressKey('ArrowDown');
  await page.waitForFunction(src => document.querySelectorAll('.home .row')[1]?.classList.contains('active')
    && document.querySelector('.home .hero-img.on')?.getAttribute('src') !== src, firstArt);
  await capture('2-home-next-row', home, '.row.active .ring.on', '.row-clip');
  await pressKey('ArrowUp');
  await pressKey('ArrowUp');
  await page.waitForFunction(src => document.querySelector('.home .hero-img.on')?.getAttribute('src') === src, firstArt);
  await capture('3-home-bar', home, '.topbar-tab.cur.focus');
  await pressKey('ArrowRight');
  await pressKey('Enter');
  await page.waitForSelector(home + ' .choice-picker .tracks-opt.focus');
  await pressKey('Enter');
  await page.waitForSelector(lib + ' .tile.hot .tile-img[src]');
  await page.waitForSelector(lib + ' .lib-jump:not(.hidden)');
  await capture('4-library', lib, '.grid .ring.on', '.grid');
  for (let i = 0; i < 6; i++) await pressKey('ArrowRight');
  await capture('5-library-last-column', lib, '.grid .ring.on', '.grid');
  const box = await page.locator(lib + ' .grid .ring.on').boundingBox();
  if (box.x < 1500) throw new Error('Last library column did not receive focus');
  // Open a movie from the grid so OK always opens Detail.
  await pressKey('Enter');
  await page.waitForSelector(detail + ' .hero-img.on');
  await page.waitForSelector(detail + ' .play-card-row.can');
  // Title art is full-bleed; Home's aperture rule must not win over it.
  const bleed = await page.locator(detail + ' .detail-art').boundingBox();
  if (bleed.x !== 0 || bleed.width !== 1920) throw new Error('Title art is not full-bleed');
  await capture('6-detail', detail, '.detail-buttons .primary.focus');
  const actions = await page.locator(detail + ' .detail-buttons .btn').count();
  for (let i = 0; i < actions; i++) await pressKey('ArrowRight');
  await capture('7-detail-card', detail, '.play-card-row.can.focus', '.play-card');
  if (!await page.locator(detail + ' .play-card-row.can').first().evaluate(el => el.classList.contains('focus'))) {
    throw new Error('Right did not reach the first actionable playback choice');
  }
  // The baseline fixture disables motion. Enable it briefly to verify that
  // releasing a repeated direction in Cast cannot animate the whole page.
  await pressKey('ArrowLeft');
  await pressKey('ArrowDown');
  await page.waitForSelector(detail + ' .row-person.active');
  await page.evaluate(() => document.documentElement.classList.remove('no-motion'));
  const detailScreen = page.locator(detail);
  await detailScreen.evaluate(async el => {
    el.getAnimations().forEach(animation => animation.finish());
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    el.addEventListener('animationstart', event => {
      if (event.target === el) el.dataset.entryReplayed = 'true';
    });
  });
  const firstActor = await page.locator(detail + ' .row-person .tile.hot .tile-cap').textContent();
  await page.keyboard.down('ArrowRight');
  await page.keyboard.down('ArrowRight');
  await page.waitForFunction(() => document.documentElement.classList.contains('fast'));
  await page.waitForFunction(first => document.querySelector('.detail .row-person .tile.hot .tile-cap')?.textContent !== first, firstActor);
  const castLag = await detailScreen.locator('.row-person .row-track').evaluate(track => {
    const shown = new DOMMatrix(getComputedStyle(track).transform).m41;
    const target = new DOMMatrix(track.style.transform).m41;
    return Math.abs(shown - target);
  });
  if (castLag > 1) throw new Error('The Cast row trails focus by ' + Math.round(castLag) + ' pixels during a held direction');
  await page.keyboard.up('ArrowRight');
  await page.waitForFunction(() => !document.documentElement.classList.contains('fast'));
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  if (await detailScreen.getAttribute('data-entry-replayed')) {
    throw new Error('Releasing a directional key replayed the title page entrance');
  }
  await page.evaluate(() => document.documentElement.classList.add('no-motion'));
  await pressKey('Escape');
  await page.waitForSelector(lib + ' .grid .ring.on');
  await pressKey('ArrowUp');
  await pressKey('ArrowUp');
  await page.waitForSelector(lib + ' .topbar-tab.cur.focus');
  await pressKey('Enter');
  await page.waitForSelector(lib + ' .choice-picker .tracks-opt.focus');
  await pressKey('ArrowDown');
  await pressKey('Enter');
  await page.waitForFunction(() => document.querySelector('.library:not(.hidden) .lib-title')?.textContent === 'Shows');
  await page.waitForSelector(lib + ' .tile.hot .tile-img[src]');
  await pressKey('Enter');
  await page.waitForSelector(detail + ' .hero-img.on');
  await page.waitForSelector(detail + ' .ep-card:not(.hidden) .ep-title');
  await page.waitForSelector(detail + ' .play-card-row.can');
  await assertRingFits(page, detail + ' .detail-buttons .primary.focus', '.screen');
  await pressKey('ArrowDown');
  if (await page.locator(detail + ' .ep-season.focus').count()) await pressKey('ArrowRight');
  await capture('8-show-episodes', detail, '.ep-ring.on', '.ep-list');

  // The source build can delay the player's first import by its known path.
  // Canceled autoplay should still fill the title's playback card.
  if (existsSync(path.resolve(ROOT, process.env.ORAMA_APP || 'app', 'js/screens/player.js'))) {
    await pressKey('Escape');
    await page.waitForSelector(lib + ' .grid .ring.on');
    let episodeRequests = 0;
    const countMetadata = request => {
      if (/\/Users\/[^/]+\/Items\/es\d+s\d+e\d+$/.test(new URL(request.url()).pathname)) episodeRequests++;
    };
    page.on('request', countMetadata);
    let resumePlayer;
    const playerGate = new Promise(resolve => { resumePlayer = resolve; });
    await page.route('**/js/screens/player.js', async route => {
      await playerGate;
      await route.continue();
    });
    try {
      const playerRequest = page.waitForRequest('**/js/screens/player.js');
      await pressKey('Space');
      await playerRequest;
      await page.waitForSelector(detail + ' .detail-buttons .primary.focus');
      await pressKey('Escape');
      if (episodeRequests) throw new Error('Autoplay fetched episode options before playback');
      resumePlayer();
      await page.waitForSelector(detail + ' .play-card-row.can');
      if (await page.locator('.screen.player').count()) throw new Error('Canceled autoplay opened the player');
    } finally {
      page.off('request', countMetadata);
      resumePlayer();
    }
  }
  return shots;
}

function tooDifferent(result) {
  return result.size || (result.total > 0 && result.bad / result.total > MAX_FRACTION);
}

async function main() {
  const update = process.argv.includes('--update');
  let mock = null;
  let browser = null;
  let page = null;
  try {
    mock = await startMock();
    const pw = loadPlaywright();
    const chromium = pw.chromium || (pw.default && pw.default.chromium);
    if (!chromium) throw new Error(HELP);
    browser = await chromium.launch({
      args: ['--font-render-hinting=none', '--disable-font-subpixel-positioning', '--disable-lcd-text', '--force-color-profile=srgb'],
    });
    const context = await browser.newContext({
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 1,
      timezoneId: 'UTC',
      reducedMotion: 'reduce',
    });
    page = await context.newPage();
    page.setDefaultTimeout(20000);
    const base = mock.base;
    await page.route('**/*', route => {
      if (route.request().url().startsWith(base)) return route.continue();
      return route.abort();
    });
    await page.clock.setFixedTime(new Date('2026-03-15T20:45:00Z'));
    const shots = await shoot(page, base);
    if (update) {
      mkdirSync(BASELINE, { recursive: true });
      for (const name of SHOTS) writeFileSync(path.join(BASELINE, name + '.png'), shots.get(name));
      console.log('Wrote ' + SHOTS.length + ' baselines to tools/screens-baseline');
      return;
    }
    const present = existsSync(BASELINE) ? readdirSync(BASELINE).filter(n => n.endsWith('.png')) : [];
    if (!present.length) {
      console.error('No baselines in tools/screens-baseline. Run the CI workflow with "update baselines", or on Linux: node tools/screenshots.mjs --update');
      process.exitCode = 1;
      return;
    }
    let failed = 0;
    for (const name of SHOTS) {
      const file = path.join(BASELINE, name + '.png');
      if (!existsSync(file)) {
        failed++;
        console.error(name + ': missing baseline');
        continue;
      }
      const result = compareRgba(decodePng(readFileSync(file)), decodePng(shots.get(name)), TOL);
      if (!tooDifferent(result)) {
        console.log(name + ' ok');
        continue;
      }
      failed++;
      mkdirSync(DIFF, { recursive: true });
      writeFileSync(path.join(DIFF, name + '.actual.png'), shots.get(name));
      if (result.diff) writeFileSync(path.join(DIFF, name + '.diff.png'), encodePng(result.width, result.height, result.diff));
      const why = result.size
        ? 'size differs from ' + result.width + 'x' + result.height
        : result.bad + '/' + result.total + ' pixels differ';
      console.error(name + ': ' + why);
    }
    if (failed) {
      console.error(failed + ' screenshot(s) differ. Diffs are in tools/screens-diff');
      process.exitCode = 1;
    }
  } catch (e) {
    if (page) await saveFailure(page, e);
    console.error(e && e.stack || e);
    process.exitCode = 1;
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (mock) mock.child.kill();
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) main();
