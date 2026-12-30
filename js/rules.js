// Decides whether a video is a Short, a live stream or a normal video.
// This file has no connection to YouTube or to the page, so it can be tested alone.
//
// Guiding principle: a normal video must never be hidden by mistake.
// Whenever a fact is missing or doubtful, the video is shown.

// Dates and limits come from https://support.google.com/youtube/answer/15424877
const THREE_MINUTE_SHORTS_START = Date.parse('2024-10-15T00:00:00Z');
const MUSIC_CHANNELS_INCLUDED_FROM = Date.parse('2025-12-08T00:00:00Z');
const MUSIC_CATEGORY = '10';

/**
 * @param video { live, durationSeconds, width, height, publishedAt, categoryId }
 *   Unknown values are null.
 * @returns {{ kind: 'normal'|'short'|'live'|'upcoming', reason: string }}
 */
export function classify(video) {
  if (video.live === 'live') return { kind: 'live', reason: 'live now' };
  if (video.live === 'upcoming') return { kind: 'upcoming', reason: 'not started yet' };

  const { width, height, durationSeconds: seconds } = video;
  if (!width || !height) return normal('shape unknown');
  if (width > height) return normal('wider than tall');
  if (!seconds) return normal('length unknown');

  const published = Date.parse(video.publishedAt);
  if (Number.isNaN(published)) return normal('date unknown');

  const limit = published < THREE_MINUTE_SHORTS_START ? 60 : 180;
  if (seconds > limit) return normal(`square or vertical, but longer than ${limit} s`);

  // Until 8 December 2025, YouTube kept 1 to 3 minute vertical videos from music
  // channels as normal videos. The API does not say which channels those are, so
  // the "Music" category is used as the closest available sign.
  if (seconds > 60 && published < MUSIC_CHANNELS_INCLUDED_FROM && video.categoryId === MUSIC_CATEGORY) {
    return normal('music video from before December 2025');
  }

  return { kind: 'short', reason: `${width === height ? 'square' : 'vertical'}, at most ${limit} s` };
}

function normal(reason) {
  return { kind: 'normal', reason };
}

/** Applies a feed's two switches. Both are off by default. */
export function isHidden(kind, { showShorts = false, showLive = false } = {}) {
  if (kind === 'short') return !showShorts;
  if (kind === 'live' || kind === 'upcoming') return !showLive;
  return false;
}
