// Account, playback, server and diagnostics. Two panes: categories on the left,
// the highlighted category's rows on the right, and a help box underneath.
import { APP_NAME, BETA, DEV, VERSION } from '../config.js';
import { h, setText, toggleClass, setTransform } from '../util/dom.js';
import { session, signOut, useServer, isJellyfin } from '../session.js';
import { getServers, connect } from '../plex/auth.js';
import { setHud, hudEnabled } from '../ui/hud.js';
import * as router from '../router.js';
import * as nav from '../nav.js';
import { Rail } from '../ui/rail.js';
import { ServerPicker } from './login.js';
import { Picker } from '../ui/picker.js';
import { error } from '../util/log.js';
import { notice } from '../ui/notice.js';
import { useAmbience, setLegacyGradients, legacyGradients } from '../ui/backdrop.js';
import * as motion from '../ui/motion.js';
import { pref as seasonPref, label as seasonLabel, setPref as setSeason, dress } from '../ui/season.js';
import {
  QUALITIES, qualityById, defaultQuality, setDefaultQuality, forceDirect, setForceDirect,
  AUDIO_EXTRAS, audioExtras, setAudioExtras, cwOpens, cycleCwOpens,
} from '../player/options.js';
import {
  SUB_SIZES, SUB_COLORS, subSize, setSubSize, subBackground, toggleSubBackground,
  subLang, setSubLang, subChoices, audioLang, setAudioLang, audioChoices, subColor, setSubColor,
} from '../player/subprefs.js';
import * as watchlist from '../plex/watchlist.js';
import { AIReportScreen } from './ai-report.js';
import { DownloadsScreen } from './downloads.js';
import { UpdatesScreen } from './updates.js';
import { ServerSettingsScreen } from './server.js';
import * as mediadash from '../plex/mediadash.js';
import * as themeMusic from '../ui/theme-music.js';
import * as updates from '../plex/updates.js';
import * as store from '../util/store.js';
import { activeTasteKey, aiTasteEnabled, autoFetchEnabled, setAiTaste, setAutoFetch } from '../plex/recommendations.js';
import { resetTaste } from '../util/taste.js';
import { ConfirmScreen } from './confirm.js';
import { KidsScreen, confirmPin } from './kids.js';
import { enabled as kidsOn, read as kidsState, setOn as setKids, levelById } from '../util/kids.js';
import { groupSettings } from './settings-groups.js';

const ROW = 96;     // .srow height + margin
const VISIBLE = 7;  // rows that fit in the right pane; more than this scrolls

const CAT_HELP = {
  account: 'Manage Kids mode, active server, profile switching and sign-out.',
  playback: 'Choose default quality, audio passthrough, direct play and Continue Watching behaviour.',
  subtitles: 'Set preferred subtitle language and how captions look during playback.',
  home: 'Control Discover rows, theme music and personalised recommendations on Home.',
  appearance: 'Adjust animations and the seasonal theme.',
  downloads: BETA ? 'View the installed beta version and configure Orama Server and MediaDash.'
    : 'Check for app updates and configure Orama Server and MediaDash.',
  advanced: 'Diagnostics and performance testing options.',
};

// Cycles through the qualities; files smaller than the pick still play as Original.
function nextDefaultQuality() {
  const i = QUALITIES.indexOf(qualityById(defaultQuality()));
  setDefaultQuality(QUALITIES[(i + 1) % QUALITIES.length].id);
}

