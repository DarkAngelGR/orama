import assert from 'node:assert/strict';
import { test } from 'node:test';

globalThis.window = {};
globalThis.localStorage = new Map();
localStorage.getItem = key => localStorage.get(key) ?? null;
localStorage.setItem = (key, value) => localStorage.set(key, value);
localStorage.removeItem = key => localStorage.delete(key);

const {
  playbackMode, expectedPlaybackMode, audioDirectOk, resumeAt, openIsStale, nextSeekCount, seekStepMs, clampSeek,
  markerAt, isFinalCredits, skipTarget, chosenMedia, preloadedUsable, matchTextTrack,
  replacementSub, nextSubtitle, togetherNeedsSeek, isEmbeddedText, isSidecarText,
  shouldBurnSubtitle, subtitleForcesConversion, conversionReason,
  burnSubtitleId, hlsSessionKeeps, hlsCueBase, plexBurnQuery, remapStream,
} = await import('../app/js/player/decide.js');
const { pickTracks, SUBTITLE_OFF, plexSubtitleId } = await import('../app/js/player/tracks.js');
const { cwOpens, cycleCwOpens, textSubRank } = await import('../app/js/player/options.js');
const { preferredSub } = await import('../app/js/player/subprefs.js');
const { parseSubtitles, subtitleFormat } = await import('../app/js/player/subtitles.js');
const { toPlex } = await import('../app/js/plex/jellyfin.js');
const { get: storeGet, set: storeSet } = await import('../app/js/util/store.js');

const original = { id: 'original' };
const capped = { id: '1080p-8', kbps: 8000 };
const file = {
  container: 'mkv', videoCodec: 'hevc',
  Part: [{ Stream: [{ streamType: 1, codec: 'hevc' }] }],
};
const aac = { id: 1, codec: 'aac' };
const dts = { id: 2, codec: 'dca' };
const srt = { id: 10, codec: 'srt', index: 0, languageCode: 'eng' };
const ass = { id: 11, codec: 'ass', key: '/lib/sub.ass', languageCode: 'eng' };
const pgs = { id: 12, codec: 'pgs', index: 1 };

function mode(over) {
  return playbackMode(Object.assign({ quality: original, media: file, audio: aac, sub: null, forced: false, refused: false }, over));
}

test('Continue Watching saves both choices explicitly', () => {
  storeSet('cwOpens', undefined);
  assert.equal(cwOpens(), 'page');
  cycleCwOpens();
  assert.equal(storeGet('cwOpens'), 'play');
  cycleCwOpens();
  assert.equal(storeGet('cwOpens'), 'page');
  storeSet('cwOpens', undefined);
});

test('the detail card waits for missing streams even when direct play is forced', () => {
  const ctx = { quality: original, media: { ...file, Part: [{}] }, forced: true };
  assert.equal(expectedPlaybackMode(ctx), null);
  assert.equal(expectedPlaybackMode({ ...ctx, forced: false }), null);
  assert.equal(expectedPlaybackMode({ ...ctx, quality: capped }), 'hls');
  assert.equal(expectedPlaybackMode({ ...ctx, media: file }), 'direct');
  ctx.media.Part[0].Stream = [{ streamType: 1, videoRangeType: 'DOVI' }];
  assert.equal(expectedPlaybackMode(ctx), 'hls');
});

test('the detail card explains exactly the conversions playbackMode makes', () => {
  const cases = [{}, { audio: null }, { sub: srt }, { sub: ass }, { quality: capped }, { quality: capped, forced: true },
    { media: { ...file, container: 'iso' } }, { media: { ...file, videoCodec: 'HEVC' } }, { audio: dts }, { sub: pgs },
    { refused: true }, { forced: true, audio: dts, sub: pgs }, { forced: true, refused: true }];
  for (const over of cases) {
    const ctx = Object.assign({ quality: original, media: file, audio: aac, sub: null, forced: false, refused: false }, over);
    assert.equal(conversionReason(ctx) !== '', playbackMode(ctx) === 'hls', JSON.stringify(over));
  }
  assert.match(conversionReason(Object.assign({ quality: original, media: file, audio: dts, sub: null }, {})), /DCA audio/);
  assert.match(conversionReason({ quality: original, media: file, audio: aac, sub: pgs }), /Picture subtitles/);
});

