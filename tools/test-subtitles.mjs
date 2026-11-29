import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  mapPlexSubtitleSearch, mapJellyfinSubtitleSearch, plexDownloadParams,
  subtitleHitLabel, subtitleSearchError, newSubtitleStream,
} from '../app/js/plex/subtitles.js';
import { iso3 } from '../app/js/util/lang.js';

test('Plex subtitle search maps stream entries and the download query', () => {
  const hits = mapPlexSubtitleSearch({ MediaContainer: { Stream: [
    { key: '/library/streams/ondemand-en', codec: 'srt', languageCode: 'eng', providerTitle: 'OpenSubtitles', displayTitle: 'English', title: 'Movie.2020.1080p', score: '240', hearingImpaired: '1', forced: 0 },
    { codec: 'srt', title: 'no key' },
  ] } });
  assert.equal(hits.length, 1);
  assert.equal(hits[0].key, '/library/streams/ondemand-en');
  assert.equal(hits[0].language, 'eng');
  assert.equal(hits[0].score, 240);
  assert.equal(hits[0].hearingImpaired, true);
  assert.equal(hits[0].forced, false);
  assert.deepEqual(plexDownloadParams(hits[0]), {
    key: '/library/streams/ondemand-en', codec: 'srt', language: 'eng',
    hearingImpaired: 1, forced: 0, providerTitle: 'OpenSubtitles',
  });
  assert.equal(subtitleHitLabel(hits[0]), 'OpenSubtitles  ·  Movie.2020.1080p  ·  240 · HI');
  assert.deepEqual(mapPlexSubtitleSearch({ Stream: { key: '/one', providerTitle: 'X', title: 'Release' } }).map(h => h.key), ['/one']);
  assert.deepEqual(mapPlexSubtitleSearch(null), []);
});

test('Jellyfin subtitle search maps RemoteSubtitleInfo', () => {
  const hits = mapJellyfinSubtitleSearch([
    { Id: 'abc', ProviderName: 'Open Subtitles', Name: 'Movie.2020.WEBRip', Format: 'srt', DownloadCount: 40, IsHashMatch: true, Author: 'ada' },
    { ProviderName: 'missing id' },
  ]);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].id, 'abc');
  assert.equal(hits[0].key, 'abc');
  assert.equal(hits[0].codec, 'srt');
  assert.equal(hits[0].score, 40);
  assert.equal(hits[0].hashMatch, true);
  assert.equal(subtitleHitLabel(hits[0]), 'Open Subtitles  ·  Movie.2020.WEBRip  ·  40 · match');
  assert.equal(mapJellyfinSubtitleSearch({ Items: [] }).length, 0);
});

test('subtitle search errors and the new stream after a download', () => {
  assert.equal(subtitleSearchError({ name: 'AbortError' }), 'The server didn\'t answer in time');
  assert.equal(subtitleSearchError({ status: 403, message: 'HTTP 403' }), 'This account can\'t download subtitles');
  assert.equal(subtitleSearchError({ status: 404, message: 'HTTP 404' }), 'Subtitle search isn\'t available on this server');
  assert.equal(subtitleSearchError({ message: 'nope' }), 'nope');
  assert.equal(iso3('el'), 'ell');
  assert.equal(iso3('eng'), 'eng');
  assert.equal(iso3('gre'), 'ell');

  const before = new Set(['1', '2']);
  const streams = [
    { id: 1, streamType: 3, languageCode: 'eng' },
    { id: 3, streamType: 3, languageCode: 'ell' },
    { id: 4, streamType: 3, languageCode: 'eng' },
  ];
  assert.equal(newSubtitleStream(streams, before, 'en').id, 4);
  assert.equal(newSubtitleStream(streams, before, 'ja').id, 3);
  assert.equal(newSubtitleStream([{ id: 1 }], before, 'en'), null);
});
