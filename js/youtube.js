// Everything that depends on YouTube is in this file.
// If YouTube changes something, this should be the only place to repair.

const API = 'https://www.googleapis.com/youtube/v3/';
const PAGE = 50; // most items YouTube returns per call
const MAX_BOX = '720'; // equal width and height, so the answer reveals the video's shape

export class YouTubeError extends Error {
  constructor(message, reason) {
    super(message);
    this.reason = reason;
  }
}

/**
 * Pass { key } for public data, or { token } from sign-in for the owner's subscriptions.
 * `calls` counts requests, and each one costs 1 quota unit.
 */
export function createClient({ key, token }) {
  const client = { calls: 0, resolveChannels, listUploads, listPlaylistVideoIds, getVideos, listSubscriptions };
  // These go in a header, so that they never appear in a web address.
  const headers = token ? { Authorization: `Bearer ${token}` } : { 'X-Goog-Api-Key': key };
  return client;

  async function get(resource, params) {
    client.calls += 1;
    let response;
    try {
      response = await fetch(`${API}${resource}?${new URLSearchParams(params)}`, { headers });
    } catch {
      throw new YouTubeError('YouTube could not be reached. Check the connection or pause browser extensions for this site.', 'network');
    }
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw explainApiError(response.status, body.error);
    return body;
  }

  /** Accepts the output of parseChannel. Returns { channels, notFound }. */
  async function resolveChannels(wanted) {
    const part = 'snippet,contentDetails';
    const ids = wanted.filter((w) => w.id).map((w) => w.id);
    const handles = wanted.filter((w) => w.handle).map((w) => w.handle);
    const items = [];
    for (const group of chunk(ids, PAGE)) {
      items.push(...((await get('channels', { part, id: group.join(','), maxResults: PAGE })).items ?? []));
    }
    const notFound = ids.filter((id) => !items.some((item) => item.id === id));
    for (const handle of handles) {
      const found = (await get('channels', { part, forHandle: handle })).items ?? [];
      if (found.length) items.push(...found);
      else notFound.push(handle);
    }
    const channels = new Map();
    for (const item of items) {
      channels.set(item.id, {
        id: item.id,
        title: item.snippet.title,
        thumbnail: item.snippet.thumbnails?.default?.url ?? null,
        uploads: item.contentDetails.relatedPlaylists.uploads,
      });
    }
    return { channels: [...channels.values()], notFound };
  }

  /** One page of a channel's uploads. Returns { videos: [ids], next: page token or null }. */
  async function listUploads(playlistId, pageToken) {
    const params = { part: 'contentDetails', playlistId, maxResults: PAGE };
    if (pageToken) params.pageToken = pageToken;
    try {
      const page = await get('playlistItems', params);
      return { videos: (page.items ?? []).map((item) => item.contentDetails.videoId), next: page.nextPageToken ?? null };
    } catch (error) {
      if (error.reason === 'playlistNotFound') return { videos: [], next: null }; // the channel has no uploads
      throw error;
    }
  }

  /** Used only by the archived feasibility test. */
  async function listPlaylistVideoIds(playlistId, limit = PAGE) {
    const ids = [];
    let pageToken = '';
    do {
      const params = { part: 'contentDetails', playlistId, maxResults: PAGE };
      if (pageToken) params.pageToken = pageToken;
      const page = await get('playlistItems', params);
      ids.push(...(page.items ?? []).map((item) => item.contentDetails.videoId));
      pageToken = page.nextPageToken;
    } while (pageToken && ids.length < limit);
    return ids.slice(0, limit);
  }

  /** Needs a token. Returns [{ id, title }]. */
  async function listSubscriptions() {
    const found = new Map(); // a channel could appear twice if the list changes while it is read
    let pageToken = '';
    do {
      const params = { part: 'snippet', mine: true, order: 'alphabetical', maxResults: PAGE };
      if (pageToken) params.pageToken = pageToken;
      const page = await get('subscriptions', params);
      for (const { snippet } of page.items ?? []) {
        found.set(snippet.resourceId.channelId, { id: snippet.resourceId.channelId, title: snippet.title });
      }
      pageToken = page.nextPageToken;
    } while (pageToken);
    return [...found.values()];
  }

  async function getVideos(ids) {
    const videos = [];
    for (const group of chunk(ids, PAGE)) {
      const page = await get('videos', {
        part: 'snippet,contentDetails,status,liveStreamingDetails,player',
        id: group.join(','),
        maxHeight: MAX_BOX,
        maxWidth: MAX_BOX,
      });
      videos.push(...(page.items ?? []).map(readVideo));
    }
    return videos;
  }
}

/** Keeps only the facts the app needs. Unknown values become null. */
export function readVideo(item) {
  const { snippet = {}, contentDetails = {}, player = {}, status = {}, liveStreamingDetails } = item;
  return {
    id: item.id,
    title: snippet.title ?? '',
    channelId: snippet.channelId ?? null,
    channelTitle: snippet.channelTitle ?? '',
    publishedAt: snippet.publishedAt ?? '',
    categoryId: snippet.categoryId ?? null,
    live: snippet.liveBroadcastContent ?? 'none',
    finishedStream: Boolean(liveStreamingDetails?.actualEndTime),
    durationSeconds: parseDuration(contentDetails.duration),
    width: Number(player.embedWidth) || null,
    height: Number(player.embedHeight) || null,
    embeddable: status.embeddable !== false,
    thumbnail: snippet.thumbnails?.medium?.url ?? snippet.thumbnails?.default?.url ?? null,
  };
}

