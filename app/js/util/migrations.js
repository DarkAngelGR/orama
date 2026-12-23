// Run before plex/client.js saves the client ID, even on a fresh install.
import * as store from './store.js';

// OK on Continue Watching resumes by default. Applied once, so a later choice in Settings sticks.
export function migrateContinueWatching() {
  if (store.get('cwResumeDefault')) return;
  store.set('cwOpens', 'play');
  store.set('cwResumeDefault', true);
}
