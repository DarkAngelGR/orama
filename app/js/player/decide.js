// Pure playback decisions shared by the player screen. No DOM, no network.
import * as lang from '../util/lang.js';
import { TEXT_SUBS, dvWithoutFallback, streamsOf } from './options.js';
export { hlsCueBase, plexBurnQuery } from './options.js';
import { NATIVE_AUDIO, audioPlayable } from './tracks.js';
import { isWebOS } from '../platform/tizen.js';
import { webosDirect, webosAudioSwitch } from './caps.js';

// What a 2022 Samsung (Tizen 6.5) decodes natively. No DTS on 2018+ models.
export const DIRECT = {
  container: { mp4: 1, m4v: 1, mov: 1, mkv: 1, webm: 1, ts: 1, mpegts: 1, avi: 1 },
  video: { h264: 1, hevc: 1, vp9: 1, av1: 1, mpeg4: 1, mpeg2video: 1, vc1: 1 },
  audio: NATIVE_AUDIO,
};

export function isEmbeddedText(sub) {
  return !!sub && sub.index != null && !sub.key && !!TEXT_SUBS[sub.codec];
}

// External .srt/.ass/.vtt files: the player fetches and draws these itself.
export function isSidecarText(sub) {
  return !!sub && !!sub.key && !!TEXT_SUBS[sub.codec];
}

// No audio stream still counts: the file can play without one.
export function audioDirectOk(audio) {
  return !audio || audioPlayable(audio);
}

// 'direct' plays the file. 'hls' asks the server to convert.
// `forced` is Force direct play. `refused` is a file the TV already rejected.
// A quality cap or Dolby Vision with no HDR underneath always converts, even when forced.
export function playbackMode({ quality, media, audio, sub, forced, refused }) {
  if (quality.kbps) return 'hls';
  if (dvWithoutFallback(media)) return 'hls';
  if (forced) return 'direct';
  if (refused) return 'hls';
  const webos = isWebOS();
  const caps = webos ? webosDirect() : DIRECT;
  let directOk = caps.container[media.container] && caps.video[media.videoCodec] && audioDirectOk(audio);
  // webOS <video> can't show subtitles inside the file, and may not switch audio.
  if (webos && audio && !webosAudioSwitch()) {
    const all = streamsOf(media && media.Part && media.Part[0], 2);
    if (all.length > 1 && all[0] !== audio) directOk = false;
  }
  const subsOk = !sub || isSidecarText(sub) || (!webos && isEmbeddedText(sub));
  return directOk && subsOk ? 'direct' : 'hls';
}

// The detail card must wait for stream metadata even when direct play is
// forced. A Dolby Vision stream without a fallback still needs conversion.
export function expectedPlaybackMode(ctx) {
  const { quality, media } = ctx;
  const part = media.Part && media.Part[0];
  if (quality.kbps || dvWithoutFallback(media)) return 'hls';
  if (!media.container || !media.videoCodec || !part || !Array.isArray(part.Stream)) return null;
  return playbackMode(ctx);
}

// Why playbackMode() converts, in one sentence, from the same inputs. '' when
// it plays directly (or Force direct play has the last word).
export function conversionReason({ quality, media, audio, sub, forced, refused }) {
  if (quality.kbps) return 'Quality is set to ' + quality.label + ', so the server converts the picture.';
  if (dvWithoutFallback(media)) return 'Dolby Vision without an HDR fallback: the server converts the picture for this TV.';
  if (forced) return '';
  if (refused) return 'This TV refused the file before, so the server converts it.';
  const webos = isWebOS();
  const caps = webos ? webosDirect() : DIRECT;
  const up = s => String(s || '?').toUpperCase();
  if (!caps.container[media.container]) return 'This TV can\'t open ' + up(media.container) + ' files directly.';
  if (!caps.video[media.videoCodec]) return 'This TV can\'t decode ' + up(media.videoCodec) + ' video.';
  if (!audioDirectOk(audio)) return up(audio.codec) + ' audio is set to convert (Settings › Audio formats).';
  if (webos && audio && !webosAudioSwitch()) {
    const all = streamsOf(media && media.Part && media.Part[0], 2);
    if (all.length > 1 && all[0] !== audio) return 'This TV plays only the first audio track directly.';
  }
  if (sub && !isSidecarText(sub)) {
    if (isEmbeddedText(sub)) { if (webos) return 'This TV can\'t show subtitles inside the file, so the server adds them.'; }
    else return 'Picture subtitles are burned into the video.';
  }
  return '';
}

// Picture subtitles have to be burned into the picture. Text, including text
// inside the file, is drawn by Orama, so a conversion for audio, quality, a
// refused file or Dolby Vision can still copy the video.
export function shouldBurnSubtitle(sub) {
  return !!sub && !isSidecarText(sub) && !isEmbeddedText(sub);
}

// Stream id burned into this HLS session, or null when the picture stays clean.
// Off is not a burn: a missing selection must not match an empty fallback.
export function burnSubtitleId(sub, burnFallback) {
  if (!sub) return null;
  if (shouldBurnSubtitle(sub)) return sub.id;
  // Only embedded text that we failed to read. A sidecar is never burned this way.
  if (sub === burnFallback && isEmbeddedText(sub)) return sub.id;
  return null;
}

// Drawn tracks both burn nothing, so switching them keeps the session.
// Any change in the burned id (including clearing it) has to reopen.
export function hlsSessionKeeps(sessionBurnId, nextBurnId) {
  return sessionBurnId === nextBurnId;
}

