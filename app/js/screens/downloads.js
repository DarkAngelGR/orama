// Settings › Downloads: the watchlist-sync connection. Adding a title to your
// Watchlist from search asks it to sync right away.
import { h, toggleClass } from '../util/dom.js';
import { friendlyNetError } from '../util/format.js';
import { useAmbience } from '../ui/backdrop.js';
import { mountCrumb } from '../ui/rail.js';
import * as router from '../router.js';
import * as watchlist from '../plex/watchlist.js';
import { isJellyfin } from '../session.js';
import { PromptScreen } from './prompt.js';

export function DownloadsScreen() {
  const el = h('div', 'screen settings');
  const ambience = useAmbience();
  const crumb = mountCrumb(el);
  h('h1', 'sub-title', el).textContent = 'Downloads';
  const clip = h('div', 'sub-clip', el);
  const list = h('div', 'settings-track', clip);
  const foot = h('div', 'sub-help', el);
  foot.textContent = isJellyfin()
    ? 'Set the Orama Server address yourself. Jellyfin sessions are shared only after that address and either the password or Share Jellyfin session.'
    : 'Titles you add to your Watchlist from search go to Sonarr/Radarr through '
      + 'Orama Server. Orama asks it to sync right away. It\'s found automatically when it runs '
      + 'on the same machine as your media server (port ' + watchlist.DEFAULT_PORT + ').';

  let index = 0;
  let items = [];
  let status = 'Checking…';
  let generation = 0;

  // "· Sonarr ✓ · Radarr can't be reached": watchlist-sync is only useful when it
  // can reach them (an unreachable address is the usual problem).
  function arrStatus(i) {
    if (!i.radarr && !i.sonarr) return ', but Sonarr/Radarr aren\'t set up in it';
    if (i.signed_in === false) return ', but it isn\'t signed in to Plex';
    const part = (name, on, ok) => !on ? '' : ok === false ? '  ·  ' + name + ' can\'t be reached' : '  ·  ' + name + ' ✓';
    return part('Sonarr', i.sonarr, i.sonarr_ok) + part('Radarr', i.radarr, i.radarr_ok);
  }

  async function check() {
    const gen = ++generation;
    const base = watchlist.baseUrl();
    if (!base) {
      status = watchlist.mode() === 'off' ? 'Off'
        : isJellyfin() ? 'Set the Orama Server address below'
        : 'No local server address to try; set the address below';
      build();
      return;
    }
    status = 'Checking ' + base.replace(/^https?:\/\//, '') + '…';
    build();
    try {
      const i = await watchlist.info();
      if (gen !== generation) return;
      status = 'Connected' + (i.dry_run ? ' (dry run)' : '') + arrStatus(i);
    } catch (e) {
      if (gen !== generation) return;
      status = friendlyNetError(e, 'Can\'t reach Orama Server. Check the address and the TV\'s connection.');
    }
    build();
  }

  function build() {
    const m = watchlist.mode();
    const base = watchlist.baseUrl();
    list.innerHTML = '';
    items = [
      { label: 'Orama Server', value: status, run: check, action: 'Check again' },
      { label: 'Connection', value: m === 'off' ? 'Off' : isJellyfin() && !watchlist.manualUrl() ? 'Not set' : (isJellyfin() || m === 'manual') ? 'Saved address' : 'Automatic',
        run: () => { watchlist.setMode(m === 'off' ? (watchlist.manualUrl() || isJellyfin() ? 'manual' : 'auto') : 'off'); check(); } },
      { label: 'Address', value: base ? base.replace(/^https?:\/\//, '') : '—', run: editAddress },
      { label: 'Password', value: watchlist.password() ? 'Set' : (watchlist.passwordNeeded() ? 'Enter again' : 'None'), run: editPassword },
    ];
    if (isJellyfin()) {
      items.push({
        label: 'Share Jellyfin session',
        value: watchlist.shareJellyfin() ? 'On' : 'Off',
        run: () => { watchlist.setShareJellyfin(!watchlist.shareJellyfin()); check(); },
      });
    }
    items.forEach(it => {
      const long = it.label === 'Orama Server' && (it.value + (it.action ? ' · ' + it.action : '')).length > 38;
      it.el = h('div', 'srow' + (long ? ' two-line' : ''), list);
      h('span', 'srow-label', it.el).textContent = it.label;
      if (long) {
        h('span', 'srow-value', it.el).textContent = it.action || '';
        h('div', 'srow-sub', it.el).textContent = it.value;
      } else {
        h('span', 'srow-value', it.el).textContent = it.value + (it.action ? ' · ' + it.action : '');
      }
    });
    render();
  }

  function render() {
    items.forEach((it, i) => toggleClass(it.el, 'focus', i === index));
  }

  function editAddress() {
    router.push(PromptScreen({
      title: 'Orama Server address',
      hint: isJellyfin()
        ? 'e.g. 192.168.1.10:' + watchlist.DEFAULT_PORT + '. Required before sharing this Jellyfin session'
        : 'e.g. 192.168.1.10:' + watchlist.DEFAULT_PORT + '. Leave empty for automatic',
      value: watchlist.manualUrl().replace(/^https?:\/\//, ''),
      placeholder: watchlist.plexLanHost() ? watchlist.plexLanHost() + ':' + watchlist.DEFAULT_PORT : '192.168.1.10:' + watchlist.DEFAULT_PORT,
      onDone: v => { watchlist.setManualUrl(v); check(); },
    }));
  }

  function editPassword() {
    router.push(PromptScreen({
      title: 'Orama Server password',
      hint: 'Its UI_PASSWORD, or TV_PASSWORD if you set one',
      secret: true,
      onDone: v => { watchlist.setPassword(v); check(); },
    }));
  }

  check();

  return {
    el,
    name: 'downloads',
    crumb: 'Downloads',
    onShow(screen) { crumb.set(screen && screen.from); ambience.restore(); },
    onKey(action) {
      if (action === 'up') { index = Math.max(0, index - 1); render(); return true; }
      if (action === 'down') { index = Math.min(items.length - 1, index + 1); render(); return true; }
      if (action === 'enter') { items[index].run(); return true; }
      return false;
    },
    destroy() { generation++; },
  };
}
