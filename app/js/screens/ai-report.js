// Private, profile-scoped AI recommendation quality report.
// Counts tiles returned and user actions, not inferred emotions or completions.
import { h, toggleClass } from '../util/dom.js';
import { useAmbience } from '../ui/backdrop.js';
import { mountCrumb } from '../ui/rail.js';
import * as watchlist from '../plex/watchlist.js';

const LABELS = {
  recommended: 'Personalized picks',
  'hidden-gems': 'Hidden gems',
  trending: 'Trending (comparison)',
  popular: 'Popular (comparison)',
  'ai-search': 'Natural-language discovery',
};

export function AIReportScreen() {
  const el = h('div', 'screen settings');
  const ambience = useAmbience();
  const crumb = mountCrumb(el);
  h('h1', 'sub-title', el).textContent = 'AI recommendation quality';
  const clip = h('div', 'sub-clip', el);
  const list = h('div', 'settings-track', clip);
  const foot = h('div', 'sub-help', el);
  foot.textContent = 'Last 30 days · Served means titles delivered, not cards actually seen';
  let entries = [];
  let index = 0;
  let alive = true;
  let generation = 0;

  function render() {
    entries.forEach((e, i) => toggleClass(e.el, 'focus', i === index));
  }

  function populate(data) {
    if (!alive) return;
    list.innerHTML = '';
    entries = data.map(row => {
      const rowEl = h('div', 'srow', list);
      h('span', 'srow-label', rowEl).textContent = row.title;
      h('span', 'srow-value', rowEl).textContent = row.value;
      return { el: rowEl };
    });
    index = 0;
    render();
  }

  async function load() {
    const gen = ++generation;
    try {
      const report = await watchlist.aiStats();
      if (!alive || gen !== generation) return;
      const summary = report.by_source || {};
      const rows = Object.keys(LABELS).map(source => {
        const counts = summary[source] || {};
        const rate = counts.open_per_100_served;
        return {
          title: LABELS[source],
          value: (counts.served || 0) + ' served · ' + (counts.open || 0) + ' opened · ' +
            (counts.request || 0) + ' requested' +
            (rate === null || rate === undefined ? '' : ' · ' + rate + ' opens/100 served'),
        };
      });
      const votes = report.feedback || {};
      rows.push({ title: 'Your direct feedback', value:
        (votes.more || 0) + ' more · ' + (votes.less || 0) + ' less · ' + (votes.hide || 0) + ' hidden' });
      populate(rows);
    } catch (e) {
      if (!alive || gen !== generation) return;
      populate([{ title: 'AI report unavailable',
        value: 'Check HTTPS, the watchlist-sync password, and the verified Plex/Jellyfin profile.' }]);
    }
  }

  load();
  return {
    el, name: 'ai-report', crumb: 'AI quality',
    onShow(screen) { crumb.set(screen && screen.from); ambience.restore(); },
    onKey(action) {
      if (action === 'up') { index = Math.max(0, index - 1); render(); return true; }
      if (action === 'down') { index = Math.min(Math.max(entries.length - 1, 0), index + 1); render(); return true; }
      return action === 'left' || action === 'right' || action === 'enter';
    },
    destroy() { alive = false; generation++; },
  };
}