test('direct play when the TV can decode the file, and transcode otherwise', () => {
  assert.equal(mode(), 'direct');
  assert.equal(mode({ audio: null, sub: null }), 'direct');
  assert.equal(mode({ audio: { codec: 'AAC' } }), 'direct');
  assert.equal(mode({ sub: srt }), 'direct');
  assert.equal(mode({ sub: ass }), 'direct');
  assert.equal(isEmbeddedText(srt), true);
  assert.equal(isSidecarText(ass), true);

  assert.equal(mode({ quality: capped }), 'hls');
  assert.equal(mode({ quality: capped, forced: true }), 'hls');
  assert.equal(mode({ media: { ...file, container: 'iso' } }), 'hls');
  assert.equal(mode({ media: { ...file, videoCodec: 'HEVC' } }), 'hls');
  assert.equal(mode({ audio: dts }), 'hls');
  assert.equal(audioDirectOk(null), true);
  assert.equal(audioDirectOk(dts), false);
  assert.equal(mode({ sub: pgs }), 'hls');
  assert.equal(mode({ sub: { codec: 'SRT', index: 0 } }), 'hls');
  assert.equal(mode({ refused: true }), 'hls');
  assert.equal(mode({ forced: true, audio: dts, sub: pgs }), 'direct');
  assert.equal(mode({ forced: true, refused: true }), 'direct');
});

test('Dolby Vision without an HDR base is converted even when direct play is forced', () => {
  const dv = {
    ...file,
    Part: [{ Stream: [{ streamType: 1, DOVIPresent: true, DOVIProfile: 5 }] }],
  };
  const hdr = {
    ...file,
    Part: [{ Stream: [{ streamType: 1, DOVIPresent: true, DOVIProfile: 8, DOVIBLCompatID: '1' }] }],
  };
  assert.equal(mode({ media: dv }), 'hls');
  assert.equal(mode({ media: dv, forced: true }), 'hls');
  assert.equal(mode({ media: hdr }), 'direct');
  storeSet('audioExtras', 'all');
  try {
    assert.equal(audioDirectOk(dts), true);
    assert.equal(mode({ audio: dts }), 'direct');
  } finally {
    storeSet('audioExtras', undefined);
  }
});

test('resume uses the server offset only when the caller did not choose one', () => {
  assert.equal(resumeAt(null, 5000), 5000);
  assert.equal(resumeAt(undefined, 5000), 5000);
  assert.equal(resumeAt(0, 5000), 0);
  assert.equal(resumeAt(1200, 5000), 1200);
  assert.equal(resumeAt(null, 0), 0);
  assert.equal(resumeAt(null, undefined), 0);
});

test('a newer open or a closed player drops the late result', () => {
  assert.equal(openIsStale(true, 3, 3), false);
  assert.equal(openIsStale(true, 2, 3), true);
  assert.equal(openIsStale(false, 3, 3), true);
  assert.equal(openIsStale(false, 1, 2), true);
});

test('seek steps grow while the key is held and stop short of the end', () => {
  assert.equal(nextSeekCount(0, 1000, 1699), 1);
  assert.equal(nextSeekCount(4, 1000, 1700), 0);
  assert.deepEqual([0, 2, 3, 7, 8, 15, 16].map(n => seekStepMs(n, false)), [10000, 10000, 30000, 30000, 60000, 60000, 180000]);
  assert.deepEqual([0, 3, 4, 11, 12].map(n => seekStepMs(n, true)), [30000, 30000, 60000, 60000, 180000]);
  assert.equal(clampSeek(0, -1, 10000, 100000), 0);
  assert.equal(clampSeek(50000, 1, 10000, 100000), 60000);
  assert.equal(clampSeek(90000, 1, 30000, 100000), 97000);
  assert.equal(clampSeek(0, 1, 10000, 2000), 0);
  assert.equal(clampSeek(1000, -1, 10000, 0), 0);
});

