import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { pathToFileURL } from 'node:url';

const root = mkdtempSync(join(tmpdir(), 'orama-beta-test-'));
const build = join(root, 'build');
const src = new URL('../', import.meta.url);
const read = p => readFileSync(join(root, p), 'utf8');
const betaJs = path => import(pathToFileURL(join(build, 'app-beta/js', path)));
const version = readFileSync(new URL('app/config.xml', src), 'utf8').match(/<widget[^>]* version="([^"]+)"/)[1];

function deploy(...args) {
  const result = spawnSync('bash', ['scripts/deploy.sh', '--build-only', ...args], {
    cwd: root,
    env: { ...process.env, PATH: join(root, 'bin') + ':' + process.env.PATH },
    encoding: 'utf8',
  });
  assert.ifError(result.error);
  return result;
}

function buildDev(...args) {
  const result = deploy('--dev', ...args);
  assert.equal(result.status, 0, result.stdout + result.stderr);
}

before(() => {
  cpSync(new URL('app', src), join(root, 'app'), { recursive: true });
  mkdirSync(join(root, 'scripts'));
  cpSync(new URL('scripts/deploy.sh', src), join(root, 'scripts/deploy.sh'));
  mkdirSync(join(root, 'assets/brand'), { recursive: true });
  cpSync(new URL('assets/brand/icon-orama-beta.png', src), join(root, 'assets/brand/icon-orama-beta.png'));
  mkdirSync(build);
  mkdirSync(join(root, 'bin'));
  // Model only ares-package's output contract. Keep node --test offline.
  writeFileSync(join(root, 'bin/npx'), `#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const [cmd, , input, out, dir] = process.argv.slice(5);
if (cmd !== 'ares-package' || out !== '-o') process.exit(1);
const json = fs.readFileSync(path.join(input, 'appinfo.json'), 'utf8');
const { id, version } = JSON.parse(json);
fs.writeFileSync(path.join(dir, id + '_' + version + '_all.ipk'), json);
`, { mode: 0o755 });
  buildDev('--beta');
});
after(() => rmSync(root, { force: true, recursive: true }));

test('unknown build flags are rejected before creating a stable app', () => {
  const result = deploy('--betaa');
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Unknown option: --betaa/);
  assert.equal(existsSync(join(build, 'app')), false);
});

test('Tizen Beta builds without .env and has its own manifest, icon, and title', async () => {
  const manifest = read('build/app-beta/config.xml');
  assert.match(manifest, /<widget [^>]*id="https:\/\/github\.com\/DarkAngelGR\/orama\/beta"/);
  assert.match(manifest, /id="OramaBeta1\.OramaBeta" package="OramaBeta1"/);
  assert.match(manifest, /<name>Orama Beta<\/name>/);
  assert.match(manifest, /<icon src="icon-orama-beta\.png"/);
  assert.match(read('build/app-beta/index.html'), /<title>Orama Beta<\/title>/);
  assert.deepEqual(readFileSync(join(build, 'app-beta/icon-orama-beta.png')),
    readFileSync(join(root, 'assets/brand/icon-orama-beta.png')));
  assert.equal(existsSync(join(build, 'app-beta/appinfo.json')), false);
  assert.equal(existsSync(join(build, 'app')), false);
  const config = await betaJs('config.js');
  assert.equal(config.BETA, true);
  assert.equal(config.DEV, true);
  assert.equal(config.VERSION, version);
});

test('plain module preload follows startup imports without loading lazy screens', () => {
  const html = read('build/app-beta/index.html');
  const preloads = [...html.matchAll(/rel="modulepreload" href="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(preloads.filter(p => p.startsWith('js/screens/')).sort(), [
    'js/screens/home.js', 'js/screens/login.js',
  ]);
  assert.ok(preloads.includes('js/main.js'));
  assert.ok(preloads.includes('js/plex/jellyfin.js'));
  assert.ok(!preloads.includes('js/platform/player.js'));
  assert.equal(new Set(preloads).size, preloads.length);
  assert.ok(preloads.every(p => existsSync(join(build, 'app-beta', p))));
});

