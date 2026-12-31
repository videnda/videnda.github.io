// The screens that show lists of videos: a feed, one channel, saved videos and search.
import { classify, isHidden } from './rules.js';
import { channelsIn, feedsOf, followedChannels, get, isFollowed, isSaved, isWatched, listFeeds, savedVideos, switchesOf, switchPath } from './library.js';
import { channelUrl, searchUrl, watchUrl } from './youtube.js';
import { formatAge, formatLength, h, link, outside, plain, toggle } from './dom.js';

const STEP = 60; // how many videos are added at a time

export function feedView(app, id) {
  const feed = listFeeds(app.lib).find((item) => item.id === id);
  if (!feed && id !== 'all' && id !== 'unsorted') {
    return { title: 'Feed', element: h('div', {}, h('h1', {}, 'This feed no longer exists'), link('#/feed/all', 'Show all videos')) };
  }
  const title = feed?.name ?? (id === 'all' ? 'All' : 'Unsorted');
  const ids = channelsIn(app.lib, id);
  if (!followedChannels(app.lib).length || !app.settings.read(app.settings.apiKey)) return { title, element: welcome(app) };
  if (!ids.length) {
    return {
      title,
      element: h('div', {}, h('h1', {}, title), h('p', {}, id === 'unsorted' ? 'Every channel is in a feed.' : 'No channels in this feed yet. ', id !== 'unsorted' && link('#/channels', 'Add some on the Channels screen'))),
    };
  }
  const note = id === 'unsorted' ? h('p', {}, link('#/channels/unsorted', 'Sort these channels into feeds')) : signInReminder(app, id);
  return channelVideos(app, { title, ids, switches: id, note });
}

export function channelView(app, id) {
  const name = app.channelName(id);
  const followed = isFollowed(app.lib, id);
  const feeds = feedsOf(app.lib, id);
  const note = h('div', { class: 'channel-tools' },
    h('p', {}, outside(channelUrl(id), 'Open on YouTube')),
    followed
      ? h('fieldset', {}, h('legend', {}, 'Feeds'), listFeeds(app.lib).map((feed) => toggle(feed.name, feeds.includes(feed.id),
        (on) => app.change([['channels', id, 'feeds', feed.id], on]))))
      : h('p', {}, 'You do not follow this channel in Videnda.'));
  return channelVideos(app, { title: name, ids: [id], switches: 'channel', note, showChannel: false });
}

