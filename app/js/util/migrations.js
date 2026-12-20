// Run before plex/client.js saves the client ID, even on a fresh install.
import * as store from './store.js';

export function migrateContinueWatching() {
  if (store.get('cwRedesignMigrated')) return;
  const saved = store.get('cwOpens');
  if (saved !== 'play' && saved !== 'page') {
    try {
      store.set('cwOpens', store.hasSavedData() ? 'page' : 'play');
    } catch (e) { return; }
  }
  store.set('cwRedesignMigrated', true);
}
