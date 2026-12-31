// The YouTube data this browser holds: channel names, lists of uploads and video details.
// Fetches what is missing or old, and never keeps anything beyond 30 days.

const DAY = 24 * 60 * 60 * 1000;
export const KEEP = 30 * DAY; // YouTube's rule: refresh or delete within 30 days
const RENEW = 20 * DAY; // renew well before that, if the channel is still in use
export const RECENT = 30 * 60 * 1000; // a channel checked less than 30 minutes ago is not checked again
const AT_ONCE = 6;

export async function openCatalogue(cache, now = Date.now) {
  const channels = new Map(); // id -> { id, title, thumbnail, uploads, fetched }
  const lists = new Map(); // channel id -> { id, videos: [ids], next: page token or null, checked }
  const videos = new Map(); // id -> details from youtube.js, plus fetched
  const unavailable = new Set(); // videos YouTube no longer returns

  await loadAndPurge();
  return {
    channels, videos, unavailable, needsCheck, refresh, loadOlder, listFor, ensureChannels, ensureVideos, lastCheck, clear,
  };

  async function loadAndPurge() {
    const stored = await cache.load();
    const limit = now() - KEEP;
    const old = { channels: [], lists: [], videos: [] };
    for (const item of stored.channels) item.fetched > limit ? channels.set(item.id, item) : old.channels.push(item.id);
    for (const item of stored.videos) item.fetched > limit ? videos.set(item.id, item) : old.videos.push(item.id);
    for (const list of stored.lists) {
      // A list with a gap would hide videos silently, so it is dropped and fetched again.
      const complete = list.checked > limit && list.videos.every((id) => videos.has(id));
      complete ? lists.set(list.id, list) : old.lists.push(list.id);
    }
    if (Object.values(old).some((ids) => ids.length)) await cache.write({}, old);
  }

  async function clear() {
    [channels, lists, videos, unavailable].forEach((group) => group.clear());
    await cache.clear();
  }

  function needsCheck(ids) {
    return ids.filter((id) => !(lists.get(id)?.checked > now() - RECENT));
  }

  /** When the least recently checked of these channels was checked, or null if one never was. */
  function lastCheck(ids) {
    const times = ids.map((id) => lists.get(id)?.checked ?? null);
    return times.length && !times.includes(null) ? Math.min(...times) : null;
  }

  /** Channel names and uploads lists. Returns IDs that YouTube does not know. */
  async function ensureChannels(client, ids) {
    const wanted = ids.filter((id) => !(channels.get(id)?.fetched > now() - RENEW));
    if (!wanted.length) return [];
    const { channels: found, notFound } = await client.resolveChannels(wanted.map((id) => ({ id })));
    await remember(found);
    return notFound;
  }

  async function remember(found) {
    const items = found.map((channel) => ({ ...channel, fetched: now() }));
    items.forEach((item) => channels.set(item.id, item));
    await cache.write({ channels: items });
  }

  /** Video details for these IDs, fetching only what is missing, old, or was live when last seen. */
  async function ensureVideos(client, ids) {
    const wanted = [...new Set(ids)].filter((id) => {
      const video = videos.get(id);
      return !video || video.fetched < now() - RENEW || (video.live !== 'none' && video.fetched < now() - RECENT / 2);
    });
    const groups = [];
    for (let i = 0; i < wanted.length; i += 50) groups.push(wanted.slice(i, i + 50));
    await inPool(groups, async (group) => {
      const found = (await client.getVideos(group)).map((video) => ({ ...video, fetched: now() }));
      found.forEach((video) => { videos.set(video.id, video); unavailable.delete(video.id); });
      const gone = group.filter((id) => !found.some((video) => video.id === id));
      gone.forEach((id) => { videos.delete(id); unavailable.add(id); });
      await cache.write({ videos: found }, { videos: gone });
    });
  }

  /**
   * Checks channels for new uploads. Returns messages about channels that failed.
   * A problem that affects everything (no connection, bad key, no quota) stops it with an error.
   */
  async function refresh(client, ids, onProgress = () => {}) {
    const problems = [];
    const unknown = await ensureChannels(client, ids);
    if (unknown.length) problems.push(`${unknown.length} channel${unknown.length > 1 ? 's' : ''} no longer on YouTube`);
    const known = ids.filter((id) => channels.has(id));
    const pages = new Map();
    await inPool(known, async (id) => {
      const page = await client.listUploads(channels.get(id).uploads);
      pages.set(id, page);
      onProgress(pages.size, known.length);
    });
    // Details are fetched for all channels together, which needs far fewer calls.
    const next = new Map([...pages].map(([id, page]) => [id, combine(lists.get(id), page)]));
    await ensureVideos(client, [...next.values()].flatMap((list) => list.videos));
    const changed = [...next].map(([id, list]) => ({ id, videos: list.videos.filter((v) => videos.has(v)), next: list.next, checked: now() }));
    changed.forEach((list) => lists.set(list.id, list));
    await cache.write({ lists: changed });
    return problems;
  }

  // If the newest page touches what is already known, older pages stay valid.
  // Otherwise there may be a gap in between, so the list starts again from the new page.
  function combine(known, page) {
    if (!known || !page.next || !page.videos.some((id) => known.videos.includes(id))) return page;
    return { videos: [...new Set([...page.videos, ...known.videos])], next: known.next };
  }

  /**
   * The videos of these channels, newest first. Stops at the point where one channel's older
   * uploads are not loaded yet. Otherwise that channel would seem to have posted nothing.
   */
  function listFor(ids) {
    let limit = '';
    const found = [];
    for (const id of ids) {
      const list = lists.get(id);
      if (!list) continue;
      for (const videoId of list.videos) found.push(videos.get(videoId));
      const oldest = list.next && videos.get(list.videos.at(-1))?.publishedAt;
      if (oldest && oldest > limit) limit = oldest;
    }
    return {
      videos: found.filter((v) => v && v.publishedAt >= limit).sort((a, b) => b.publishedAt.localeCompare(a.publishedAt)),
      more: ids.some((id) => lists.get(id)?.next),
    };
  }

  /** Fetches older uploads until `enough` says so, asking only the channels that hold the list back. */
  async function loadOlder(client, ids, enough) {
    for (let round = 0; round < 8; round += 1) {
      const open = ids.map((id) => lists.get(id)).filter((list) => list?.next);
      if (!open.length) return;
      const oldest = (list) => videos.get(list.videos.at(-1))?.publishedAt ?? '9';
      open.sort((a, b) => oldest(b).localeCompare(oldest(a)));
      const batch = open.slice(0, AT_ONCE);
      const pages = new Map();
      await inPool(batch, async (list) => {
        try {
          pages.set(list, await client.listUploads(channels.get(list.id).uploads, list.next));
        } catch (error) {
          if (error.reason !== 'invalidPageToken') throw error;
          pages.set(list, null); // the saved position expired: start again from the newest page
        }
      });
      await ensureVideos(client, [...pages.values()].flatMap((page) => page?.videos ?? []));
      const changed = [];
      for (const [list, page] of pages) {
        if (!page) { lists.delete(list.id); await cache.write({}, { lists: [list.id] }); continue; }
        const merged = { ...list, videos: [...new Set([...list.videos, ...page.videos])].filter((v) => videos.has(v)), next: page.next };
        lists.set(list.id, merged);
        changed.push(merged);
      }
      await cache.write({ lists: changed });
      if (enough()) return;
    }
  }
}

async function inPool(items, work) {
  const queue = [...items];
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, queue.length) }, async () => {
    while (queue.length) await work(queue.shift());
  }));
}
