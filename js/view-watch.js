// The screen that plays one video.
import { isSaved, isWatched } from './library.js';
import { createPlayer, watchUrl } from './youtube.js';
import { formatAge, formatLength, h, link, outside } from './dom.js';

const WATCHED_AT = 0.9;

export function watchView(app, id) {
  if (!/^[\w-]{11}$/.test(id)) return { title: 'Video', element: h('p', {}, 'This video address is not valid.') };

  const place = h('div', {});
  const message = h('p', { class: 'status', role: 'status' });
  const title = h('h1', {});
  const facts = h('p', { class: 'facts' });
  const save = h('button', { type: 'button', class: 'quiet', onclick: () => flip('saved', isSaved(app.lib, id)) });
  const watched = h('button', { type: 'button', class: 'quiet', onclick: () => { decided = true; flip('watched', isWatched(app.lib, id)); } });
  let decided = false; // once the owner has used the button, the automatic mark stays out of the way
  let player;
  let timer;
  let gone = false;

  function flip(group, on) {
    app.change([[group, id], !on]);
    draw();
  }
  function markWatched() {
    if (decided || isWatched(app.lib, id)) return;
    app.change([['watched', id], true]);
    draw();
  }
  function draw() {
    const video = app.catalogue.videos.get(id);
    title.textContent = video?.title ?? '';
    facts.replaceChildren(...(video ? [
      link(`#/channel/${video.channelId}`, app.channelName(video.channelId, video)),
      h('span', {}, formatAge(video.publishedAt)),
      h('span', {}, formatLength(video.durationSeconds)),
    ] : []));
    save.textContent = isSaved(app.lib, id) ? 'Saved ✓' : 'Save';
    save.setAttribute('aria-pressed', isSaved(app.lib, id));
    watched.textContent = isWatched(app.lib, id) ? 'Watched ✓' : 'Mark as watched';
    watched.setAttribute('aria-pressed', isWatched(app.lib, id));
  }
  const fail = (text) => {
    message.textContent = text;
    message.classList.add('bad');
  };

  async function start() {
    try {
      const created = await createPlayer(place, id, {
        state: (state) => { if (state === 'ended') markWatched(); },
        error: fail,
      }, () => !gone);
      if (gone) return created?.destroy();
      player = created;
      timer = setInterval(() => {
        const length = player.getDuration?.() ?? 0; // 0 until the video has loaded
        if (length > 0 && player.getCurrentTime() / length >= WATCHED_AT) markWatched();
      }, 2000);
    } catch (error) {
      fail(error.message);
    }
  }

  async function loadDetails() {
    if (app.catalogue.videos.has(id)) return;
    try {
      await app.catalogue.ensureVideos(app.client(), [id]);
      if (!gone) draw();
    } catch { /* the video can still play without its details */ }
  }

  draw();
  return {
    title: app.catalogue.videos.get(id)?.title ?? 'Video',
    element: h('div', { class: 'watch' },
      h('p', {}, h('button', { type: 'button', class: 'quiet', onclick: () => (history.length > 1 ? history.back() : location.assign('#/feed/all')) }, '← Back')),
      h('div', { class: 'player' }, place),
      message, title, facts,
      h('div', { class: 'actions' }, save, watched, outside(watchUrl(id), 'Open in YouTube'))),
    ready: () => { start(); loadDetails(); },
    leave() {
      gone = true;
      clearInterval(timer);
      player?.destroy?.();
    },
  };
}
