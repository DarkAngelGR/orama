// Sign in to a Jellyfin server: its address first, then a Quick Connect code
// to approve in any signed-in Jellyfin app (or a user name and password).
import { h, setText, toggleClass } from '../util/dom.js';
import { useAmbience } from '../ui/backdrop.js';
import { MARK_SVG, mountCrumb } from '../ui/rail.js';
import * as router from '../router.js';
import * as store from '../util/store.js';
import { useJellyfin } from '../session.js';
import { error, log } from '../util/log.js';
import { PromptScreen } from './prompt.js';
import {
  normalizeAddress, publicInfo, quickConnectEnabled, quickConnectStart, quickConnectDone,
  signInWithQuickConnect, signInWithPassword,
} from '../plex/jellyfin.js';

export function JellyfinLoginScreen({ onDone }) {
  const el = h('div', 'screen login');
  const ambience = useAmbience({ topLeft: '1c2340', topRight: '13121f', bottomLeft: '161a33', bottomRight: '221a3d' });
  const crumb = mountCrumb(el);

  const left = h('div', 'login-left', el);
  const mark = h('div', 'login-mark', left);
  mark.innerHTML = MARK_SVG;
  const title = h('h1', 'login-title', left);
  title.textContent = 'Sign in to Jellyfin';
  const steps = h('ol', 'login-steps', left);
  const status = h('div', 'login-status', left);
  const actions = h('div', 'login-other', left);
  const actionBtn = h('div', 'btn focus', actions);
  const actionLabel = h('span', '', actionBtn);
  setText(actionLabel, 'Enter server address');

  const card = h('div', 'login-card hidden', el);
  const code = h('div', 'login-code', card);
  const cardNote = h('div', 'login-card-note', card);
  setText(cardNote, 'Approve this code in your Jellyfin profile › Quick Connect.');

  let alive = true;
  let timer = 0;
  let base = '';
  let info = null;
  let mode = 'address';   // address | code | password | busy
  let round = 0;          // a new address or code retires the poll that was running

  function syncCard() {
    toggleClass(card, 'hidden', mode !== 'code');
    if (mode === 'address') setText(actionLabel, 'Enter server address');
    else if (mode === 'code') setText(actionLabel, 'Use user name and password');
    else if (mode === 'password') setText(actionLabel, 'Sign in with password');
    toggleClass(actionBtn, 'hidden', mode === 'busy');
  }

  function askAddress(message) {
    mode = 'address';
    steps.innerHTML = '';
    setText(code, '');
    setText(status, message || '');
    syncCard();
    router.push(PromptScreen({
      title: 'Jellyfin server address',
      hint: 'e.g. 192.168.1.10:8096',
      value: store.get('jfAddress', ''),
      onDone: v => { if (v) connect(v); else if (alive) setText(status, 'No address entered.'); },
    }));
  }

  async function connect(input) {
    const gen = ++round;
    clearTimeout(timer);
    mode = 'busy';
    base = normalizeAddress(input);
    setText(status, 'Connecting to ' + base.replace(/^https?:\/\//, '') + '…');
    syncCard();
    try {
      info = await publicInfo(base);
      store.set('jfAddress', base.replace(/^http:\/\//, ''));
    } catch (e) {
      error('jellyfin connect failed', e);
      if (alive && gen === round) {
        mode = 'address';
        setText(status, 'No Jellyfin server answered at ' + base.replace(/^https?:\/\//, '') + '.');
        syncCard();
      }
      return;
    }
    if (!alive || gen !== round) return;
    setText(title, 'Sign in to ' + (info.ServerName || 'Jellyfin'));
    if (await quickConnectEnabled(base)) {
      if (!alive || gen !== round) return;
      startCode();
    } else if (alive && gen === round) {
      mode = 'password';
      steps.innerHTML = '';
      setText(code, '');
      setText(status, 'Quick Connect is off on this server.');
      syncCard();
    }
  }

  async function startCode() {
    const gen = ++round;
    clearTimeout(timer);
    try {
      const qc = await quickConnectStart(base);
      if (!alive || gen !== round) return;
      mode = 'code';
      steps.innerHTML = '';
      h('li', '', steps).innerHTML = 'On your phone or computer, open <b>Jellyfin</b> and go to your profile › <b>Quick Connect</b>';
      h('li', '', steps).textContent = 'Enter this code:';
      setText(code, qc.Code);
      setText(status, '');
      syncCard();
      const expires = Date.now() + 9 * 60 * 1000;
      const poll = async () => {
        if (!alive || gen !== round || mode !== 'code') return;
        if (Date.now() > expires) { startCode(); return; }
        try {
          if (await quickConnectDone(base, qc.Secret)) {
            if (!alive || gen !== round || mode !== 'code') return;
            finish(await signInWithQuickConnect(base, qc.Secret));
            return;
          }
        } catch (e) {
          error('quick connect poll failed', e);
        }
        if (!alive || gen !== round || mode !== 'code') return;
        timer = setTimeout(poll, 2000);
      };
      timer = setTimeout(poll, 2000);
    } catch (e) {
      error('quick connect failed', e);
      if (!alive || gen !== round) return;
      mode = 'password';
      setText(status, 'Quick Connect didn\'t start (' + e.message + ').');
      syncCard();
    }
  }

  function askPassword() {
    clearTimeout(timer);
    const was = mode;
    const restore = () => { if (was === 'code') startCode(); else { mode = 'password'; syncCard(); } };
    mode = 'busy';
    syncCard();
    router.push(PromptScreen({
      title: 'Jellyfin user name',
      onCancel: restore,
      onDone: user => {
        if (!user) { restore(); return; }
        router.push(PromptScreen({
          title: 'Password for ' + user,
          hint: 'Leave empty if there is none',
          secret: true,
          onCancel: restore,
          onDone: async pw => {
            setText(status, 'Signing in…');
            try {
              finish(await signInWithPassword(base, user, pw));
            } catch (e) {
              error('jellyfin sign-in failed', e);
              mode = 'password';
              setText(status, e.status === 401 ? 'Wrong user name or password.' : 'Couldn\'t sign in (' + e.message + ').');
              syncCard();
            }
          },
        }));
      },
    }));
  }

  function finish(auth) {
    if (!alive) return;
    round++;
    clearTimeout(timer);
    useJellyfin(base, info, auth);
    log('signed in to jellyfin as', auth.User && auth.User.Name);
    onDone();
  }

  setTimeout(() => { if (alive) askAddress(); }, 0);

  return {
    el,
    name: 'login',
    crumb: 'Sign in',
    onShow(screen) { crumb.set(screen && screen.from); ambience.restore(); },
    onKey(action) {
      if (action !== 'enter') return false;
      if (mode === 'address') askAddress();
      else if (mode === 'code' || mode === 'password') askPassword();
      return true;
    },
    destroy() { alive = false; round++; clearTimeout(timer); },
  };
}
