// Full-screen ambience from Plex's UltraBlur corner colors, plus a hero image.
//
// Painting a full-screen CSS gradient takes ~2s on a 2022 TV CPU, and even a
// software canvas stretched to full screen costs ~100ms per change. Instead the
// ambience is a 2x2-pixel WebGL canvas (one pixel per corner color): WebGL
// output always lives on the GPU, so the compositor just stretches a 2x2
// texture over the screen and bilinear filtering produces the smooth blend.
// One shared instance sits behind every screen; two layers cross-fade.
import { h } from '../util/dom.js';
import { isFast } from '../input.js';

const ART_REST = 250; // --art-rest in tokens.css

const FALLBACK = { topLeft: '000000', topRight: '000000', bottomLeft: '000000', bottomRight: '000000' };
const DIM = 0.78; // keep text readable on bright posters

function rgb(hex) {
  const n = parseInt(hex || '0b0b12', 16);
  return [(n >> 16 & 255) * DIM, (n >> 8 & 255) * DIM, (n & 255) * DIM];
}

function createLayer(parent, className) {
  const canvas = h('canvas', className, parent);
  canvas.width = 2;
  canvas.height = 2;
  const opts = { preserveDrawingBuffer: true, antialias: false, alpha: false, depth: false, stencil: false };
  canvas._gl = canvas.getContext('webgl', opts) || canvas.getContext('experimental-webgl', opts);
  if (!canvas._gl) canvas._ctx = canvas.getContext('2d');
  return canvas;
}