/** Videos of one or more channels, newest first, checked for new uploads when opened. */
function channelVideos(app, { title, ids, switches, note, showChannel = true }) {
  const status = h('p', { class: 'status', role: 'status' });
  const list = h('ul', { class: 'videos' });
  const more = h('button', { type: 'button', class: 'more', onclick: showMore, hidden: true }, 'Show more');
  const refreshButton = h('button', { type: 'button', class: 'quiet', onclick: () => refresh(true) }, 'Refresh');
  const position = app.position();
  let count = position.count ?? STEP;
  let gone = false;

  const visible = () => {
    const allowed = switchesOf(app.lib, switches);
    const hideWatched = get(app.lib, 'settings', 'hideWatched') === true;
    const loaded = app.catalogue.listFor(ids);
    return {
      more: loaded.more,
      videos: loaded.videos.filter((v) => !isHidden(classify(v).kind, allowed) && !(hideWatched && isWatched(app.lib, v.id))),
    };
  };

  function draw() {
    const { videos, more: older } = visible();
    list.replaceChildren(...videos.slice(0, count).map((video) => videoRow(app, video, { showChannel })));
    more.hidden = videos.length <= count && !older;
    position.count = count;
    return videos.length;
  }

  function showStatus() {
    const time = app.catalogue.lastCheck(ids);
    status.classList.remove('bad');
    status.textContent = time ? `Checked ${formatAge(time)}` : '';
  }

  async function refresh(all) {
    const wanted = all ? ids : app.catalogue.needsCheck(ids);
    if (!wanted.length) return;
    refreshButton.disabled = true;
    status.classList.remove('bad');
    status.textContent = 'Checking for new videos…';
    try {
      const problems = await app.catalogue.refresh(app.client(), wanted, (done, total) => {
        status.textContent = `Checking ${done} of ${total} channels…`;
      });
      if (gone) return;
      draw();
      showStatus();
      if (problems.length) status.textContent += ` · ${problems.join(' · ')}`;
      if (!list.children.length) status.textContent += ' · No videos to show';
    } catch (error) {
      status.textContent = `${error.message} The list may be out of date.`;
      status.classList.add('bad');
    } finally {
      refreshButton.disabled = false;
    }
  }

  async function showMore() {
    count += STEP;
    if (draw() >= count || !app.catalogue.listFor(ids).more) return;
    more.disabled = true;
    more.textContent = 'Loading older videos…';
    try {
      await app.catalogue.loadOlder(app.client(), ids, () => gone || visible().videos.length >= count);
      if (!gone) draw();
    } catch (error) {
      app.notify(error.message, true);
    } finally {
      more.disabled = false;
      more.textContent = 'Show more';
    }
  }

  const redraw = () => { count = STEP; draw(); };
  const allowed = switchesOf(app.lib, switches);
  const setSwitch = (name) => (on) => { app.change([[...switchPath(switches), name], on]); redraw(); };
  const element = h('div', {},
    h('header', { class: 'head' }, h('h1', {}, title), status, refreshButton),
    note,
    h('div', { class: 'switches' },
      toggle('Shorts', allowed.showShorts, setSwitch('showShorts')),
      toggle('Live and upcoming', allowed.showLive, setSwitch('showLive')),
      toggle('Hide watched', get(app.lib, 'settings', 'hideWatched') === true, (on) => { app.change([['settings', 'hideWatched'], on]); redraw(); })),
    list, more);
  draw();
  showStatus();
  return { title, element, ready: () => refresh(false), leave: () => { gone = true; } };
}

export function savedView(app) {
  const ids = savedVideos(app.lib);
  const status = h('p', { class: 'status', role: 'status' });
  const list = h('ul', { class: 'videos' });
  const draw = () => list.replaceChildren(...ids.map((id) => videoRow(app, app.catalogue.videos.get(id) ?? { id })));
  draw();
  return {
    title: 'Saved',
    element: h('div', {}, h('header', { class: 'head' }, h('h1', {}, 'Saved'), status), ids.length ? null : h('p', {}, 'Nothing saved yet. Use "Save" on any video.'), list),
    async ready() {
      if (!ids.length) return;
      try {
        await app.catalogue.ensureVideos(app.client(), ids);
        draw();
      } catch (error) {
        status.textContent = error.message;
        status.classList.add('bad');
      }
    },
  };
}

export function searchView(app, words) {
  const results = h('div', {});
  const input = h('input', { type: 'search', 'aria-label': 'Search', placeholder: 'Title or channel', value: words, autocomplete: 'off' });
  const allowed = () => switchesOf(app.lib, 'search');

  function draw() {
    const text = input.value.trim();
    // Keeps the words in the address, so that "Back" from a video returns to the same search.
    history.replaceState(null, '', text ? `#/search/${encodeURIComponent(text)}` : '#/search');
    if (!text) return results.replaceChildren(h('p', { class: 'status' }, 'Searches the channels and videos already loaded on this device.'));
    const wanted = plain(text).split(/\s+/);
    const matches = (found) => wanted.every((word) => plain(found).includes(word));
    const channels = followedChannels(app.lib).filter((id) => matches(app.channelName(id)));
    const videos = [...app.catalogue.videos.values()]
      .filter((v) => matches(`${v.title} ${app.channelName(v.channelId, v)}`) && !isHidden(classify(v).kind, allowed()))
      .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
    results.replaceChildren(
      h('p', {}, outside(searchUrl(text), 'Search for this on YouTube')),
      ...(channels.length ? [h('h2', {}, 'Channels'), h('ul', { class: 'plain' }, channels.map((id) => h('li', {}, link(`#/channel/${id}`, app.channelName(id)))))] : []),
      h('h2', {}, videos.length > 100 ? 'Videos: the newest 100' : `Videos: ${videos.length}`),
      h('ul', { class: 'videos' }, videos.slice(0, 100).map((video) => videoRow(app, video))),
    );
  }

  const set = (name) => (on) => { app.change([[...switchPath('search'), name], on]); draw(); };
  input.addEventListener('input', draw);
  const element = h('div', {},
    h('h1', {}, 'Search'), input,
    h('div', { class: 'switches' }, toggle('Shorts', allowed().showShorts, set('showShorts')), toggle('Live and upcoming', allowed().showLive, set('showLive'))),
    results);
  draw();
  return { title: 'Search', element, ready: () => { if (!words) input.focus(); } };
}

