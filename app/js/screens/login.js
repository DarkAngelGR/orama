// Sign in with a plex.tv/link code (or by scanning the QR code with a phone),
// then pick a server.
import { h, setText, setTransform, toggleClass } from '../util/dom.js';
import { createPin, checkPin, authAppUrl, getUser, getServers, connect } from '../plex/auth.js';
import { signIn, useServer, session } from '../session.js';
import * as router from '../router.js';
import { error, log } from '../util/log.js';
import { useAmbience } from '../ui/backdrop.js';
import { MARK_SVG, mountCrumb } from '../ui/rail.js';

export function LoginScreen({ onDone }) {
  const el = h('div', 'screen login');
  const ambience = useAmbience({ topLeft: '27204a', topRight: '13121f', bottomLeft: '1a1830', bottomRight: '221a3d' });
  const crumb = mountCrumb(el);

  const left = h('div', 'login-left', el);
  const mark = h('div', 'login-mark', left);
  mark.innerHTML = MARK_SVG;
  h('h1', 'login-title', left).textContent = 'Sign in to Plex';
  const steps = h('ol', 'login-steps', left);
  h('li', '', steps).innerHTML = 'On your phone or computer, go to <b>plex.tv/link</b>';
  h('li', '', steps).textContent = 'Enter this code or scan the QR code:';
  const status = h('div', 'login-status', left);
  const actionsRow = h('div', 'login-other', left);
  const fresh = h('div', 'btn focus', actionsRow);
  h('span', '', fresh).textContent = 'Get a new code';
  const other = h('div', 'btn', actionsRow);
  h('span', '', other).textContent = 'Use a Jellyfin server instead';

  const card = h('div', 'login-card hidden', el);
  const code = h('div', 'login-code', card);
  const qrBox = h('div', 'login-qr-box', card);

  let timer = 0;
  let alive = true;
  let onOther = false;
  let pinGen = 0;

  function pinCurrent(gen) {
    return alive && gen === pinGen;
  }

  async function start() {
    const gen = ++pinGen;
    clearTimeout(timer);
    try {
      setText(status, '');
      const pin = await createPin();
      if (!pinCurrent(gen)) return;
      card.classList.remove('hidden');
      setText(fresh.querySelector('span') || fresh, 'Get a new code');
      setText(code, pin.code);
      const qrcode = (await import('../vendor/qrcode.js')).default;   // only needed here
      if (!pinCurrent(gen)) return;
      const qr = qrcode(0, 'M');
      qr.addData(authAppUrl(pin.code));
      qr.make();
      qrBox.innerHTML = qr.createSvgTag({ cellSize: 8, margin: 0, scalable: true });
      const expires = Date.now() + (pin.expiresIn || 900) * 1000 - 5000;
      const poll = async () => {
        if (!pinCurrent(gen)) return;
        if (Date.now() > expires) { start(); return; }
        try {
          const token = await checkPin(pin.id);
          if (!pinCurrent(gen)) return;
          if (token) { await finish(token, gen); return; }
        } catch (e) {
          error('pin poll failed', e);
        }
        if (!pinCurrent(gen)) return;
        timer = setTimeout(poll, 2000);
      };
      timer = setTimeout(poll, 2000);
    } catch (e) {
      error('createPin failed', e);
      if (!pinCurrent(gen)) return;
      card.classList.add('hidden');
      setText(status, 'Can\'t reach plex.tv. Check the TV\'s connection.');
      setText(fresh.querySelector('span') || fresh, 'Try again');
    }
  }

  async function finish(token, gen) {
    setText(status, 'Signed in. Finding your servers…');
    const user = await getUser(token);
    if (!pinCurrent(gen)) return;
    signIn(token, user);
    log('signed in as', session.user.title);
    const servers = await getServers(token);
    if (!pinCurrent(gen)) return;
    if (!servers.length) {
      setText(status, 'No Plex Media Servers on this account.');
      return;
    }
    if (servers.length === 1) {
      setText(status, 'Connecting to ' + servers[0].name + '…');
      const uri = await connect(servers[0]);
      if (!pinCurrent(gen)) return;
      useServer(servers[0], uri);
      onDone();
      return;
    }
    router.replace(ServerPicker({ servers, onDone }));
  }

  start();

  return {
    el,
    name: 'login',
    crumb: 'Sign in',
    onShow(screen) { crumb.set(screen && screen.from); ambience.restore(); },
    onKey(action) {
      if (action === 'left' || action === 'right' || action === 'up' || action === 'down') {
        if (action === 'left' || action === 'right') onOther = action === 'right';
        toggleClass(fresh, 'focus', !onOther);
        toggleClass(other, 'focus', onOther);
        return true;
      }
      if (action === 'enter') {
        if (onOther) router.open(() => import('./jellyfin-login.js').then(m => () => m.JellyfinLoginScreen({ onDone })));
        else { router.cancelPending(); start(); }
        return true;
      }
      return false;
    },
    destroy() {
      alive = false;
      pinGen++;
      clearTimeout(timer);
    },
  };
}

export function ServerPicker({ servers, onDone }) {
  const el = h('div', 'screen picker');
  const ambience = useAmbience();
  const crumb = mountCrumb(el);
  h('h1', 'sub-title', el).textContent = 'Choose a server';
  const clip = h('div', 'sub-clip', el);
  const list = h('div', 'picker-list', clip);
  const status = h('div', 'sub-foot', el);
  const buttons = servers.map(s => {
    const b = h('div', 'srow', list);
    h('span', 'srow-label', b).textContent = s.name;
    h('span', 'srow-value', b).textContent = s.owned ? 'Your server' : 'Shared by ' + (s.sourceTitle || 'a friend');
    return b;
  });
  let index = 0;
  let alive = true;
  let busy = false;
  const SERVER_ROW = 96;    // .srow height + margin
  const SERVER_VISIBLE = 7; // rows that fit in .sub-clip
  const render = () => {
    buttons.forEach((b, i) => toggleClass(b, 'focus', i === index));
    const first = Math.max(0, Math.min(index - (SERVER_VISIBLE - 2), servers.length - SERVER_VISIBLE));
    setTransform(list, 'translateY(' + (-first * SERVER_ROW) + 'px)');
  };
  render();

  return {
    el,
    name: 'picker',
    crumb: 'Choose a server',
    onShow(screen) { crumb.set(screen && screen.from); ambience.restore(); },
    onKey(action) {
      if (busy && action !== 'back') return true;
      if (action === 'up' || action === 'down') {
        index = Math.max(0, Math.min(servers.length - 1, index + (action === 'down' ? 1 : -1)));
        render();
        return true;
      }
      if (action === 'enter') {
        const s = servers[index];
        if (!s) return true;
        busy = true;
        setText(status, 'Connecting to ' + s.name + '…');
        connect(s).then(uri => {
          if (!alive) return;
          useServer(s, uri);
          onDone();
        }, e => {
          busy = false;
          if (alive) setText(status, e.message);
        });
        return true;
      }
      return false;
    },
    destroy() { alive = false; },
  };
}