export function SettingsScreen() {
  const el = h('div', 'screen settings');
  const ambience = useAmbience();
  const rail = Rail(el, { current: 'settings', onActivate: nav.activateRail });
  const catsEl = h('div', 'settings-cats', el);
  const pane = h('div', 'settings-pane', el);
  const list = h('div', 'settings-track', pane);
  const picker = new Picker(el);
  const helpCard = h('div', 'settings-help', el);
  const helpText = h('div', 'settings-help-text', helpCard);
  const meta = h('div', 'settings-meta', el);
  const serverUri = session.server ? session.server.uri.replace(/X-Plex-Token=.*/, '') : '';
  setText(meta, APP_NAME + ' ' + VERSION + (DEV ? ' (dev)' : ''));

  let focus = 'cats'; // 'cats' | 'rows'
  let cat = 0;
  let row = 0;
  let groups = [];
  let current = [];
  let alive = true;
  let secGen = 0;
  let serverRow = mediadash.settingsNow();

  function loadSections() {
    if (!session.server || !session.server.sections) return;
    const gen = ++secGen;
    session.server.sections().then(secs => {
      if (alive && gen === secGen) rail.setSections(secs || []);
    }, () => {});
  }

  function makeRows() {
    const tasteKey = activeTasteKey();
    const kidsRow = {
      label: 'Kids mode',
      value: kidsOn() ? 'On · ' + levelById(kidsState().level).label : 'Off',
      help: 'Limit what can be played and mark libraries suitable for kids, protected by a 4-digit PIN.',
      kind: 'page',
      run: () => router.push(KidsScreen()),
    };
    if (kidsOn()) {
      return [
        kidsRow,
        isJellyfin()
          ? { label: 'User', value: session.user ? session.user.title : '—', help: 'Switch to another user on this Jellyfin server.', run: () => nav.openUsers(), action: 'Switch', kind: 'page' }
          : { label: 'Profile', value: session.user ? session.user.title : '—', help: 'Switch to another Plex Home profile on this account.', run: () => nav.openUsers(), action: 'Switch', kind: 'page' },
        { label: 'Sign out', value: isJellyfin() ? 'To switch server' : '', help: 'Sign out of your account on this TV (asks for the Kids PIN first).', run: doSignOut, kind: 'danger' },
      ];
    }
    return [kidsRow].concat(isJellyfin() ? [
      // Shown for information only: focus steps over it (Sign out switches server).
      { label: 'Media server', value: session.server.name + ' (Jellyfin)', inert: true, help: 'The Jellyfin server you are signed in to. Sign out to connect to another server.', run: () => {} },
      { label: 'User', value: session.user ? session.user.title : '—', help: 'Switch to another user on this Jellyfin server.', run: () => nav.openUsers(), action: 'Switch', kind: 'page' },
      { label: 'Who\'s watching at start', value: store.get('askProfile') ? 'Ask' : 'Last user', help: 'Ask which user is watching when Orama opens, or resume with the last one.', kind: 'toggle', run: () => { store.set('askProfile', store.get('askProfile') ? undefined : true); build(); } },
      { label: 'Sign out', value: 'To switch server', help: 'Sign out of this Jellyfin server and return to the sign-in screen.', run: doSignOut, kind: 'danger' },
    ] : [
      { label: 'Media server', value: session.server ? session.server.name : '—', help: 'Switch between Plex Media Servers available on your account.', run: switchServer, kind: 'page' },
      { label: 'Profile', value: session.user ? session.user.title : '—', help: 'Switch to another Plex Home profile on this account.', run: () => nav.openUsers(), action: 'Switch', kind: 'page' },
      { label: 'Who\'s watching at start', value: store.get('askProfile') ? 'Ask' : 'Last profile', help: 'Ask which profile is watching when Orama opens, or resume with the last one.', kind: 'toggle', run: () => { store.set('askProfile', store.get('askProfile') ? undefined : true); build(); } },
      { label: 'Sign out', value: '', help: 'Sign out of your Plex account on this TV and return to the sign-in screen.', run: doSignOut, kind: 'danger' },
    ]).concat([
      { label: 'Default quality', value: qualityById(defaultQuality()).label, help: 'The quality Orama asks for first. Original plays the file as it is when the TV can decode it; lower settings ask the server to convert.',
        kind: 'choice', choices: QUALITIES.map(q => ({ label: q.label, value: q.id, on: q.id === defaultQuality() })),
        pick: id => { setDefaultQuality(id); build(); } },
      { label: 'Audio formats', value: audioExtras().label, help: 'Which audio codecs this TV passes through. Auto asks the TV; set it by hand only when a soundbar handles more than the TV reports.',
        kind: 'choice', choices: AUDIO_EXTRAS.map(a => ({ label: a.label, value: a.id, on: a.id === audioExtras().id })),
        pick: id => { setAudioExtras(id); build(); } },
      { label: 'Force direct play', value: forceDirect() ? 'On' : 'Off', help: 'Prefer the original file even if this TV may struggle to play it. Quality limits and some Dolby Vision files can still require conversion.', kind: 'toggle', run: () => { setForceDirect(!forceDirect()); build(); } },
      { label: 'Theme music', value: themeMusic.enabled() ? 'On' : 'Off', help: 'Play a show\'s theme music quietly in the background while browsing its page.', kind: 'toggle', run: () => { themeMusic.setEnabled(!themeMusic.enabled()); build(); } },
      { label: 'Audio language', value: audioLang().label, help: 'Picked first when a title has several audio tracks. A choice you make on a show is remembered for that show.',
        kind: 'choice', choices: audioChoices().map(l => ({ label: l.label, value: l.id, on: l.id === audioLang().id })),
        pick: id => { setAudioLang(id); build(); } },
      { label: 'Subtitle language', value: subLang().label, help: 'Preferred subtitle language picked automatically when a matching track is available.',
        kind: 'choice', choices: subChoices().map(l => ({ label: l.label, value: l.id, on: l.id === subLang().id })),
        pick: id => { setSubLang(id); build(); } },
      { label: 'Subtitle size', value: subSize().label, help: 'Text size used for subtitles rendered by Orama during playback.',
        kind: 'choice', choices: SUB_SIZES.map(s => ({ label: s.label, value: s.id, on: s.id === subSize().id })),
        pick: id => { setSubSize(id); build(); } },
      { label: 'Subtitle colour', value: subColor().label, help: 'Text colour used for subtitles rendered by Orama during playback.',
        kind: 'choice', choices: SUB_COLORS.map(c => ({ label: c.label, value: c.id, on: c.id === subColor().id })),
        pick: id => { setSubColor(id); build(); } },
      { label: 'Subtitle background', value: subBackground() ? 'On' : 'Off', help: 'Add a dark backing box behind subtitles so they stay readable over bright scenes.', kind: 'toggle', run: () => { toggleSubBackground(); build(); } },
      { label: 'OK on Continue Watching', value: cwOpens() === 'play' ? 'Resume' : 'Open the page', help: 'What OK does on a Continue Watching tile: resume playback, or open the title page first.', kind: 'toggle', run: () => { cycleCwOpens(); build(); } },
      { label: 'Updates', value: !BETA && updates.newer(store.get('upLatest'), VERSION) ? store.get('upLatest') + ' available' : APP_NAME + ' ' + VERSION,
        help: BETA ? 'Install a newer Orama Beta package manually to update.'
          : 'Check for new releases of Orama and install updates through Orama Server.',
        kind: 'page', run: () => router.push(UpdatesScreen()) },
      { label: 'Download service', value: watchlist.mode() === 'off' ? 'Off' : watchlist.baseUrl() ? watchlist.baseUrl().replace(/^https?:\/\//, '') : 'Not set',
        help: 'Configure Orama Server (watchlist-sync) to send Watchlist requests to Sonarr and Radarr.',
        kind: 'page', run: () => router.push(DownloadsScreen()) },
      ...(serverRow ? [{
        label: 'Server monitor',
        value: mediadash.mode() === 'off' ? 'Off' : mediadash.baseUrl() ? mediadash.baseUrl().replace(/^https?:\/\//, '') : 'Not set',
        help: 'Configure MediaDash for server health, active downloads and service updates.',
        kind: 'page', run: () => router.push(ServerSettingsScreen()),
      }] : []),
      { label: 'Performance overlay', value: hudEnabled() ? 'On' : 'Off', help: 'Show live frame rate, worst frame time and input latency in the top-right corner.', kind: 'toggle', run: () => { setHud(!hudEnabled()); build(); } },
      { label: 'Discover rows on Home', value: watchlist.discoverEnabled() ? 'On' : 'Off', help: 'Show trending and recommended titles to request on Home.', kind: 'toggle', run: () => { watchlist.setDiscoverEnabled(!watchlist.discoverEnabled()); build(); } },
      { label: 'AI discovery', value: watchlist.diversity() + '% adventurous', help: 'How adventurous Home and AI search picks should be. OK cycles 0, 25, 50, 75 and 100.', run: () => { watchlist.cycleDiversity(); build(); } },
      { label: 'AI mood', value: watchlist.moodLabel(), help: 'Bias Discover and AI search toward a mood. OK cycles the presets.', run: () => { watchlist.cycleMood(); build(); } },
      { label: 'AI quality report', value: 'Opens, requests and feedback', help: 'Private counts of titles served, opened and requested for this profile.', kind: 'page', run: () => router.push(AIReportScreen()), action: 'View' },
      { label: 'AI profile ID', value: session.user && session.user.uuid ? String(session.user.uuid) : 'Unavailable', help: 'The profile ID Orama Server uses for AI allowlisting. It is not a substitute for the signed-in token.', inert: true, run: () => {} },
      ...(tasteKey ? [
        { label: 'AI recommendations', value: aiTasteEnabled(tasteKey) ? 'On' : 'Off',
          help: 'Rank personalised recommendations using your viewing history. Enabling shares titles and genres with your model provider.',
          kind: 'toggle', run: () => { setAiTaste(tasteKey, !aiTasteEnabled(tasteKey)); build(); } },
        { label: 'Auto-fetch movies', value: autoFetchEnabled(tasteKey) ? 'On' : 'Off',
          help: 'Automatically request a similar movie after playback finishes, using the Orama Server household limit.',
          kind: 'toggle', run: () => { setAutoFetch(tasteKey, !autoFetchEnabled(tasteKey)); build(); } },
        { label: 'Reset taste profile', value: 'Clear viewer signals',
          help: 'Clear the viewing signals and feedback Orama saved for this viewer.',
          kind: 'page', run: () => router.push(ConfirmScreen({
            title: 'Reset taste profile?',
            message: 'This clears the viewing signals and feedback Orama saved for this viewer.',
            confirmLabel: 'Reset',
            run: () => { resetTaste(tasteKey); router.back(); },
          })) },
      ] : []),
      { label: 'Animations', value: motion.enabled() ? 'On' : 'Off', help: 'Screen transitions, sliding menus and row motion. Turn off so everything appears at once.', kind: 'toggle', run: () => { motion.setEnabled(!motion.enabled()); build(); } },
      { label: 'Seasonal theme', value: seasonLabel(seasonPref()), help: 'Festive lights, snow and accent colour from 1 December through 6 January, or always on/off.',
        kind: 'choice', choices: [
          { label: 'Auto · 1 Dec – 6 Jan', value: 'auto', on: seasonPref() === 'auto' },
          { label: 'Christmas · always', value: 'on', on: seasonPref() === 'on' },
          { label: 'Off', value: 'off', on: seasonPref() === 'off' },
        ],
        pick: id => { setSeason(id); build(); } },
      { label: 'About', value: APP_NAME + ' ' + VERSION, help: 'Aggelos (DarkAngelGR)' + (serverUri ? ' · ' + serverUri : ''), inert: true, run: () => {} },
      // For before/after recordings: brings back the full-screen gradients that took ~2s per repaint.
      ...(DEV ? [{ label: 'Demo: original slow renderer', value: legacyGradients() ? 'On' : 'Off', help: 'Bring back full-screen software gradients for before-and-after performance comparisons.', kind: 'toggle', run: () => { setLegacyGradients(!legacyGradients()); build(); } }] : []),
    ]);
  }

  function firstSelectable(items) {
    const idx = items.findIndex(it => !it.inert);
    return idx >= 0 ? idx : 0;
  }

  function build() {
    const keepCat = groups[cat] && groups[cat].id;
    const keepRow = current[row] && current[row].label;
    groups = groupSettings(makeRows());
    const againCat = keepCat ? groups.findIndex(g => g.id === keepCat) : 0;
    cat = againCat >= 0 ? againCat : 0;
    const nextRows = groups[cat].items;
    const againRow = keepRow ? nextRows.findIndex(it => it.label === keepRow && !it.inert) : -1;
    if (againRow >= 0) row = againRow;
    else if (row >= nextRows.length || (nextRows[row] && nextRows[row].inert)) row = firstSelectable(nextRows);
    catsEl.innerHTML = '';
    groups.forEach(g => {
      g.el = h('div', 'scat', catsEl);
      setText(g.el, g.title);
    });
    fillRows(true);
  }

  function fillRows(keepRow) {
    current = groups[cat].items;
    if (!keepRow) row = firstSelectable(current);
    list.innerHTML = '';
    current.forEach(it => {
      it.el = h('div', 'srow' + (it.inert ? ' inert' : '') + (it.kind ? ' kind-' + it.kind : ''), list);
      h('span', 'srow-label', it.el).textContent = it.label;
      const value = it.value + (it.action ? ' · ' + it.action : '') + (it.kind === 'choice' || it.kind === 'page' ? ' ›' : '');
      h('span', 'srow-value', it.el).textContent = value;
    });
    render();
  }

  function render() {
    groups.forEach((g, i) => {
      toggleClass(g.el, 'cur', i === cat);
      toggleClass(g.el, 'focus', focus === 'cats' && i === cat);
    });
    current.forEach((it, i) => toggleClass(it.el, 'focus', focus === 'rows' && i === row));
    const first = focus === 'rows'
      ? Math.max(0, Math.min(row - (VISIBLE - 2), current.length - VISIBLE))
      : 0;
    setTransform(list, 'translateY(' + (-first * ROW) + 'px)');
    const activeCat = groups[cat];
    const activeRow = current[row];
    if (focus === 'rows' && activeRow && activeRow.help) setText(helpText, activeRow.help);
    else setText(helpText, (activeCat && CAT_HELP[activeCat.id]) || 'Pick a group, then press Right to change its settings.');
  }

  function moveCat(delta) {
    const next = Math.max(0, Math.min(groups.length - 1, cat + delta));
    if (next === cat) return;
    cat = next;
    row = 0;
    fillRows(false);
  }

  async function switchServer() {
    try {
      const servers = await getServers(session.token);
      if (!alive) return;
      if (!servers.length) { notice('No Plex Media Servers on this account', 4000); return; }
      if (servers.length === 1) {
        const uri = await connect(servers[0]);
        if (!alive) return;
        useServer(servers[0], uri);
        restart();
        return;
      }
      if (!alive) return;
      router.push(ServerPicker({ servers, onDone: restart }));
    } catch (e) {
      error('server list failed', e);
    }
  }

  async function doSignOut() {
    if (kidsOn()) {
      if (!await confirmPin()) return;
      setKids(false);
    }
    signOut();
    restart();
  }

  function restart() {
    window.dispatchEvent(new Event('flexplex:restart'));
  }

  function watchOwner() {
    mediadash.ensureOwner().then(on => {
      if (!alive || on === serverRow) return;
      serverRow = on;
      build();
    });
  }

  build();
  loadSections();
  watchOwner();

  return {
    el,
    name: 'settings',
    crumb: 'Settings',
    onShow() {
      ambience.restore();
      dress(el);
      rail.paintWho();
      rail.syncServer();
      loadSections();
      build();
      watchOwner();
    },
    destroy() { alive = false; secGen++; rail.destroy(); },
    onKey(action) {
      if (picker.isOpen) return picker.onKey(action);
      if (rail.isOpen()) {
        const r = rail.onKey(action);
        if (r === 'closed') render();
        return true;
      }
      if (focus === 'cats') {
        if (action === 'up') {
          if (cat === 0) { rail.openRail(); return true; }
          moveCat(-1);
          return true;
        }
        if (action === 'down') { moveCat(1); return true; }
        if (action === 'right' || action === 'enter') {
          focus = 'rows';
          row = firstSelectable(current);
          render();
          return true;
        }
        if (action === 'left') return true;
        return false;
      }
      if (action === 'up' || action === 'down') {
        const dir = action === 'up' ? -1 : 1;
        for (let i = row + dir; i >= 0 && i < current.length; i += dir) {
          if (!current[i].inert) { row = i; break; }
        }
        render();
        return true;
      }
      if (action === 'enter') {
        const it = current[row];
        if (!it) return true;
        if (it.choices && it.choices.length >= 3 && it.pick) {
          picker.open(it.label, it.choices, it.pick);
          return true;
        }
        if (it.run) it.run();
        return true;
      }
      if (action === 'left') { focus = 'cats'; render(); return true; }
      return false;
    },
  };
}
