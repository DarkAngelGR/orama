import { HeroArt } from './backdrop.js';
import { apertureImage, paletteImage } from './images.js';

const SAMPLE_TIMEOUT = 2500;
const CACHE_LIMIT = 48;
const samples = new Map();
const CORNERS = ['topLeft', 'topRight', 'bottomLeft', 'bottomRight'];

// Give colored midtones more influence than the poster's black bars or white type.
function posterColor(pixels) {
  const total = [0, 0, 0];
  let weight = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2], alpha = pixels[i + 3];
    const high = Math.max(r, g, b), low = Math.min(r, g, b);
    if (high < 18 || alpha < 128) continue;
    const w = Math.min(high / 128, 1) * (0.08 + (high - low) / 255);
    total[0] += r * w;
    total[1] += g * w;
    total[2] += b * w;
    weight += w;
  }
  return weight ? total.map(value => value / weight) : null;
}

function serverColor(colors) {
  if (!colors) return null;
  const pixels = [];
  CORNERS.forEach(key => {
    const hex = colors[key];
    if (typeof hex !== 'string' || !/^#?[\da-f]{6}$/i.test(hex)) return;
    const rgb = parseInt(hex.replace(/^#/, ''), 16);
    pixels.push(rgb >> 16 & 255, rgb >> 8 & 255, rgb & 255, 255);
  });
  return posterColor(pixels);
}

function samplePoster(img) {
  if (!img.naturalWidth || !img.naturalHeight || Math.max(img.naturalWidth, img.naturalHeight) > 512) return null;
  const canvas = document.createElement('canvas');
  canvas.width = 16;
  canvas.height = 24;
  try {
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return posterColor(ctx.getImageData(0, 0, canvas.width, canvas.height).data);
  } catch (e) {
    // The image or canvas may be unreadable on a server that restricts CORS.
    return null;
  }
}

const SHADES = [
  ['matte', [12, 12, 16], 16],
  ['surface', [26, 26, 32], 29],
  ['control', [39, 39, 46], 41],
  ['line', [51, 51, 59], 41],
  ['chip', [99, 99, 109], 56],
  ['accent', [150, 150, 157], 91],
];

export class TitleArt {
  constructor(el) {
    this.el = el;
    this.hero = new HeroArt(el, { mode: 'aperture', className: 'detail-art' });
    this.url = '';
    this.colorKey = '';
  }

  paint(color) {
    const style = this.el.style;
    const key = color ? color.join(',') : '';
    if (key === this.colorKey) return;
    this.colorKey = key;
    const low = color ? Math.min(...color) : 0;
    // Keep the hue, while limiting its contribution independently of brightness.
    const range = color ? Math.max(100, Math.max(...color) - low) : 100;
    SHADES.forEach(([name, base, span]) => {
      const property = '--title-' + name;
      if (!color) {
        style.removeProperty(property);
        return;
      }
      const channels = base.map((value, i) => Math.round(value + span * (color[i] - low) / range));
      style.setProperty(property, name === 'matte' ? channels.join(', ') : 'rgb(' + channels.join(', ') + ')');
    });
  }

  showBackdrop(server, item) {
    const backdrop = (item.type === 'episode' && item.grandparentArt) || item.art;
    this.hero.set(apertureImage(server, backdrop));
  }

  set(server, item) {
    this.showBackdrop(server, item);
    const poster = (item.type === 'episode' && (item.grandparentThumb || item.parentThumb)) || item.thumb;
    this.fallback = serverColor(item.UltraBlurColors);
    const url = paletteImage(server, poster);
    if (url === this.url) {
      this.paint(this.sample || this.fallback);
      return;
    }

    this.cancelSample();
    this.url = url;
    this.sample = samples.get(url);
    this.paint(this.sample || this.fallback);
    if (!url || this.sample) return;

    const img = new Image();
    this.pending = img;
    const done = ok => {
      if (this.pending !== img) return;
      const color = ok ? samplePoster(img) : null;
      this.cancelSample();
      this.url = url;
      this.sample = color;
      if (!color) return;
      samples.set(url, color);
      if (samples.size > CACHE_LIMIT) samples.delete(samples.keys().next().value);
      this.paint(color);
    };
    img.crossOrigin = 'anonymous';
    img.onload = () => done(true);
    img.onerror = () => done(false);
    this.timer = setTimeout(() => done(false), SAMPLE_TIMEOUT);
    img.src = url;
  }

  cancelSample() {
    if (!this.pending) return;
    clearTimeout(this.timer);
    this.pending.onload = null;
    this.pending.onerror = null;
    this.pending.removeAttribute('src');
    this.pending = null;
    // A canceled request can restart when the title is visible again.
    this.url = '';
  }

  clear() {
    this.hero.clear();
    this.cancelSample();
  }
}
