// Search for subtitles, then ask the server to download the one the user picks.
// Both the detail page and the player's track list use this. Back closes the
// language list and the results list (the picker does that). A response that
// arrives after the screen is gone is dropped.
import { notice, hideNotice } from './notice.js';
import { languageLabel, subtitleSearchLanguages } from '../player/subprefs.js';
import { streamsOf } from '../player/options.js';
import { subtitleHitLabel, subtitleSearchError, newSubtitleStream } from '../plex/subtitles.js';

function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function partOf(item, mediaId) {
  const medias = (item && item.Media) || [];
  const media = medias.find(m => mediaId != null && String(m.id) === String(mediaId)) || medias[0];
  return media && media.Part && media.Part[0];
}

async function waitForSubtitle(server, item, mediaId, before, language, still) {
  for (let i = 0; i < 8; i++) {
    await delay(i ? 1500 : 800);
    if (!still()) return null;
    try { server.invalidate(); } catch (e) { /* a server with no cache */ }
    const full = await server.metadata(item.ratingKey);
    if (!still()) return null;
    const stream = newSubtitleStream(streamsOf(partOf(full, mediaId), 3), before, language);
    if (stream) return { item: full, stream };
  }
  return null;
}

let searchGen = 0;

export function openSubtitleSearch({ picker, server, item, mediaId, audioLang, alive, onAdded }) {
  if (!alive()) return;
  if (!server || typeof server.searchSubtitles !== 'function' || typeof server.downloadSubtitle !== 'function') {
    notice('Subtitle search isn\'t available on this server', 6000);
    return;
  }
  const gen = ++searchGen;
  const still = () => alive() && gen === searchGen;
  const langs = subtitleSearchLanguages(audioLang).map(l => ({ label: l.label, value: l.id, on: l.on }));
  picker.open('Subtitle language', langs, code => { search(code); });

  async function search(code) {
    if (!still()) return;
    notice('Searching for ' + languageLabel(code) + ' subtitles…', 30000);
    let hits;
    try {
      hits = await server.searchSubtitles(item, code);
    } catch (e) {
      if (!still()) return;
      hideNotice();
      notice(subtitleSearchError(e), 8000);
      return;
    }
    if (!still()) return;
    hideNotice();
    if (!hits || !hits.length) {
      notice('No ' + languageLabel(code) + ' subtitles found', 6000);
      return;
    }
    picker.open(languageLabel(code) + ' subtitles', hits.map((hit, i) => ({
      label: subtitleHitLabel(hit), value: i,
    })), i => { download(hits[i], code); });
  }

  async function download(hit, code) {
    if (!still() || !hit) return;
    notice('Downloading ' + languageLabel(code) + ' subtitles…', 70000);
    try {
      const before = new Set(streamsOf(partOf(item, mediaId), 3).map(s => String(s.id)));
      await server.downloadSubtitle(item, hit);
      const found = await waitForSubtitle(server, item, mediaId, before, hit.language || code, still);
      if (!still()) return;
      hideNotice();
      if (!found) {
        notice('Downloaded. The server hasn\'t added the file yet. Try again in a minute.', 8000);
        return;
      }
      await onAdded(found);
      if (!still()) return;
      notice(languageLabel(code) + ' subtitles added', 5000);
    } catch (e) {
      if (!still()) return;
      hideNotice();
      notice(subtitleSearchError(e), 8000);
    }
  }
}