test('intro and credits markers, including the one that ends the episode', () => {
  const intro = { type: 'intro', startTimeOffset: 1000, endTimeOffset: 20000 };
  const credits = { type: 'credits', startTimeOffset: 500000, endTimeOffset: 590000 };
  const markers = [intro, credits];
  assert.equal(markerAt(markers, 1000), intro);
  assert.equal(markerAt(markers, 18999), intro);
  assert.equal(markerAt(markers, 19000), null);
  assert.equal(markerAt(markers, 999), null);
  assert.equal(markerAt([], 1000), null);
  assert.equal(isFinalCredits(credits, 600000), true);
  assert.equal(isFinalCredits({ type: 'credits', final: true, endTimeOffset: 1000 }, 600000), true);
  assert.equal(isFinalCredits({ type: 'credits', endTimeOffset: 100000 }, 600000), false);
  assert.equal(isFinalCredits(intro, 600000), false);
  assert.equal(skipTarget(credits, 600000), 590000);
  assert.equal(skipTarget({ endTimeOffset: 599000 }, 600000), 597000);
  assert.equal(skipTarget({ endTimeOffset: 1000 }, 600000), 1000);
});

test('version, resume-from-cache, and subtitle track choice', () => {
  const a = { id: 'a' };
  const b = { id: 'b' };
  assert.deepEqual(chosenMedia([a, b], 1, 0), { media: b, index: 1 });
  assert.deepEqual(chosenMedia([a, b], null, 1), { media: b, index: 1 });
  assert.deepEqual(chosenMedia([a, b], 9, 0), { media: a, index: 0 });
  assert.deepEqual(chosenMedia([], 0, 0), { media: null, index: 0 });
  assert.deepEqual(chosenMedia(null, null, 0), { media: null, index: 0 });

  const loaded = { ratingKey: '1', _at: 1000, Media: [{ Part: [{}] }] };
  assert.equal(preloadedUsable(loaded, '1', 1000 + 119999), true);
  assert.equal(preloadedUsable(loaded, '1', 1000 + 120000), false);
  assert.equal(preloadedUsable(loaded, '2', 1000), false);
  assert.equal(preloadedUsable({ ratingKey: '1', _at: 1000, Media: [{}] }, '1', 1000), false);
  assert.equal(preloadedUsable(null, '1', 1000), false);

  const en = { id: 1, codec: 'srt', index: 0, languageCode: 'eng' };
  const en2 = { id: 2, codec: 'srt', index: 1, languageCode: 'en' };
  const el = { id: 3, codec: 'srt', index: 2, key: '/el.srt', languageCode: 'ell' };
  assert.equal(matchTextTrack(
    [{ index: 7, lang: 'eng' }, { index: 8, lang: 'en' }, { index: 9, lang: 'ell' }],
    [en, en2, el], en2,
  ).index, 8);
  assert.equal(matchTextTrack([{ index: 4 }, { index: 5 }], [en, el], el).index, 5);
  assert.equal(matchTextTrack([{ index: 4 }], [en, el], el).index, null);
  const image = { id: 9, codec: 'pgs', index: 0 };
  assert.equal(matchTextTrack([], [image, en], en, [3, 4]).index, 3);
  assert.equal(matchTextTrack([], [image], image, [3]).index, null);
  assert.equal(matchTextTrack([], [], en, []).index, null);

  const ext = { id: 4, codec: 'srt', key: '/a.srt', languageCode: 'eng', forced: false };
  assert.equal(replacementSub([en, ext], { languageCode: 'en', forced: false }), ext);
  assert.equal(replacementSub([en], { languageCode: 'en', forced: true }), en);
  assert.equal(replacementSub([el], { languageCode: 'ja' }), null);

  assert.equal(nextSubtitle([en, el], en, null), null);
  assert.equal(nextSubtitle([en, el], null, el), el);
  assert.equal(nextSubtitle([en], null, el), en);
  assert.equal(nextSubtitle([{ id: 1 }, { id: 2, selected: true }], null, null).id, 2);
  assert.equal(nextSubtitle([], null, null), null);
});

