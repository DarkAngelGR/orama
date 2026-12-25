// Settings › Updates: the running version, the newest release, and installing
// it through Orama Server (or the older standalone installer) on your server.
import { h, toggleClass, setText } from '../util/dom.js';
import { useAmbience } from '../ui/backdrop.js';
import { mountCrumb } from '../ui/rail.js';
import * as router from '../router.js';
import * as updates from '../plex/updates.js';
import { APP_NAME, BETA, VERSION } from '../config.js';
import { PromptScreen } from './prompt.js';
import { isWebOS } from '../platform/tizen.js';
import { friendlyNetError } from '../util/format.js';

export function UpdatesScreen() {
  const el = h('div', 'screen settings');
  const ambience = useAmbience();
  const crumb = mountCrumb(el);
  h('h1', 'sub-title', el).textContent = 'Updates';
  const clip = h('div', 'sub-clip', el);
  const list = h('div', 'settings-track', clip);
  const notes = h('div', 'sub-help updates-notes', el);

  let index = 0;
  let items = [];
  let generation = 0;
  let poll = 0;
  let status = 'Checking…';
  let latest = null;       // { version, notes }
  let installer = null;    // installer status, when reachable
  let installerError = '';

  async function check(ask) {
    const gen = ++generation;
    clearInterval(poll);
    status = 'Checking…';
    build();
    if (isWebOS()) {
      latest = null;
      try {
        latest = await updates.githubLatest();
        if (gen !== generation) return;
        status = updates.newer(latest.version, VERSION) ? 'Orama ' + latest.version + ' is available' : 'Up to date';
      } catch (e) {
        if (gen !== generation) return;
        latest = null;
        status = friendlyNetError(e, 'Can\'t reach GitHub. Check the TV\'s connection.');
      }
      build();
      return;
    }
    installer = null;
    installerError = '';
    try {
      installer = ask ? await updates.installerCheck() : await updates.installerStatus();
      if (ask) installer = await updates.installerStatus(); // also reports this TV's version
    } catch (e) {
      installerError = friendlyNetError(e, 'Can\'t reach Orama Server. Check the TV\'s connection.');
    }
    if (gen !== generation) return;
    if (installer && installer.latest) latest = { version: installer.latest.version, notes: installer.latest.notes || '' };
    else {
      try { latest = await updates.githubLatest(); } catch (e) { latest = null; status = friendlyNetError(e, 'Can\'t reach GitHub. Check the TV\'s connection.'); }
      if (gen !== generation) return;
    }
    if (installer && installer.busy) { status = 'Installing… Orama will close and reopen'; watch(); }
    else if (latest) status = updates.newer(latest.version, VERSION) ? 'Orama ' + latest.version + ' is available' : 'Up to date';
    else if (installer && installer.check_error) status = installer.check_error;
    build();
  }

  // While the installer works, show its progress (the app closes when the TV
  // installs the new version, so this mostly covers download and signing).
  function watch() {
    clearInterval(poll);
    const gen = generation;
    poll = setInterval(async () => {
      try {
        const s = await updates.installerStatus();
        // A newer check, or leaving the screen, owns the status line.
        if (gen !== generation || !s) return;
        installer = s;
        const lastLine = (s.log || [])[s.log.length - 1] || '';
        status = s.busy ? 'Installing…  ' + lastLine.replace(/^\S+ \S+ /, '') : (s.last ? s.last.message : 'Done');
        if (!s.busy) clearInterval(poll);
        build();
      } catch (e) { /* the TV is probably swapping the app out */ }
    }, 1500);
  }

  async function install() {
    if (!latest) return;
    try {
      const r = await updates.startInstall(latest.version);
      status = r.already ? 'Already installing…' : 'Installing ' + latest.version + '… Orama will close and reopen';
      build();
      watch();
    } catch (e) {
      status = friendlyNetError(e, 'Can\'t start the update. Check Orama Server.');
      build();
    }
  }

  function build() {
    if (isWebOS()) { buildWebOS(); return; }
    const base = updates.baseUrl();
    const m = updates.mode();
    const fresh = latest && updates.newer(latest.version, VERSION);
    const canInstall = !!(installer && latest && !installer.busy && updates.offerInstall(latest.version));
    // Status can add rows (Install) while you browse: stay on the same row.
    const keep = items[index] && items[index].label;
    list.innerHTML = '';
    items = [
      { label: 'Orama ' + VERSION, value: status, run: () => check(true), action: 'Check again' },
    ];
    if (canInstall) {
      items.push({ label: fresh ? 'Install ' + latest.version : 'Reinstall ' + latest.version,
        value: 'Through Orama Server', run: install });
    }
    items.push(
      { label: 'Orama Server', value: installer ? 'Connected (' + base.replace(/^https?:\/\//, '') + ')' : (installerError || '—'), run: () => check(false) },
      { label: 'Connection', value: m === 'off' ? 'Off' : m === 'manual' ? 'Saved address' : 'Automatic',
        run: () => { updates.setMode(m === 'off' ? (updates.manualUrl() ? 'manual' : 'auto') : 'off'); check(false); } },
      { label: 'Address', value: base ? base.replace(/^https?:\/\//, '') : '—', run: editAddress },
      { label: 'Password', value: updates.password() ? 'Set' : (updates.passwordNeeded() ? 'Enter again' : 'None'), run: editPassword },
    );
    const kept = keep ? items.findIndex(it => it.label === keep) : -1;
    if (kept >= 0) index = kept;
    index = Math.min(index, items.length - 1);
    items.forEach(it => {
      const value = it.value + (it.action ? ' · ' + it.action : '');
      const long = !!it.action && value.length > 38;
      it.el = h('div', 'srow' + (long ? ' two-line' : ''), list);
      h('span', 'srow-label', it.el).textContent = it.label;
      h('span', 'srow-value', it.el).textContent = long ? it.action : value;
      if (long) h('div', 'srow-sub', it.el).textContent = it.value;
    });
    const noteText = fresh && latest.notes ? 'What\'s new in ' + latest.version + ':\n' + latest.notes
      : installer ? '' : 'Updates install through Orama Server on your media server (port '
        + updates.DEFAULT_PORT + '). See github.com/DarkAngelGR/orama-server.';
    setText(notes, noteText);
    toggleClass(notes, 'hidden', !noteText);
    render();
  }

  // LG updates through Homebrew Channel or the release .ipk, not the Samsung installer.
  function buildWebOS() {
    const fresh = latest && updates.newer(latest.version, VERSION);
    const keep = items[index] && items[index].label;
    list.innerHTML = '';
    const latestValue = !latest ? status
      : latest.version + (fresh ? '' : ' · this is the installed version');
    items = [
      { label: 'Installed', value: 'Orama ' + VERSION, run: () => check(true) },
      { label: 'Latest on GitHub', value: latestValue, run: () => check(true), action: 'Check again' },
    ];
    const kept = keep ? items.findIndex(it => it.label === keep) : -1;
    if (kept >= 0) index = kept;
    index = Math.min(index, items.length - 1);
    items.forEach(it => {
      const value = it.value + (it.action ? ' · ' + it.action : '');
      const long = !!it.action && value.length > 38;
      it.el = h('div', 'srow' + (long ? ' two-line' : ''), list);
      h('span', 'srow-label', it.el).textContent = it.label;
      h('span', 'srow-value', it.el).textContent = long ? it.action : value;
      if (long) h('div', 'srow-sub', it.el).textContent = it.value;
    });
    const notesText = fresh && latest.notes ? 'What\'s new in ' + latest.version + ':\n' + latest.notes + '\n\n' : '';
    setText(notes, notesText + 'Update through the webOS Homebrew Channel, or install the .ipk from the GitHub release.');
    toggleClass(notes, 'hidden', false);
    render();
  }

  function render() {
    items.forEach((it, i) => toggleClass(it.el, 'focus', i === index));
  }

  function editAddress() {
    router.push(PromptScreen({
      title: 'Orama Server address',
      hint: 'e.g. 192.168.1.10:' + updates.DEFAULT_PORT + '. Leave empty for automatic',
      value: updates.manualUrl().replace(/^https?:\/\//, ''),
      onDone: v => { updates.setManualUrl(v); check(false); },
    }));
  }

  function editPassword() {
    router.push(PromptScreen({
      title: 'Orama Server password',
      hint: 'Its UI_PASSWORD, or TV_PASSWORD if you set one',
      secret: true,
      onDone: v => { updates.setPassword(v); check(false); },
    }));
  }

  if (BETA) {
    const row = h('div', 'srow focus', list);
    h('span', 'srow-label', row).textContent = 'Installed';
    h('span', 'srow-value', row).textContent = APP_NAME + ' ' + VERSION;
    setText(notes, 'To update, manually install a newer Orama Beta package for this TV.');
  } else {
    check(false);
  }

  return {
    el,
    name: 'updates',
    crumb: 'Updates',
    onShow(screen) { crumb.set(screen && screen.from); ambience.restore(); },
    onKey(action) {
      if (BETA) return false;
      if (action === 'up') { index = Math.max(0, index - 1); render(); return true; }
      if (action === 'down') { index = Math.min(items.length - 1, index + 1); render(); return true; }
      if (action === 'enter') { items[index].run(); return true; }
      return false;
    },
    destroy() { generation++; clearInterval(poll); },
  };
}