// True only when this picture track is what forces a conversion. A file that
// already has to convert (quality cap, audio, Dolby Vision, a refused file)
// does not get the tag, and neither does Force direct play.
export function subtitleForcesConversion(sub, ctx) {
  if (!shouldBurnSubtitle(sub)) return false;
  const rest = Object.assign({}, ctx, { sub: null });
  return playbackMode(rest) === 'direct' && playbackMode(Object.assign({}, rest, { sub })) === 'hls';
}

// offset null/undefined means "resume from the server". 0 is a real start.
export function resumeAt(offset, viewOffset) {
  return offset == null ? (viewOffset || 0) : offset;
}

export function openIsStale(alive, gen, openGen) {
  return !alive || gen !== openGen;
}

// Presses closer than 700 ms grow the jump. A pause starts again at the small step.
export function nextSeekCount(count, lastAt, now) {
  return now - lastAt < 700 ? count + 1 : 0;
}

export function seekStepMs(count, big) {
  return big ? (count < 4 ? 30000 : count < 12 ? 60000 : 180000)
    : count < 3 ? 10000 : count < 8 ? 30000 : count < 16 ? 60000 : 180000;
}

// Stay 3 s off the end so a jump can't trip the credits-finished path by itself.
export function clampSeek(from, dir, step, duration) {
  return Math.max(0, Math.min(duration - 3000, from + dir * step));
}

export function markerAt(markers, ms) {
  for (let i = 0; i < markers.length; i++) {
    const x = markers[i];
    if (ms >= x.startTimeOffset && ms < x.endTimeOffset - 1000) return x;
  }
  return null;
}

export function isFinalCredits(m, duration) {
  return m.type === 'credits' && (m.final || m.endTimeOffset >= duration - 15000);
}

export function skipTarget(m, duration) {
  return Math.min(m.endTimeOffset, duration - 3000);
}

// The version picked on the detail page, else the one remembered, else the first.
export function chosenMedia(medias, mediaIndex, remembered) {
  const list = medias || [];
  const media = list[mediaIndex == null ? remembered : mediaIndex] || list[0] || null;
  return { media, index: Math.max(0, list.indexOf(media)) };
}

// Details fetched moments ago, with a real file, can skip another metadata trip.
export function preloadedUsable(preloaded, ratingKey, now) {
  return !!(preloaded && preloaded.ratingKey === ratingKey && now - (preloaded._at || 0) < 120000 &&
    (preloaded.Media || []).some(m => m.Part && m.Part[0]));
}

// Which AVPlay text track is this subtitle? By language when the TV reports
// languages, else by position. The fallback list is the raw track entries
// (not their .index), matching what selectText already receives.
export function matchTextTrack(textTracks, embedded, sub, avText) {
  const tracks = textTracks || [];
  const list = embedded || [];
  let trace = null;
  if (tracks.length && tracks.some(t => t.lang)) {
    const want = lang.ofStream(sub);
    const sameTracks = tracks.filter(t => lang.key(t.lang) === want);
    if (sameTracks.length) {
      const samePlex = list.filter(s => lang.ofStream(s) === want);
      const pos = Math.max(0, samePlex.indexOf(sub));
      trace = { want, pos, count: sameTracks.length };
      return { index: (sameTracks[pos] || sameTracks[0]).index, trace };
    }
  }
  if (tracks.length === list.length) {
    const hit = tracks[list.indexOf(sub)];
    return { index: hit ? hit.index : null, trace };
  }
  const pos = list.filter(isEmbeddedText).indexOf(sub);
  const t = avText || [];
  return { index: pos >= 0 && t[pos] != null ? t[pos] : null, trace };
}

// The same track after a metadata refresh. Plex ids survive a re-read.
// Jellyfin renumbers, so prefer an external file's path when it is available.
function streamAttrs(s) {
  return [
    s.streamType || '',
    String(s.codec || '').toLowerCase(),
    lang.ofStream(s),
    String(s.title || ''),
    s.forced ? 1 : 0,
    s.external ? 1 : 0,
    s.streamType === 2 ? (s.channels || 0) : '',
  ].join('\n');
}

export function remapStream(streams, old, { jellyfin = false } = {}) {
  if (!old) return null;
  const list = streams || [];
  if (!jellyfin) return list.find(s => String(s.id) === String(old.id)) || null;
  if (old.external && old.file) {
    const file = list.find(s => s.external && s.file === old.file);
    if (file) return file;
  }
  const want = streamAttrs(old);
  const same = list.filter(s => streamAttrs(s) === want);
  // Two identical tracks: keep the one with the same index if it is still there.
  return same.find(s => String(s.id) === String(old.id)) || same[0] || null;
}

// Same language after Plex re-reads the folder. Prefer the external file.
export function replacementSub(texts, old) {
  const want = lang.ofStream(old);
  const same = (texts || []).filter(t => lang.ofStream(t) === want);
  return same.find(t => t.key && !!t.forced === !!old.forced) || same.find(t => t.key) || same[0] || null;
}

// Green button: off, or back on with the last track (else the server's, else the first).
export function nextSubtitle(texts, current, last) {
  if (current) return null;
  return (last && texts.indexOf(last) >= 0 && last) || (texts || []).find(s => s.selected) || (texts || [])[0] || null;
}

// Watch Together: whether a friend's position is far enough to jump.
export function togetherNeedsSeek(positionMs, remote) {
  const diff = (positionMs - remote.positionMs) / 1000;
  return remote.seek ? Math.abs(diff) > 1.5 : remote.paused ? Math.abs(diff) > 2 : (diff >= 4 || diff <= -1.75);
}