test('text subtitles are preferred, and only picture tracks are burned', () => {
  const eng = (over) => Object.assign({ streamType: 3, languageCode: 'eng', forced: false }, over);
  const pgs = eng({ id: 1, codec: 'pgs', index: 0, selected: true });
  const embedded = eng({ id: 2, codec: 'srt', index: 1 });
  const sidecar = eng({ id: 3, codec: 'srt', index: 2, key: '/library/streams/3' });
  const signs = eng({ id: 4, codec: 'srt', index: 3, key: '/library/streams/4', title: 'Signs & Songs' });
  const forcedPic = eng({ id: 5, codec: 'pgs', index: 4, forced: true });
  const forcedText = eng({ id: 6, codec: 'srt', index: 5, key: '/library/streams/6', forced: true });
  const audio = { streamType: 2, id: 9, codec: 'aac', languageCode: 'eng', selected: true };
  const item = { type: 'movie', ratingKey: 't1' };
  const withStreams = (...subs) => ({ Stream: [audio].concat(subs) });

  storeSet('subLang', undefined);
  storeSet('langByProfile', undefined);
  assert.equal(pickTracks(item, withStreams(pgs, embedded, sidecar, signs)).sub.id, sidecar.id);
  storeSet('subLang', 'en');
  assert.equal(pickTracks(item, withStreams(pgs, embedded, signs, sidecar)).sub.id, sidecar.id);
  assert.equal(pickTracks(item, withStreams(pgs, embedded)).sub.id, embedded.id);
  assert.equal(pickTracks(item, withStreams(forcedPic, forcedText, sidecar), { langs: { sub: 'en', subForced: true } }).sub.id, forcedText.id);
  assert.equal(pickTracks(item, withStreams(forcedPic, sidecar), { langs: { sub: 'en', subForced: true } }).sub.id, forcedPic.id);
  assert.equal(pickTracks(item, withStreams(pgs, sidecar), { subtitleStreamID: pgs.id }).sub.id, pgs.id);
  assert.equal(pickTracks(item, withStreams(pgs, sidecar), { subtitleStreamID: SUBTITLE_OFF }).sub, null);
  const indexZero = eng({ id: 0, codec: 'srt', index: 0, key: '/library/streams/0' });
  assert.equal(pickTracks(item, withStreams(indexZero), { subtitleStreamID: 0 }).sub.id, 0);
  assert.equal(plexSubtitleId(SUBTITLE_OFF), 0);
  assert.equal(plexSubtitleId(0), 0);
  assert.equal(plexSubtitleId(null), 0);
  assert.equal(plexSubtitleId(4), 4);

  const anime = { type: 'movie', ratingKey: 't2', Genre: [{ tag: 'Anime' }] };
  const ja = { streamType: 2, id: 8, codec: 'aac', languageCode: 'jpn', selected: true };
  const elPic = { streamType: 3, id: 20, codec: 'pgs', index: 0, languageCode: 'ell' };
  const elText = { streamType: 3, id: 21, codec: 'srt', index: 1, key: '/el.srt', languageCode: 'ell' };
  storeSet('subLang', undefined);
  assert.equal(pickTracks(anime, { Stream: [ja, elPic, elText] }).sub.id, elText.id);

  const jellyfinText = { id: 30, codec: 'srt', index: 3, key: '/Videos/1/src/Subtitles/3/Stream.srt' };
  assert.equal(shouldBurnSubtitle(null), false);
  assert.equal(shouldBurnSubtitle(sidecar), false);
  assert.equal(shouldBurnSubtitle(embedded), false);
  assert.equal(shouldBurnSubtitle(jellyfinText), false);
  assert.equal(shouldBurnSubtitle(pgs), true);
  const ctx = { quality: original, media: file, audio: aac, forced: false, refused: false };
  assert.equal(subtitleForcesConversion(pgs, ctx), true);
  assert.equal(subtitleForcesConversion(sidecar, ctx), false);
  assert.equal(subtitleForcesConversion(embedded, ctx), false);
  assert.equal(subtitleForcesConversion(pgs, Object.assign({}, ctx, { quality: capped })), false);
  assert.equal(subtitleForcesConversion(pgs, Object.assign({}, ctx, { audio: dts })), false);
  assert.equal(subtitleForcesConversion(pgs, Object.assign({}, ctx, { forced: true })), false);
  assert.equal(subtitleForcesConversion(pgs, Object.assign({}, ctx, { refused: true })), false);

  // HLS with subtitles off must not burn: both sides of the fallback compare are empty.
  assert.equal(burnSubtitleId(null, null), null);
  assert.equal(burnSubtitleId(undefined, undefined), null);
  assert.equal(burnSubtitleId(embedded, null), null);
  assert.equal(burnSubtitleId(embedded, embedded), embedded.id);
  assert.equal(burnSubtitleId(pgs, null), pgs.id);
  assert.equal(burnSubtitleId(sidecar, sidecar), null);
  // Drawn to drawn keeps the session. Leaving or changing a burn reopens it.
  assert.equal(hlsSessionKeeps(null, null), true);
  assert.equal(hlsSessionKeeps(pgs.id, pgs.id), true);
  assert.equal(hlsSessionKeeps(pgs.id, null), false);
  assert.equal(hlsSessionKeeps(null, pgs.id), false);
  assert.equal(hlsSessionKeeps(pgs.id, embedded.id), false);

  assert.equal(hlsCueBase(1500, false), 1000);
  assert.equal(hlsCueBase(1000, false), 1000);
  assert.equal(hlsCueBase(0, false), 0);
  assert.equal(hlsCueBase(1500, true), 1500);
  assert.deepEqual(plexBurnQuery(1, undefined), { audioStreamID: 1, subtitleStreamID: undefined, subtitles: 'none' });
  assert.deepEqual(plexBurnQuery(0, 0), { audioStreamID: 0, subtitleStreamID: 0, subtitles: 'burn' });
  assert.deepEqual(plexBurnQuery(7, 12), { audioStreamID: 7, subtitleStreamID: 12, subtitles: 'burn' });

  const srtBody = '1\n00:00:01,000 --> 00:00:02,000\nHello there\n\n';
  assert.equal(subtitleFormat(srtBody, 'text/plain', 'ass'), 'srt');
  const read = parseSubtitles(srtBody, 'ass', 'application/octet-stream');
  assert.equal(read.length, 1);
  assert.equal(read[0].text, 'Hello there');
  const assBody = '[Script Info]\nScriptType: v4.00+\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:01.00,0:00:02.00,Default,,0,0,0,,Hi\n';
  assert.equal(subtitleFormat(assBody, 'text/srt', 'srt'), 'ass');
  assert.equal(parseSubtitles(assBody, 'srt')[0].text, 'Hi');

  const jfEmbedded = eng({ id: 40, codec: 'srt', index: 0, key: '/Videos/1/src/Subtitles/0/Stream.srt', external: false });
  const jfExternal = eng({ id: 41, codec: 'srt', index: 1, key: '/Videos/1/src/Subtitles/1/Stream.srt', external: true });
  assert.equal(textSubRank(jfExternal), 0);
  assert.equal(textSubRank(jfEmbedded), 1);
  assert.equal(textSubRank(pgs), 2);
  storeSet('subLang', 'en');
  assert.equal(preferredSub([jfEmbedded, jfExternal], jfEmbedded).id, jfExternal.id);
  const signsText = eng({ id: 42, codec: 'srt', index: 2, key: '/signs.srt', external: true, title: 'Signs & Songs' });
  const signsPic = eng({ id: 43, codec: 'pgs', index: 3, title: 'Signs' });
  storeSet('subLang', undefined);
  assert.equal(preferredSub([signsPic, signsText], signsPic).id, signsText.id);
  storeSet('subLang', 'en');
  assert.equal(preferredSub([signsPic, signsText], signsPic).id, signsText.id);

  const oldAudio = { id: 9, streamType: 2, codec: 'aac', languageCode: 'eng', channels: 6, title: 'Main' };
  const newAudio = { id: 9, streamType: 2, codec: 'aac', languageCode: 'eng', channels: 6, title: 'Main' };
  assert.equal(remapStream([newAudio], oldAudio, { jellyfin: false }), newAudio);
  const moved = { id: 4, streamType: 2, codec: 'aac', languageCode: 'eng', channels: 6, title: 'Main' };
  assert.equal(remapStream([moved], oldAudio, { jellyfin: true }), moved);
  assert.equal(remapStream([{ id: 4, streamType: 2, codec: 'ac3', languageCode: 'eng', channels: 6, title: 'Main' }], oldAudio, { jellyfin: true }), null);
  assert.equal(remapStream([sidecar], { id: 3, codec: 'srt', languageCode: 'eng' }, { jellyfin: false }), sidecar);
  const prior = { ...sidecar, external: true, file: '/original.srt' };
  const reusedIndex = { ...prior, file: '/new.srt' };
  const movedFile = { ...prior, id: 8 };
  assert.equal(remapStream([reusedIndex, movedFile], prior, { jellyfin: true }), movedFile);

  const plexItem = toPlex({
    Id: 'movie1', Name: 'Movie', Type: 'Movie',
    MediaSources: [{
      Id: 'version-9', Path: '/media/a.mkv',
      MediaStreams: [
        { Type: 'Subtitle', Index: 0, Codec: 'subrip', Language: 'eng', DisplayTitle: 'English', IsTextSubtitleStream: true, IsExternal: false },
        { Type: 'Subtitle', Index: 1, Codec: 'subrip', Language: 'eng', DisplayTitle: 'English', Title: 'downloaded', Path: '/media/a.en.srt', IsTextSubtitleStream: true, IsExternal: true },
      ],
    }],
  });
  const part = plexItem.Media[0].Part[0];
  assert.equal(part.sourceItemId, 'version-9'); // a Jellyfin version is its own item: MediaSources[].Id
  assert.equal(part.Stream[0].external, false);
  assert.equal(part.Stream[1].external, true);
  assert.equal(part.Stream[1].file, '/media/a.en.srt');
  assert.equal(textSubRank(part.Stream[1]) < textSubRank(part.Stream[0]), true);
});

