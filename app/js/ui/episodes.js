// A show's seasons (left) and the selected season's episodes (right), stacked
// vertically under the title header. Seasons are a short fixed list; episodes
// are virtualized cards. Only transforms move: the lists slide, the ring
// slides. The owning screen routes keys and loads data.
import { h, setText, setTransform, toggleClass } from '../util/dom.js';
import { load } from './images.js';
import { duration } from '../util/format.js';
import { ratingLabel } from '../util/rated.js';

const VIEW = 876;       // list viewport, y 164..1040 on screen; the clip adds 10 px each side for the ring
const SEASON_ROW = 72;
const SEASON_STRIDE = 80;
const CARD_H = 176;
const CARD_STRIDE = 192;
const POOL = 8;         // cards kept in the DOM: 876 / 192 visible, plus one either side
const STILL_W = 288;
const STILL_H = 162;

// Where a list scrolls so the focused row stays in view with one row of context.
export function scrollFor(index, count, stride, rowH, scroll) {
  const top = index * stride;
  const max = Math.max(0, count * stride - (stride - rowH) - VIEW);
  let next = scroll;
  if (top - stride < next) next = top - stride;
  if (top + rowH + stride > next + VIEW) next = top + rowH + stride - VIEW;
  return Math.max(0, Math.min(max, next));
}

// "48m · ★ 8.9 · 12m left", or "48m · ✓ Watched".
export function episodeMeta(ep) {
  const bits = [];
  if (ep.duration) bits.push(duration(ep.duration));
  const star = ratingLabel(ep);
  if (star) bits.push(star);
  if (ep.viewOffset && ep.duration > ep.viewOffset) bits.push(duration(Math.max(60000, ep.duration - ep.viewOffset)) + ' left');
  else if (ep.viewCount) bits.push('✓ Watched');
  return bits.join(' · ');
}

export function episodeTitle(ep, mixed) {
  const name = ep.title || '';
  if (mixed) return 'S' + (ep.parentIndex || 0) + ' E' + (ep.index || 0) + ' · ' + name;
  return ep.index != null ? ep.index + ' · ' + name : name;
}

export function seasonName(season) {
  if (season.topRated) return 'Top rated';
  if (season.index != null && Number(season.index) === 0) return 'Specials';
  return season.title || 'Season';
}

export function seasonSide(s) {
  if (s.topRated || !s.leafCount) return '';
  const left = s.leafCount - (s.viewedLeafCount || 0);
  return left <= 0 ? '✓' : left + ' left';
}

export class Episodes {
  // image(path, w, h) -> url
  constructor(parent, { image }) {
    this.image = image;
    this.el = h('section', 'ep-section', parent);
    this.seasonLabel = h('div', 'ep-label ep-label-seasons', this.el);
    setText(this.seasonLabel, 'Seasons');
    this.listLabel = h('div', 'ep-label ep-label-list', this.el);
    const sClip = h('div', 'ep-seasons', this.el);
    this.sTrack = h('div', 'ep-seasons-track', sClip);
    const eClip = h('div', 'ep-list', this.el);
    this.eTrack = h('div', 'ep-list-track', eClip);
    this.ring = h('div', 'ring ep-ring', eClip);
    this.cards = [];
    for (let i = 0; i < POOL; i++) this.cards.push(this.makeCard());
    this.seasons = [];
    this.seasonEls = [];
    this.season = 0;        // the selected (current) season
    this.eps = [];
    this.mixed = false;
    this.index = 0;         // focused episode
    this.zone = '';         // 'seasons' | 'episodes' | '' (not focused)
    this.sScroll = 0;
    this.eScroll = 0;
    this.summaries = new Map();   // ratingKey -> summary fetched later
  }

  makeCard() {
    const el = h('div', 'ep-card', this.eTrack);
    const still = h('div', 'ep-still', el);
    const img = h('img', 'ep-img', still);
    img.alt = '';
    const bar = h('div', 'ep-bar', still);
    const fill = h('i', '', bar);
    const text = h('div', 'ep-text', el);
    const title = h('div', 'ep-title', text);
    const meta = h('div', 'ep-meta', text);
    const sum = h('div', 'ep-sum', text);
    return { el, img, bar, fill, title, meta, sum, at: -1, item: null };
  }