function paint(canvas, colors) {
  const c = colors || FALLBACK;
  const px = [c.topLeft, c.topRight, c.bottomLeft, c.bottomRight].map(rgb);
  const gl = canvas._gl;
  if (gl) {
    gl.enable(gl.SCISSOR_TEST);
    px.forEach(([r, g, b], i) => {
      // GL's origin is bottom-left.
      gl.scissor(i % 2, i < 2 ? 1 : 0, 1, 1);
      gl.clearColor(r / 255, g / 255, b / 255, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
    });
    return;
  }
  const img = canvas._ctx.createImageData(2, 2);
  px.forEach(([r, g, b], i) => { img.data.set([r, g, b, 255], i * 4); });
  canvas._ctx.putImageData(img, 0, 0);
}

// The renderer this replaced, kept as a Settings demo for before/after videos:
// four full-screen CSS radial gradients, repainted on every focus change.
let legacy = false;

function legacyGradient(colors) {
  const c = colors || FALLBACK;
  return ['topLeft 0% 0%', 'topRight 100% 0%', 'bottomLeft 0% 100%', 'bottomRight 100% 100%']
    .map(s => { const [k, x, y] = s.split(' '); return 'radial-gradient(ellipse at ' + x + ' ' + y + ', #' + c[k] + ' 0%, transparent 70%)'; })
    .join(',') + ',#07080A';
}

class Ambience {
  constructor(parent) {
    this.el = h('div', 'ambience', parent);
    this.layers = [createLayer(this.el, 'amb-layer on'), createLayer(this.el, 'amb-layer')];
    paint(this.layers[0], null);
    this.front = 0;
    this.key = '';
  }

  set(colors) {
    const key = colors ? colors.topLeft + colors.topRight + colors.bottomLeft + colors.bottomRight : '';
    if (key === this.key) return;
    this.key = key;
    this.colors = colors;
    if (legacy) {
      this.el.style.background = legacyGradient(colors);
      return;
    }
    const back = 1 - this.front;
    paint(this.layers[back], colors);
    this.layers[back].classList.add('on');
    this.layers[this.front].classList.remove('on');
    this.front = back;
  }
}

let shared = null;

export function setLegacyGradients(on) {
  legacy = on;
  if (!shared) return;
  shared.el.classList.toggle('legacy', on);
  shared.el.style.background = on ? legacyGradient(shared.colors) : '';
  if (!on) { const c = shared.colors; shared.key = null; shared.set(c); }
}

export function legacyGradients() {
  return legacy;
}

// Per-screen handle on the shared ambience: remembers the screen's colors so
// they can be restored when the screen comes back to the top.
export function useAmbience(initial) {
  if (!shared) shared = new Ambience(document.body.insertBefore(document.createElement('div'), document.body.firstChild));
  let colors = initial || null;
  return {
    set(c) { colors = c || null; shared.set(colors); },
    restore() { shared.set(colors); },
  };
}

export class HeroArt {
  constructor(parent, opts) {
    const isOpts = opts && typeof opts === 'object';
    const mode = isOpts && opts.mode === 'aperture' ? 'aperture' : 'legacy';
    let cls = 'hero-art';
    if (typeof opts === 'string' && opts) cls = opts;
    else if (isOpts) {
      cls = mode === 'aperture' ? 'hero-art aperture' : 'hero-art';
      if (opts.className) cls += ' ' + opts.className;
    }
    this.mode = mode;
    this.crossfade = !isOpts || opts.crossfade !== false;
    this.el = h('div', cls, parent);
    this.imgs = [h('img', 'hero-img', this.el), h('img', 'hero-img', this.el)];
    this.front = 0;
    this.url = '';
    this.pending = null;
    this.requestId = 0;
    this.current = '';
    this.timer = 0;
    this.fadeTimer = 0;
    this.settledAt = 0;
    this.imgs.forEach(img => { img.alt = ''; });
    h('div', 'hero-fade', this.el);
    this.fast = new MutationObserver(() => {
      const now = isFast();
      if (now === this.wasFast) return;
      this.wasFast = now;
      this.cancelPending();
      this.schedule();
    });
  }

  cancelPending() {
    clearTimeout(this.timer);
    this.timer = 0;
    if (!this.pending) return;
    this.pending.removeAttribute('src');
    this.pending.onload = null;
    this.pending.onerror = null;
    this.pending = null;
  }

  load() {
    const url = this.url;
    const back = this.imgs[1 - this.front];
    const request = ++this.requestId;
    this.pending = back;
    const done = ok => {
      if (this.pending !== back || this.requestId !== request) return;
      this.pending = null;
      back.onload = null;
      back.onerror = null;
      if (!ok || (this.mode === 'aperture' && isFast())) {
        back.removeAttribute('src');
        if (!ok) {
          // Never leave another title's art behind this one.
          const shown = this.imgs[this.front];
          shown.classList.remove('on');
          shown.removeAttribute('src');
          this.current = '';
        }
        return;
      }
      const old = this.imgs[this.front];
      back.classList.add('on');
      old.classList.remove('on');
      this.front = 1 - this.front;
      this.current = url;
      if (!old.hasAttribute('src')) return;
      clearTimeout(this.fadeTimer);
      const duration = document.documentElement.classList.contains('no-motion') ? 0
        : this.mode === 'aperture' ? 320 : 600;
      this.settledAt = Date.now() + duration;
      this.fadeTimer = setTimeout(() => {
        old.removeAttribute('src');
        this.fadeTimer = 0;
      }, duration);
    };
    if (back.decode) {
      back.src = url;
      back.decode().then(() => done(true), () => done(false));
    } else {
      back.onload = () => done(true);
      back.onerror = () => done(false);
      back.src = url;
    }
  }

  schedule() {
    if (!this.url || this.url === this.current || (this.mode === 'aperture' && isFast())) return;
    const rest = this.mode === 'aperture' ? ART_REST : 0;
    this.timer = setTimeout(() => {
      this.timer = 0;
      if (this.mode === 'aperture' && isFast()) return;
      // The outgoing image can now be reused as the only pending decode.
      clearTimeout(this.fadeTimer);
      this.fadeTimer = 0;
      this.load();
    }, Math.max(rest, this.settledAt - Date.now()));
  }

  set(url) {
    const next = url || '';
    if (!next) { this.clear(); return; }
    if (next === this.url) return;
    if (!this.crossfade) this.clear();
    else this.cancelPending();
    this.url = next;
    if (this.mode === 'aperture') {
      this.wasFast = isFast();
      this.fast.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    }
    this.schedule();
  }

  clear() {
    this.fast.disconnect();
    this.cancelPending();
    clearTimeout(this.fadeTimer);
    this.fadeTimer = 0;
    this.settledAt = 0;
    this.url = '';
    this.current = '';
    this.imgs.forEach(img => {
      img.classList.remove('on');
      img.removeAttribute('src');
    });
  }
}