/** "PT1H2M3S" becomes 3723. Missing or zero lengths become null. */
export function parseDuration(text) {
  const match = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(text ?? '');
  if (!match) return null;
  const [days, hours, minutes, seconds] = match.slice(1).map((n) => Number(n ?? 0));
  return days * 86400 + hours * 3600 + minutes * 60 + seconds || null;
}

/** Reads a channel address, ID or handle, or a line of the Takeout file. Returns null if it is none of these. */
export function parseChannel(text) {
  const id = /(?:^"?|\/channel\/)(UC[\w-]{22})(?=$|[/?#",;\t])/.exec(text.trim());
  if (id) return { id: id[1] };
  const handle = /(?:^|youtube\.com\/)(@[^\s/?#]+)/i.exec(text.trim());
  if (!handle) return null;
  try {
    return { handle: decodeURIComponent(handle[1]) };
  } catch {
    return null;
  }
}

/** Reads a video address or a video ID. Returns null if it is neither. */
export function parseVideoId(text) {
  const match = /(?:^|youtu\.be\/|[?&]v=|\/(?:shorts|live|embed)\/)([\w-]{11})(?=$|[?&#/])/.exec(text.trim());
  return match ? match[1] : null;
}

/** Reads the Takeout file. Returns [{ id, label }], whatever language the headings are in. */
export function parseTakeout(text) {
  return text.split(/\r?\n/).flatMap((line) => {
    const id = parseChannel(line)?.id;
    if (!id) return [];
    const last = /,\s*("(?:[^"]|"")*"|[^,]*)\s*$/.exec(line)?.[1] ?? '';
    const label = last.replace(/^"|"$/g, '').replaceAll('""', '"');
    return [{ id, label: /^UC[\w-]{22}$|^https?:/.test(label) ? '' : label }];
  });
}

export const watchUrl = (videoId) => `https://www.youtube.com/watch?v=${videoId}`;
export const channelUrl = (channelId) => `https://www.youtube.com/channel/${channelId}`;
export const searchUrl = (words) => `https://www.youtube.com/results?${new URLSearchParams({ search_query: words })}`;

function explainApiError(status, error) {
  const detail = error?.details?.find((d) => d.reason)?.reason;
  const reason = detail ?? error?.errors?.[0]?.reason ?? `HTTP ${status}`;
  const messages = {
    API_KEY_INVALID: 'The API key is not valid. Check that it was copied completely.',
    API_KEY_HTTP_REFERRER_BLOCKED: 'The API key does not allow this website. Check its website restriction in Google Cloud.',
    API_KEY_SERVICE_BLOCKED: 'The API key is not allowed to use the YouTube Data API. Check its API restriction in Google Cloud.',
    SERVICE_DISABLED: 'The YouTube Data API v3 is not enabled in the Google Cloud project.',
    quotaExceeded: 'The daily YouTube allowance is used up. It resets at midnight, Pacific time.',
    rateLimitExceeded: 'YouTube received too many requests at once. Wait a minute and try again.',
    playlistNotFound: 'YouTube could not find this list of videos.',
    subscriptionForbidden: 'This account may not read the subscriptions. Check that you chose the right account.',
    youtubeSignupRequired: 'The account you chose has no YouTube channel. Try again with the account that holds your subscriptions.',
  };
  return new YouTubeError(messages[reason] ?? `YouTube refused the request (${reason}).`, reason);
}

function chunk(list, size) {
  const groups = [];
  for (let i = 0; i < list.length; i += size) groups.push(list.slice(i, i + size));
  return groups;
}

// ---------- Player ----------

let playerCode;

function loadPlayerCode() {
  playerCode ??= new Promise((resolve, reject) => {
    window.onYouTubeIframeAPIReady = () => resolve(window.YT);
    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    script.onerror = () => {
      playerCode = undefined; // allows another try
      script.remove();
      reject(new YouTubeError('The YouTube player could not be loaded. Check the connection or pause browser extensions for this site.', 'network'));
    };
    document.head.append(script);
  });
  return playerCode;
}

/**
 * Replaces `element` with a YouTube player. `on` can hold ready, state and error functions.
 * Returns null if `stillWanted` says that the owner has already left the screen.
 */
export async function createPlayer(element, videoId, on = {}, stillWanted = () => true) {
  const YT = await loadPlayerCode();
  if (!stillWanted()) return null;
  const states = { '-1': 'not started', 0: 'ended', 1: 'playing', 2: 'paused', 3: 'loading', 5: 'ready to play' };
  return new YT.Player(element, {
    videoId,
    playerVars: { rel: 0, playsinline: 1, origin: window.location.origin },
    events: {
      onReady: () => on.ready?.(),
      onStateChange: (event) => on.state?.(states[event.data] ?? String(event.data)),
      onError: (event) => on.error?.(explainPlayerError(event.data)),
    },
  });
}

export function explainPlayerError(code) {
  if (code === 100) return 'This video was removed or made private.';
  if (code === 101 || code === 150) return "The channel doesn't allow playback outside YouTube. Use \"Open in YouTube\".";
  if (code === 153) return 'YouTube could not identify the app (error 153). Check privacy extensions for this site.';
  return `Playback failed (error ${code}). Try "Open in YouTube", or pause browser extensions for this site.`;
}
