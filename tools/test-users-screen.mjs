import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';

const noop = () => {};
class Element {
  children = [];
  style = {};
  dataset = {};
  className = '';
  text = '';
  parent = null;
  parentNode = null;
  classList = {
    contains: name => this.className.split(' ').includes(name),
    toggle: (name, on) => {
      const classes = new Set(this.className.split(' ').filter(Boolean));
      if (on ?? !classes.has(name)) classes.add(name);
      else classes.delete(name);
      this.className = [...classes].join(' ');
    },
    add: name => this.classList.toggle(name, true),
    remove: name => this.classList.toggle(name, false),
  };
  appendChild(el) {
    this.children.push(el);
    el.parent = this;
    el.parentNode = this;
    return el;
  }
  insertBefore(el) { return this.appendChild(el); }
  removeChild(el) {
    this.children = this.children.filter(child => child !== el);
    el.parent = null;
    el.parentNode = null;
    return el;
  }
  remove() { if (this.parent) this.parent.removeChild(this); }
  get lastChild() { return this.children[this.children.length - 1] || null; }
  set textContent(text) { this.text = text; this.children = []; }
  get textContent() { return this.text + this.children.map(el => el.textContent).join(''); }
  set innerHTML(text) { this.textContent = ''; }
  setAttribute = noop;
  hasAttribute(name) { return this[name] !== undefined; }
  removeAttribute(name) { delete this[name]; }
  addEventListener = noop;
  value = '';
  placeholder = '';
  get firstChild() { return this.children[0] || null; }
  getContext(kind) { return kind === '2d' ? { createImageData: () => ({ data: new Uint8Array(16) }), putImageData: noop } : null; }
  focus() { document.activeElement = this; }
  blur() { if (document.activeElement === this) document.activeElement = null; }
  querySelectorAll(selector) {
    return this.children.flatMap(el => [
      ...(selector.slice(1).split('.').every(name => el.classList.contains(name)) ? [el] : []),
      ...el.querySelectorAll(selector),
    ]);
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0]; }
}

globalThis.document = {
  documentElement: new Element(), body: new Element(), activeElement: null,
  createElement: () => new Element(), getElementById: () => null, querySelectorAll: () => [],
  addEventListener: noop, removeEventListener: noop,
};
globalThis.window = { addEventListener: noop, removeEventListener: noop, dispatchEvent: noop };
globalThis.Image = class {
  set src(v) { this._src = v; if (this.onload) this.onload(); }
  get src() { return this._src; }
};
globalThis.MutationObserver = class { observe = noop; disconnect = noop; };
globalThis.localStorage = new Map();
localStorage.getItem = key => localStorage.get(key) ?? null;
localStorage.setItem = (key, value) => localStorage.set(key, value);
localStorage.removeItem = key => localStorage.delete(key);
globalThis.requestAnimationFrame = () => 0;
globalThis.cancelAnimationFrame = noop;

const { session } = await import('../app/js/session.js');
const { savedJellyfinUser } = await import('../app/js/plex/jellyfin.js');
const { UsersScreen } = await import('../app/js/screens/users.js');
const { savePin, setOn } = await import('../app/js/util/kids.js');
const router = await import('../app/js/router.js');

const originalFetch = globalThis.fetch;
afterEach(() => {
  localStorage.clear();
  session.server = null;
  session.user = null;
  session.token = null;
  globalThis.fetch = originalFetch;
});
const settle = () => new Promise(resolve => setImmediate(resolve));
async function settleN(n) {
  for (let i = 0; i < n; i++) await settle();
}

function jellyfinSession() {
  session.server = {
    kind: 'jellyfin', uri: 'http://jellyfin.test', token: 'tok-a', id: 'srv', name: 'Home', userId: 'a',
  };
  session.user = { uuid: 'a', title: 'Alex' };
  session.token = 'tok-a';
}

test('Quick Connect approved by the wrong account does not save that token', async t => {
  jellyfinSession();
  const container = new Element();
  document.body.appendChild(container);
  router.init(container, () => false);
  globalThis.fetch = async (url, opts = {}) => {
    const href = String(url);
    if (href.includes('/Users/Public')) {
      return Response.json([
        { Id: 'a', Name: 'Alex', HasPassword: true, HasConfiguredPassword: true },
        { Id: 'b', Name: 'Sam', HasPassword: true, HasConfiguredPassword: true },
      ]);
    }
    if (href.includes('/QuickConnect/Enabled')) return Response.json(true);
    if (href.includes('/QuickConnect/Initiate')) return Response.json({ Code: '123456', Secret: 'sec' });
    if (href.includes('/QuickConnect/Connect')) return Response.json({ Authenticated: true });
    if (href.includes('/Users/AuthenticateWithQuickConnect')) {
      return Response.json({ AccessToken: 'stolen', User: { Id: 'a', Name: 'Alex' }, ServerId: 'srv' });
    }
    return Response.json({});
  };
  const screen = UsersScreen();
  t.after(() => screen.destroy());
  router.reset(screen);
  await settleN(4);
  screen.onKey('right');
  screen.onKey('enter');
  await settleN(4);
  await new Promise(resolve => setTimeout(resolve, 2200));
  await settleN(4);
  assert.equal(savedJellyfinUser('srv', 'a'), null);
  assert.equal(session.token, 'tok-a');
  assert.match(screen.el.textContent, /someone else|Alex|Sam/);
});

test('Kids mode asks for the PIN before signing out or opening Jellyfin login', async t => {
  jellyfinSession();
  await savePin('1234');
  setOn(true);
  const container = new Element();
  document.body.appendChild(container);
  router.init(container, () => false);
  globalThis.fetch = async (url) => {
    if (String(url).includes('/Users/Public')) return Response.json([]);
    return Response.json({});
  };
  const screen = UsersScreen();
  t.after(() => screen.destroy());
  router.reset(screen);
  await settleN(4);
  screen.onKey('enter');
  await settleN(2);
  assert.equal(router.top() && router.top().name, 'prompt');
  assert.match(router.top().el.textContent, /Kids PIN/);
  assert.equal(session.token, 'tok-a');
});

test('a saved admin with a password is asked for it, a saved standard user is not', async t => {
  for (const admin of [true, false]) {
    jellyfinSession();
    localStorage.setItem('ss.jfUsers', JSON.stringify({ srv: { b: { token: 'tok-b', name: 'Sam', admin } } }));
    const container = new Element();
    document.body.appendChild(container);
    router.init(container, () => false);
    const asked = [];
    globalThis.fetch = async url => {
      const href = String(url);
      asked.push(href);
      if (href.includes('/Users/Public')) {
        return Response.json([
          { Id: 'a', Name: 'Alex', HasPassword: true, HasConfiguredPassword: true },
          { Id: 'b', Name: 'Sam', HasPassword: true, HasConfiguredPassword: true },
        ]);
      }
      if (href.includes('/QuickConnect/Enabled')) return Response.json(false);
      if (href.includes('/Users/Me')) return Response.json({ Id: 'b', Name: 'Sam', Policy: { IsAdministrator: admin } });
      return Response.json({});
    };
    const screen = UsersScreen();
    t.after(() => screen.destroy());
    router.reset(screen);
    await settleN(4);
    screen.onKey('right');
    screen.onKey('enter');
    await settleN(6);
    assert.equal(asked.some(u => u.includes('/Users/Me')), !admin);
    assert.equal(router.top().name === 'prompt', admin);
  }
});
