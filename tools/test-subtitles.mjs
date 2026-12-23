import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  mapPlexSubtitleSearch, mapJellyfinSubtitleSearch, plexDownloadParams,
  subtitleHitRow, subtitleSearchError, newSubtitleStream, externalSubtitleKeys,
  subtitleItemId, mergeRefreshedItem, subtitleDownloadUnconfirmed, createSearchOp,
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
  assert.deepEqual(subtitleHitRow(hits[0]), { label: 'Movie.2020.1080p', detail: 'OpenSubtitles · 240 downloads · Hearing impaired' });
  assert.deepEqual(subtitleHitRow(hits[0], 0), { label: 'Best match', detail: 'Movie.2020.1080p · OpenSubtitles · 240 downloads · Hearing impaired' });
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
  assert.deepEqual(subtitleHitRow(hits[0]), { label: 'Movie.2020.WEBRip', detail: 'Open Subtitles · 40 downloads · Matches this file' });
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

  const ext = over => Object.assign({ streamType: 3, external: true, codec: 'srt', title: 'old', languageCode: 'eng' }, over);
  const before = externalSubtitleKeys([
    ext({ id: 1, file: '/a.srt', title: 'old' }),
    { id: 2, streamType: 3, codec: 'srt', index: 0, external: false, languageCode: 'eng', key: '/Videos/1/s/Subtitles/0/Stream.srt' },
  ]);
  const streams = [
    ext({ id: 9, file: '/a.srt', title: 'old' }),
    { id: 8, streamType: 3, codec: 'srt', index: 7, external: false, languageCode: 'eng', key: '/Videos/1/s/Subtitles/7/Stream.srt' },
    ext({ id: 4, file: '/new.srt', title: 'Movie', languageCode: 'eng' }),
    ext({ id: 5, file: '/el.srt', title: 'Movie', languageCode: 'ell' }),
  ];
  assert.equal(newSubtitleStream(streams, before, 'en').id, 4);
  assert.equal(newSubtitleStream(streams, before, 'el').id, 5);
  assert.equal(newSubtitleStream(streams, before, 'ja'), null);
  assert.equal(newSubtitleStream(streams, before, '').id, 4);
  const twins = streams.concat([ext({ id: 6, file: '/other.srt', title: 'Other', languageCode: 'eng' })]);
  assert.equal(newSubtitleStream(twins, before, 'en', { title: 'Movie' }).id, 4);
  assert.equal(newSubtitleStream(twins, before, 'en', { title: 'Missing' }), null);
  assert.equal(newSubtitleStream(streams, before, 'en', { title: 'Renamed by the server' }).id, 4);
  assert.equal(subtitleDownloadUnconfirmed().indexOf('Downloaded') < 0, true);

  const current = { ratingKey: 'movie', Media: [{ id: 'src', Part: [{ id: 'src' }] }] };
  const refreshed = { ratingKey: 'version-9', jellyfin: true, Media: [{ id: 'src', Part: [{ id: 'src', Stream: [{ id: 3 }] }] }] };
  const merged = mergeRefreshedItem(current, refreshed, 'src');
  assert.equal(merged.ratingKey, 'movie');
  assert.equal(merged.Media[0].Part[0].Stream[0].id, 3);
  assert.equal(mergeRefreshedItem(current, { ratingKey: 'movie', Media: [] }, 'src').ratingKey, 'movie');
  assert.equal(subtitleItemId({ ratingKey: 'movie' }, { Part: [{ sourceItemId: 'version-9' }] }), 'version-9');
  assert.equal(subtitleItemId({ ratingKey: 'movie' }, null), 'movie');

  const op = createSearchOp();
  const first = op.start();
  const second = op.start();
  assert.equal(first.signal.aborted, true);
  assert.equal(op.current(first.token), false);
  assert.equal(op.current(second.token), true);
  op.invalidate();
  assert.equal(second.signal.aborted, true);
  assert.equal(op.current(second.token), false);
});