test('webOS packages the new manifest and keeps the other edition and older packages', () => {
  const stable = 'build/Orama-' + version + '.ipk';
  const beta = 'build/Orama-Beta-' + version + '.ipk';
  writeFileSync(join(root, stable), 'previous stable build');
  writeFileSync(join(build, 'previous.ipk'), 'older version');
  buildDev('--webos', '--beta');
  const manifest = JSON.parse(read('build/app-webos-beta/appinfo.json'));
  assert.equal(manifest.id, 'com.darkangelgr.orama.beta');
  assert.equal(manifest.version, version);
  assert.equal(manifest.title, 'Orama Beta');
  assert.equal(manifest.icon, 'icon-orama-beta.png');
  assert.equal(manifest.largeIcon, manifest.icon);
  assert.equal(existsSync(join(build, 'app-webos-beta/config.xml')), false);
  assert.doesNotMatch(read('build/app-webos-beta/index.html'), /webapis\.js/);
  assert.equal(read(stable), 'previous stable build');
  const packagedBeta = read(beta);
  assert.deepEqual(JSON.parse(packagedBeta), manifest);
  buildDev('--webos');
  assert.equal(JSON.parse(read(stable)).id, 'com.darkangelgr.orama');
  assert.equal(read(beta), packagedBeta);
  assert.equal(read('build/previous.ipk'), 'older version');
});

test('Beta has independent storage, migration, and media-server identity', async () => {
  const storage = new Map([
    ['ss.clientId', '"stable-device"'],
    ['ss.cwOpens', '"page"'],
  ]);
  globalThis.window = {};
  globalThis.Storage = class {};
  globalThis.localStorage = {
    get length() { return storage.size; },
    key: i => [...storage.keys()][i] ?? null,
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: key => storage.delete(key),
  };
  const { identity } = await betaJs('plex/client.js');
  const { jfRequest } = await betaJs('plex/jellyfin.js');
  const store = await betaJs('util/store.js');
  const plex = identity();
  assert.equal(plex['X-Plex-Product'], 'Orama Beta');
  const deviceId = plex['X-Plex-Client-Identifier'];
  assert.notEqual(deviceId, 'stable-device');
  assert.equal(store.get('clientId'), deviceId);
  assert.equal(storage.get('orama-beta.clientId'), JSON.stringify(deviceId));
  assert.equal(storage.get('ss.clientId'), '"stable-device"');
  assert.equal(store.get('cwOpens'), 'play');
  assert.equal(storage.get('ss.cwOpens'), '"page"');
  globalThis.fetch = async (url, opts) => {
    assert.match(opts.headers.Authorization, /MediaBrowser Client="Orama Beta"/);
    assert.match(opts.headers['X-Emby-Authorization'], /Client="Orama Beta"/);
    assert.ok(opts.headers.Authorization.includes('DeviceId="' + deviceId + '"'));
    assert.equal(opts.redirect, 'error');
    return new Response('{}');
  };
  await jfRequest('http://jellyfin.test', '/System/Info/Public');
});

test('Beta blocks stable app updates and retains other Orama Server requests', async () => {
  const { session } = await betaJs('session.js');
  const watchlist = await betaJs('plex/watchlist.js');
  const updates = await betaJs('plex/updates.js');
  session.server = { uri: 'http://192.168.1.10:32400' };
  const calls = [];
  globalThis.fetch = async url => {
    calls.push(url);
    return new Response(JSON.stringify({ product: 'watchlist-sync' }));
  };
  updates.setManualUrl('192.168.1.10:8790');
  assert.equal(updates.baseUrl(), '');
  assert.equal(updates.shouldNotify('9.9.9'), false);
  for (const call of [updates.latest, updates.githubLatest, updates.installerStatus,
    updates.installerCheck, updates.startInstall]) {
    await assert.rejects(call());
  }
  assert.deepEqual(calls, []);
  await watchlist.info();
  assert.deepEqual(calls, ['http://192.168.1.10:8789/api/tv']);
});