  setSeasons(seasons, selected) {
    this.seasons = seasons;
    this.sTrack.innerHTML = '';
    this.seasonEls = seasons.map((s, i) => {
      const row = h('div', 'ep-season', this.sTrack);
      row.dataset.season = s.topRated ? 'top-rated' : String(s.ratingKey);
      setTransform(row, 'translateY(' + (i * SEASON_STRIDE) + 'px)');
      h('span', 'ep-season-name', row).textContent = (s.topRated ? '★ ' : '') + seasonName(s);
      h('span', 'ep-season-side', row).textContent = seasonSide(s);
      return row;
    });
    this.selectSeason(selected);
  }

  // The season whose episodes show (gold bar). Focus follows only in the seasons zone.
  selectSeason(i) {
    this.season = Math.max(0, Math.min(this.seasons.length - 1, i));
    this.sScroll = scrollFor(this.season, this.seasons.length, SEASON_STRIDE, SEASON_ROW, this.sScroll);
    setTransform(this.sTrack, 'translateY(' + (-this.sScroll) + 'px)');
    this.paintSeasons();
  }

  paintSeasons() {
    this.seasonEls.forEach((row, i) => {
      toggleClass(row, 'cur', i === this.season);
      toggleClass(row, 'focus', this.zone === 'seasons' && i === this.season);
    });
  }

  setLabel(text) { setText(this.listLabel, text); }

  setEpisodes(eps, focus, mixed) {
    this.eps = eps || [];
    this.mixed = !!mixed;
    this.cards.forEach(c => { c.at = -1; c.item = null; });
    this.index = Math.max(0, Math.min(this.eps.length - 1, focus || 0));
    this.eScroll = 0;
    this.eScroll = scrollFor(this.index, this.eps.length, CARD_STRIDE, CARD_H, 0);
    this.render();
  }

  current() { return this.eps[this.index] || null; }

  focusEpisode(i) {
    if (!this.eps.length) return;
    this.index = Math.max(0, Math.min(this.eps.length - 1, i));
    this.eScroll = scrollFor(this.index, this.eps.length, CARD_STRIDE, CARD_H, this.eScroll);
    this.render();
  }

  // false at either end, so the screen can move to the next zone.
  moveEpisode(dir) {
    const next = this.index + dir;
    if (next < 0 || next >= this.eps.length) return false;
    this.focusEpisode(next);
    return true;
  }

  setZone(zone) {
    if (zone === this.zone) return;
    this.zone = zone;
    this.paintSeasons();
    this.render();
  }

  setSummary(ep, text) {
    if (!ep) return;
    this.summaries.set(ep.ratingKey, text || '');
    const c = this.cards.find(x => x.item === ep);
    if (c) setText(c.sum, text || '');
  }

  render() {
    setTransform(this.eTrack, 'translateY(' + (-this.eScroll) + 'px)');
    const first = Math.max(0, Math.floor(this.eScroll / CARD_STRIDE) - 1);
    const last = Math.min(this.eps.length - 1, first + POOL - 1);
    // Cards already showing an index in range keep it; the rest are recycled.
    const want = new Set();
    for (let i = first; i <= last; i++) want.add(i);
    const free = [];
    this.cards.forEach(c => { if (want.has(c.at)) want.delete(c.at); else free.push(c); });
    want.forEach(i => this.fill(free.pop(), i));
    free.forEach(c => { c.at = -1; c.item = null; toggleClass(c.el, 'hidden', true); });
    const on = this.zone === 'episodes' && this.eps.length > 0;
    toggleClass(this.ring, 'on', on);
    this.ring.dataset.episode = on ? String(this.current().ratingKey) : '';
    setTransform(this.ring, 'translateY(' + (this.index * CARD_STRIDE - this.eScroll) + 'px)');
  }

  fill(c, i) {
    const ep = this.eps[i];
    c.at = i;
    c.item = ep;
    c.el.dataset.episode = String(ep.ratingKey);
    toggleClass(c.el, 'hidden', false);
    setTransform(c.el, 'translateY(' + (i * CARD_STRIDE) + 'px)');
    const path = ep.thumb || ep.grandparentArt || ep.art;
    load(c.img, path && this.image ? this.image(path, STILL_W, STILL_H) : '');
    const p = ep.viewOffset && ep.duration ? Math.min(1, ep.viewOffset / ep.duration) : ep.viewCount ? 1 : 0;
    toggleClass(c.bar, 'hidden', !p);
    if (p) setTransform(c.fill, 'scaleX(' + p.toFixed(3) + ')');
    setText(c.title, episodeTitle(ep, this.mixed));
    setText(c.meta, episodeMeta(ep));
    setText(c.sum, ep.summary || this.summaries.get(ep.ratingKey) || '');
  }
}
