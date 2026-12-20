// Run before plex/client.js creates ss.clientId, even on a fresh install.
import * as store from './store.js';

export function migrateContinueWatching() {
  if (store.get('cwRedesignMigrated')) return;
  const saved = store.get('cwOpens');
  if (saved !== 'play' && saved !== 'page') {
    try {
      let prior = false;
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.indexOf('ss.') === 0) { prior = true; break; }
      }
      store.set('cwOpens', prior ? 'page' : 'play');
    } catch (e) { return; }
  }
  store.set('cwRedesignMigrated', true);
}
if (typeof Storage !== 'undefined') migrateContinueWatching();
