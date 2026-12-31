// The owner's own data: feeds, channel assignments, saved videos, watched marks, settings.
// This file has no connection to YouTube, to storage or to the page, so it can be tested alone.
//
// Every value is kept as { is: <value>, changed: <time> }. When two copies are combined,
// each value is compared separately and the most recent change wins. Nothing is ever removed:
// a deleted feed is marked as deleted, otherwise another device would bring it back.
//
// YouTube titles must never be stored here (see HANDOFF.md). A channel's "label" may only
// come from the owner's own Takeout file.

export const VERSION = 1;
export const SPECIAL_VIEWS = ['all', 'unsorted', 'channel', 'search'];

const SWITCHES = { showShorts: 'boolean', showLive: 'boolean' };
const CHANNEL = /^UC[\w-]{22}$/;
const VIDEO = /^[\w-]{11}$/;
const FEED = /^f-[a-z0-9]{8,36}$/;
const VIEW = new RegExp(`^(${SPECIAL_VIEWS.join('|')})$`);

// A shape is a value type, a list of named parts, or [allowed IDs, shape of each item].
const SHAPE = {
  feeds: [FEED, { name: 'string', order: 'number', deleted: 'boolean', ...SWITCHES }],
  channels: [CHANNEL, { followed: 'boolean', label: 'string', feeds: [FEED, 'boolean'] }],
  saved: [VIDEO, 'boolean'],
  watched: [VIDEO, 'boolean'],
  views: [VIEW, SWITCHES],
  settings: { hideWatched: 'boolean', lastSignIn: 'string', googleClientId: 'string' },
};

export const emptyLibrary = () => clean({});

// ---------- Reading a file or stored copy ----------

/** Keeps only what is understood, so that a damaged or foreign file cannot break the app. */
export function clean(value, shape = SHAPE) {
  if (typeof shape === 'string') {
    const time = Date.parse(value?.changed);
    if (typeof value?.is !== shape || Number.isNaN(time)) return undefined;
    return { is: value.is, changed: new Date(time).toISOString() };
  }
  const source = value && typeof value === 'object' ? value : {};
  const result = {};
  for (const [name, inner] of parts(shape, source)) {
    const kept = clean(Object.hasOwn(source, name) ? source[name] : undefined, inner);
    if (kept === undefined || (Array.isArray(shape) && isEmpty(kept))) continue;
    result[name] = kept;
  }
  return result;
}

/** Reads an exported file. Throws a plain message if it is not one. */
export function readBackup(text) {
  let file;
  try {
    file = JSON.parse(text);
  } catch {
    throw new Error('This file could not be read. Choose a file exported by Videnda.');
  }
  if (file?.app !== 'videnda') throw new Error('This is not a Videnda file.');
  if (!(file.version <= VERSION)) throw new Error('This file comes from a newer version of Videnda. Reload the app and try again.');
  return clean(file);
}

/** The text of the sync file. The same library always gives the same text. */
export function writeFile(lib) {
  return `${JSON.stringify({ app: 'videnda', version: VERSION, ...sortKeys(clean(lib)) }, null, 1)}\n`
    // One line per value, which is easier to read and makes the file much smaller.
    .replace(/\{\n\s+"is": (.*),\n\s+"changed": (".*")\n\s+\}/g, '{ "is": $1, "changed": $2 }');
}

/** The text of an exported backup: the same, but without the Google client ID. */
export function writeBackup(lib) {
  const { googleClientId, ...settings } = lib.settings;
  return writeFile({ ...lib, settings });
}

// ---------- Combining two copies ----------

/** The most recent change of each value wins. The result does not depend on the order of a and b. */
export function merge(a, b, shape = SHAPE) {
  if (a === undefined) return b;
  if (b === undefined) return a;
  if (typeof shape === 'string') {
    if (a.changed !== b.changed) return a.changed > b.changed ? a : b;
    return JSON.stringify(a.is) >= JSON.stringify(b.is) ? a : b; // same instant: both devices must choose alike
  }
  const result = {};
  for (const [name, inner] of parts(shape, { ...a, ...b })) {
    const value = merge(a[name], b[name], inner);
    if (value !== undefined) result[name] = value;
  }
  return result;
}

/** Returns to an earlier backup. It counts as a new change, so other devices follow. */
export function replaceWith(current, backup, now = new Date()) {
  const result = replaceParts(current, backup, SHAPE, now);
  result.settings.lastSignIn = merge(current.settings.lastSignIn, backup.settings.lastSignIn, 'string'); // a fact, not a choice
  if (!result.settings.lastSignIn) delete result.settings.lastSignIn;
  for (const id of Object.keys(result.feeds)) {
    if (!backup.feeds[id]) set(result, ['feeds', id, 'deleted'], true, now);
  }
  return result;
}