test('Watch Together jumps only when the friend is far enough', () => {
  assert.equal(togetherNeedsSeek(10000, { positionMs: 10000, seek: true }), false);
  assert.equal(togetherNeedsSeek(0, { positionMs: 1500, seek: true }), false);
  assert.equal(togetherNeedsSeek(0, { positionMs: 1501, seek: true }), true);
  assert.equal(togetherNeedsSeek(0, { positionMs: 2000, paused: true }), false);
  assert.equal(togetherNeedsSeek(0, { positionMs: 2001, paused: true }), true);
  assert.equal(togetherNeedsSeek(4000, { positionMs: 0 }), true);
  assert.equal(togetherNeedsSeek(3900, { positionMs: 0 }), false);
  assert.equal(togetherNeedsSeek(0, { positionMs: 1750 }), true);
  assert.equal(togetherNeedsSeek(0, { positionMs: 1749 }), false);
});

test('legacy Plex 0 still means subtitles off; Jellyfin stream 0 is a real track', async () => {
  const { pickTracks } = await import('../app/js/player/tracks.js');
  const plexPart = { Stream: [{ id: 11, streamType: 2, codec: 'aac' }, { id: 12, streamType: 3, codec: 'srt', key: '/s', selected: true, languageCode: 'eng' }] };
  assert.equal(pickTracks({ type: 'movie' }, plexPart, { subtitleStreamID: 0 }).sub, null);
  const jfPart = { Stream: [{ id: 1, streamType: 2, codec: 'aac' }, { id: 0, streamType: 3, codec: 'srt', key: '/s0', languageCode: 'eng' }] };
  assert.equal(pickTracks({ type: 'movie' }, jfPart, { subtitleStreamID: 0 }).sub.id, 0);
});