/** One video in a list. A video without details shows what is known. */
function videoRow(app, video, { showChannel = true } = {}) {
  const { id } = video;
  const row = h('li', {});
  const known = Boolean(video.title);
  const gone = app.catalogue.unavailable.has(id);
  const kind = known ? classify(video).kind : 'normal';
  const facts = [
    showChannel && known ? link(`#/channel/${video.channelId}`, app.channelName(video.channelId, video)) : null,
    video.publishedAt ? h('span', {}, formatAge(video.publishedAt)) : null,
    kind === 'live' ? h('span', { class: 'mark' }, 'Live') : null,
    kind === 'upcoming' ? h('span', { class: 'mark' }, 'Upcoming') : null,
    kind === 'short' ? h('span', {}, 'Short') : null,
    gone ? outside(watchUrl(id), 'Look on YouTube') : null,
  ];
  const save = h('button', { type: 'button', class: 'quiet', onclick: () => flip('saved', isSaved(app.lib, id)) });
  const watched = h('button', { type: 'button', class: 'quiet', onclick: () => flip('watched', isWatched(app.lib, id)) });

  function flip(group, on) {
    app.change([[group, id], !on]);
    draw();
  }
  function draw() {
    row.classList.toggle('watched', isWatched(app.lib, id));
    save.textContent = isSaved(app.lib, id) ? 'Saved ✓' : 'Save';
    save.setAttribute('aria-pressed', isSaved(app.lib, id));
    watched.textContent = isWatched(app.lib, id) ? 'Watched ✓' : 'Watched';
    watched.setAttribute('aria-pressed', isWatched(app.lib, id));
  }
  row.append(
    link(`#/watch/${id}`, [
      video.thumbnail ? h('img', { src: video.thumbnail, alt: '', loading: 'lazy' }) : null,
      video.durationSeconds ? h('span', { class: 'length' }, formatLength(video.durationSeconds)) : null,
    ], { class: 'picture', tabindex: '-1', 'aria-hidden': 'true' }),
    h('div', { class: 'text' },
      link(`#/watch/${id}`, video.title || (gone ? 'No longer available on YouTube' : 'Title not loaded yet'), { class: 'title' }),
      h('div', { class: 'facts' }, facts)),
    h('div', { class: 'actions' }, save, watched));
  draw();
  return row;
}

function welcome(app) {
  const hasKey = Boolean(app.settings.read(app.settings.apiKey));
  return h('div', {}, h('h1', {}, 'Welcome to Videnda'),
    h('ol', { class: 'steps' },
      h('li', { class: hasKey ? 'done' : null }, link('#/settings', 'Add your YouTube API key'), hasKey ? ' ✓' : null),
      h('li', {}, link('#/channels', 'Import your subscriptions'), ', or in Settings ', link('#/settings', 'turn on sync or add a backup'))));
}

function signInReminder(app, id) {
  const last = get(app.lib, 'settings', 'lastSignIn');
  if (id !== 'all' || !last || Date.now() - Date.parse(last) < 120 * 24 * 60 * 60 * 1000) return null;
  return h('p', { class: 'reminder' }, 'You have not checked for new subscriptions for 4 months. Google removes sign-in access that stays unused for 6 months. ', link('#/channels', 'Check now'));
}
