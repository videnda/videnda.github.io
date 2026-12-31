// Starts the app, keeps the current state and decides which screen to show.
import { get, listFeeds, channelsIn, set } from './library.js';
import { loadLibrary, onLibraryChangedElsewhere, openCache, saveLibrary, settings } from './storage.js';
import { openCatalogue } from './catalogue.js';
import { createClient, YouTubeError } from './youtube.js';
import { h, link } from './dom.js';
import { channelView, feedView, savedView, searchView } from './view-lists.js';
import { watchView } from './view-watch.js';
import { channelsView } from './view-channels.js';
import { settingsView } from './view-settings.js';

const $ = (id) => document.getElementById(id);
const positions = new Map(); // where each screen was scrolled to, and how many videos it showed
let leave = () => {}; // stops the player when leaving the video screen
let shown = null;
let noticeTimer;

const app = {
  lib: loadLibrary(),
  catalogue: await openCatalogue(await openCache()),
  settings,

  /** Changes one or more values, for example change([['saved', id], true]). */
  change(...changes) {
    for (const [path, value] of changes) set(app.lib, path, value);
    app.save();
  },
  save() {
    try {
      app.lib = saveLibrary(app.lib);
    } catch {
      app.notify('This change could not be stored: the browser refused or is full. Export a backup in Settings.', true);
    }
    showMenus();
  },

  client() {
    const key = settings.read(settings.apiKey);
    if (!key) throw new YouTubeError('Add your YouTube API key in Settings first.', 'noKey');
    return createClient({ key });
  },

  notify(text, isBad = false) {
    const notice = $('notice');
    notice.textContent = text;
    notice.classList.toggle('bad', isBad);
    notice.hidden = !text;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => { notice.hidden = true; }, isBad ? 12000 : 5000);
  },

  /** The current name of a channel, from YouTube, or else from the Takeout file. */
  channelName(id, video) {
    return app.catalogue.channels.get(id)?.title || video?.channelTitle || get(app.lib, 'channels', id, 'label') || 'Unknown channel';
  },

  /** What the current screen should remember for when the owner comes back to it. */
  position() {
    if (!positions.has(shown)) positions.set(shown, {});
    return positions.get(shown);
  },
  render,
};

const SCREENS = {
  feed: (id) => feedView(app, id),
  channel: (id) => channelView(app, id),
  watch: (id) => watchView(app, id),
  saved: () => savedView(app),
  search: (words) => searchView(app, words),
  channels: (filter) => channelsView(app, filter),
  settings: () => settingsView(app),
};

function currentPlace() {
  const [screen = '', ...rest] = location.hash.replace(/^#\/?/, '').split('/');
  let value = rest.join('/');
  try {
    value = decodeURIComponent(value);
  } catch { /* keep it as it is */ }
  if (Object.hasOwn(SCREENS, screen)) return [screen, value];
  return ['feed', 'all'];
}

function render({ keepPosition = true } = {}) {
  const place = location.hash || '#/feed/all';
  if (shown && keepPosition) positions.set(shown, { ...positions.get(shown), top: window.scrollY });
  leave();
  const sameScreen = shown === place;
  shown = place;
  const [screen, value] = currentPlace();
  const view = SCREENS[screen](value);
  leave = view.leave ?? (() => {});
  document.title = view.title ? `${view.title} · Videnda` : 'Videnda';
  document.body.classList.toggle('watching', screen === 'watch');
  $('view').replaceChildren(view.element);
  showMenus();
  window.scrollTo(0, positions.get(place)?.top ?? 0);
  if (!sameScreen) $('view').focus({ preventScroll: true });
  view.ready?.();
}

function showMenus() {
  const [screen, value] = currentPlace();
  const item = (target, id, text, count) => {
    const here = screen === target && (id === '' || value === id);
    return link(`#/${target}${id ? `/${id}` : ''}`, [text, count ? h('span', { class: 'count' }, String(count)) : null],
      { 'aria-current': here ? 'page' : null });
  };
  const unsorted = channelsIn(app.lib, 'unsorted').length;
  const feeds = $('feeds');
  const across = feeds.scrollLeft;
  feeds.replaceChildren(
    item('feed', 'all', 'All'),
    ...listFeeds(app.lib).map((feed) => item('feed', feed.id, feed.name)),
    ...(unsorted ? [item('feed', 'unsorted', 'Unsorted', unsorted)] : []),
  );
  feeds.scrollLeft = across;
  $('tools').replaceChildren(
    item('saved', '', 'Saved'),
    item('search', '', 'Search'),
    item('channels', '', 'Channels'),
    item('settings', '', 'Settings'),
  );
}

window.addEventListener('hashchange', () => render());
onLibraryChangedElsewhere(() => {
  app.lib = loadLibrary();
  if (currentPlace()[0] !== 'watch') render(); // never interrupt a video
  else showMenus();
});
history.scrollRestoration = 'manual';

render();
document.querySelector('#feeds [aria-current]')?.scrollIntoView({ inline: 'center', block: 'nearest' });