function replaceParts(current, backup, shape, now) {
  if (typeof shape === 'string') {
    if (!backup) return current && shape === 'boolean' ? change(current, false, now) : current;
    return change(current, backup.is, now);
  }
  const result = {};
  for (const [name, inner] of parts(shape, { ...current, ...backup })) {
    const value = replaceParts(current?.[name], backup?.[name], inner, now);
    if (value !== undefined) result[name] = value;
  }
  return result;
}

// ---------- Changing one value ----------

/** set(lib, ['saved', videoId], true). Returns false if nothing changed. */
export function set(lib, path, is, now = new Date()) {
  const last = path.at(-1);
  const place = path.slice(0, -1).reduce((part, name) => (part[name] ??= {}), lib);
  const before = place[last];
  place[last] = change(before, is, now);
  return place[last] !== before;
}

function change(before, is, now) {
  if (before && before.is === is) return before;
  // A device with a slow clock must still be able to change something set by the other one.
  const after = before ? Date.parse(before.changed) + 1 : 0;
  return { is, changed: new Date(Math.max(now.getTime(), after)).toISOString() };
}

// ---------- Reading ----------

export const get = (lib, ...path) => path.reduce((part, name) => part?.[name], lib)?.is;
export const isSaved = (lib, id) => get(lib, 'saved', id) === true;
export const isWatched = (lib, id) => get(lib, 'watched', id) === true;
export const isFollowed = (lib, id) => get(lib, 'channels', id, 'followed') === true;

export function listFeeds(lib) {
  return Object.keys(lib.feeds)
    .filter((id) => get(lib, 'feeds', id, 'deleted') !== true)
    .map((id) => ({ id, name: get(lib, 'feeds', id, 'name') || 'Unnamed feed', order: get(lib, 'feeds', id, 'order') ?? 0 }))
    .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
}

export const followedChannels = (lib) => Object.keys(lib.channels).filter((id) => isFollowed(lib, id));

/** IDs of the feeds a channel is in, without deleted feeds. */
export function feedsOf(lib, channelId) {
  return listFeeds(lib).map(({ id }) => id).filter((id) => get(lib, 'channels', channelId, 'feeds', id) === true);
}

/** view is 'all', 'unsorted' or a feed ID. */
export function channelsIn(lib, view) {
  const channels = followedChannels(lib);
  if (view === 'all') return channels;
  if (view === 'unsorted') return channels.filter((id) => feedsOf(lib, id).length === 0);
  return channels.filter((id) => get(lib, 'channels', id, 'feeds', view) === true);
}

/** Saved videos, most recently saved first. */
export function savedVideos(lib) {
  return Object.keys(lib.saved)
    .filter((id) => isSaved(lib, id))
    .sort((a, b) => lib.saved[b].changed.localeCompare(lib.saved[a].changed));
}

/** The Shorts and live switches of a feed or of a special view. Both are off unless switched on. */
export function switchesOf(lib, view) {
  const path = switchPath(view);
  return { showShorts: get(lib, ...path, 'showShorts') === true, showLive: get(lib, ...path, 'showLive') === true };
}
export const switchPath = (view) => [SPECIAL_VIEWS.includes(view) ? 'views' : 'feeds', view];

export function addFeed(lib, name) {
  const id = `f-${crypto.randomUUID()}`.replaceAll('-', '').replace(/^f/, 'f-');
  const last = listFeeds(lib).at(-1)?.order ?? 0;
  set(lib, ['feeds', id, 'name'], name);
  set(lib, ['feeds', id, 'order'], last + 1);
  return id;
}

/** Moves a feed up (-1) or down (+1). */
export function moveFeed(lib, id, step) {
  const ids = listFeeds(lib).map((feed) => feed.id);
  const from = ids.indexOf(id);
  const to = from + step;
  if (from < 0 || to < 0 || to >= ids.length) return;
  ids.splice(to, 0, ids.splice(from, 1)[0]);
  ids.forEach((feedId, i) => set(lib, ['feeds', feedId, 'order'], i + 1));
}

// ---------- Small helpers ----------

function parts(shape, source) {
  if (!Array.isArray(shape)) return Object.entries(shape);
  const [allowed, inner] = shape;
  return Object.keys(source).filter((name) => allowed.test(name)).map((name) => [name, inner]);
}

// Empty objects inside an item (such as "feeds": {}) do not make the item worth keeping.
const isEmpty = (value) => !('changed' in value) && Object.values(value).every((v) => isEmpty(v));

function sortKeys(value) {
  if (!value || typeof value !== 'object') return value;
  if ('changed' in value) return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, sortKeys(value[key])]));
}
