// The page for step 1a. It is temporary: later steps replace it and keep rules.js and youtube.js.
import { classify, isHidden } from '../../js/rules.js';
import { createClient, createPlayer, parseChannel, parseVideoId, watchUrl } from '../../js/youtube.js';
import { isClientId, loadSignIn, signIn } from '../../js/signin.js';

const KEY = 'videnda.youtubeKey';
const CLIENT_ID = 'videnda.googleClientId';
const WATCHED_AT = 0.9;
const $ = (id) => document.getElementById(id);

function say(id, text, isBad = false) {
  $(id).textContent = text;
  $(id).classList.toggle('bad', isBad);
}

// ---------- 1. Playback ----------

const CHECKS = {
  ready: 'Player loaded',
  playing: 'Playing',
  fullscreen: 'Full screen used',
  watched: 'Passed 90% (would be marked as watched)',
  ended: 'End detected (the player stays open)',
};
const done = new Set();
let player;
let timer;

function showChecks() {
  $('checks').replaceChildren(...Object.entries(CHECKS).map(([name, text]) => {
    const item = document.createElement('li');
    item.textContent = text;
    item.classList.toggle('done', done.has(name));
    return item;
  }));
}
function tick(name) {
  done.add(name);
  showChecks();
}
showChecks();

$('video-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const videoId = parseVideoId($('video-input').value);
  if (!videoId) return say('player-message', 'This does not look like a YouTube video address.', true);

  clearInterval(timer);
  player?.destroy();
  player = undefined;
  done.clear();
  showChecks();
  say('player-message', 'Loading…');
  $('open-video').href = watchUrl(videoId);
  $('open-video').hidden = false;
  const place = document.createElement('div');
  $('player-box').replaceChildren(place);
  $('player-box').hidden = false;

  try {
    player = await createPlayer(place, videoId, {
      ready: () => { tick('ready'); say('player-message', ''); },
      state: (state) => {
        if (state === 'playing') tick('playing');
        if (state === 'ended') { tick('ended'); tick('watched'); }
      },
      error: (message) => say('player-message', message, true),
    });
    timer = setInterval(() => {
      const length = player.getDuration?.() ?? 0; // 0 until the video has loaded
      if (length > 0 && player.getCurrentTime() / length >= WATCHED_AT) tick('watched');
    }, 1000);
  } catch (error) {
    say('player-message', error.message, true);
  }
});
document.addEventListener('fullscreenchange', () => {
  if (document.fullscreenElement) tick('fullscreen');
});

// ---------- 2. Key ----------

function showKeyState() {
  const saved = Boolean(localStorage.getItem(KEY));
  say('key-message', saved ? 'A key is saved in this browser.' : 'No key saved yet.');
  $('key-remove').disabled = !saved;
}
showKeyState();

$('key-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const key = $('key-input').value.trim();
  if (!key) return say('key-message', 'Paste the key first.', true);
  localStorage.setItem(KEY, key);
  $('key-input').value = '';
  showKeyState();
});
$('key-remove').addEventListener('click', () => {
  localStorage.removeItem(KEY);
  showKeyState();
});

// ---------- 3. Rules ----------

let report;

$('rules-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const key = localStorage.getItem(KEY);
  if (!key) return say('rules-message', 'Save the API key first (section 2).', true);

  const lines = $('channels-input').value.split('\n').map((line) => line.trim()).filter(Boolean);
  const wanted = lines.map(parseChannel);
  const unread = lines.filter((line, i) => !wanted[i]);
  if (!wanted.some(Boolean)) return say('rules-message', 'Enter at least one channel address, @handle or channel ID.', true);

  $('run').disabled = true;
  $('results').hidden = true;
  say('rules-message', 'Looking up the channels…');
  try {
    const client = createClient({ key });
    const { channels, notFound } = await client.resolveChannels(wanted.filter(Boolean));
    const failed = [];
    const videos = [];
    let finished = 0;
    await runInPool(channels, 4, async (channel) => {
      try {
        videos.push(...await examineChannel(client, channel, Number($('depth').value)));
      } catch (error) {
        failed.push(`${channel.title}: ${error.message}`);
      }
      finished += 1;
      say('rules-message', `Checked ${finished} of ${channels.length} channels…`);
    });
    report = { channels, videos, calls: client.calls };
    showResults();
    const problems = [
      unread.length && `Not understood: ${unread.join(', ')}.`,
      notFound.length && `Not found: ${notFound.join(', ')}.`,
      ...failed,
    ].filter(Boolean);
    say('rules-message', problems.join(' ') || 'Done.', problems.length > 0);
  } catch (error) {
    say('rules-message', error.message, true);
  } finally {
    $('run').disabled = false;
  }
});

async function examineChannel(client, channel, depth) {
  const videos = await client.getVideos(await client.listPlaylistVideoIds(channel.uploads, depth));
  const own = await youTubesOwnLists(client, channel.id, depth);
  return videos.map((video) => {
    const { kind, reason } = classify(video);
    const verdict = own.shorts.has(video.id) ? 'Short' : own.normal.has(video.id) ? 'normal video' : 'not listed';
    return { ...video, channel: channel.title, kind, reason, hidden: isHidden(kind), verdict: own.available ? verdict : 'no answer' };
  });
}

// For checking the rule in this test only. YouTube keeps hidden lists of each channel's
// Shorts (UUSH…) and normal videos (UULF…). They are undocumented, so the app must never rely on them.
async function youTubesOwnLists(client, channelId, depth) {
  const read = async (prefix) => {
    try {
      return new Set(await client.listPlaylistVideoIds(prefix + channelId.slice(2), depth));
    } catch (error) {
      if (error.reason === 'playlistNotFound') return null; // also happens when a channel has none
      throw error;
    }
  };
  const [shorts, normal] = [await read('UUSH'), await read('UULF')];
  return { available: Boolean(shorts || normal), shorts: shorts ?? new Set(), normal: normal ?? new Set() };
}

async function runInPool(items, size, work) {
  const queue = [...items];
  await Promise.all(Array.from({ length: size }, async () => {
    while (queue.length) await work(queue.shift());
  }));
}

function groups() {
  const { videos } = report;
  const isShort = (v) => v.kind === 'short';
  return {
    suspects: videos.filter((v) => isShort(v) && v.verdict !== 'Short' && v.verdict !== 'no answer'),
    shorts: videos.filter((v) => isShort(v) && (v.verdict === 'Short' || v.verdict === 'no answer')),
    live: videos.filter((v) => v.hidden && !isShort(v)),
    missed: videos.filter((v) => !v.hidden && v.verdict === 'Short'),
    finishedStreams: videos.filter((v) => !v.hidden && v.finishedStream),
    noShape: videos.filter((v) => !v.width || !v.height),
    unverified: videos.filter((v) => isShort(v) && v.verdict === 'no answer'),
    marked: videos.filter((v) => v.marked),
  };
}

function summaryRows() {
  const g = groups();
  return [
    ['Channels checked', report.channels.length],
    ['Videos checked', report.videos.length],
    ['Hidden as Shorts', g.suspects.length + g.shorts.length],
    ['Hidden as live or upcoming', g.live.length],
    ['Possible mistakes: hidden, but YouTube does not list them as Shorts', g.suspects.length],
    ['Shorts without a second opinion from YouTube', g.unverified.length],
    ['Shorts that were not caught', g.missed.length],
    ['Finished live recordings shown', g.finishedStreams.length],
    ['Videos whose shape YouTube did not give', g.noShape.length],
    ['Marked by you as wrongly hidden', g.marked.length],
    ['Quota used (of 10,000 a day)', report.calls],
  ];
}

function showSummary() {
  $('summary').replaceChildren(...summaryRows().flatMap(([name, value]) => {
    const dt = document.createElement('dt');
    const dd = document.createElement('dd');
    dt.textContent = name;
    dd.textContent = value;
    return [dt, dd];
  }));
}

function showResults() {
  report.videos.sort((a, b) => a.channel.localeCompare(b.channel) || b.publishedAt.localeCompare(a.publishedAt));
  const g = groups();
  showSummary();
  $('lists').replaceChildren(
    ...videoList('Possible mistakes: check these first', g.suspects, true),
    ...videoList('Hidden as live or upcoming', g.live, true),
    ...videoList('Hidden as Shorts', g.shorts, true),
    ...videoList('Shorts that were not caught (they would be shown)', g.missed, false),
    ...videoList('Finished live recordings (they would be shown)', g.finishedStreams, false),
  );
  $('results').hidden = false;
}

function videoList(heading, videos, canMark) {
  const title = document.createElement('h3');
  title.textContent = `${heading}: ${videos.length}`;
  const list = document.createElement('ul');
  list.className = 'videos';
  list.append(...videos.map((video) => videoItem(video, canMark)));
  return [title, list];
}

function videoItem(video, canMark) {
  const item = document.createElement('li');
  const image = document.createElement('img');
  image.loading = 'lazy';
  image.alt = '';
  if (video.thumbnail) image.src = video.thumbnail;

  const text = document.createElement('div');
  const link = document.createElement('a');
  link.className = 'title';
  link.href = watchUrl(video.id);
  link.target = '_blank';
  link.rel = 'noopener';
  link.textContent = video.title;
  const facts = document.createElement('div');
  facts.className = 'facts';
  facts.textContent = describe(video);
  text.append(link, facts);

  if (canMark) {
    const label = document.createElement('label');
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.addEventListener('change', () => {
      video.marked = box.checked;
      showSummary();
    });
    label.append(box, 'This is a normal video and should not be hidden');
    text.append(label);
  }
  item.append(image, text);
  return item;
}

function describe(video) {
  const s = video.durationSeconds;
  const length = s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : 'length unknown';
  const shape = video.width && video.height ? `${video.width}×${video.height}` : 'shape unknown';
  return [video.channel, video.publishedAt?.slice(0, 10), length, shape, video.reason, `YouTube's own list: ${video.verdict}`].join(' · ');
}

$('copy').addEventListener('click', async () => {
  const g = groups();
  const list = (name, videos) => (videos.length ? [`\n${name}`, ...videos.map((v) => `- ${v.id} ${v.title} (${describe(v)})`)] : []);
  const text = [
    'Videnda step 1 report',
    ...summaryRows().map(([name, value]) => `${name}: ${value}`),
    `Playback on this device: ${[...done].map((name) => CHECKS[name]).join(', ') || 'not tested'}`,
    ...list('Possible mistakes', g.suspects),
    ...list('Marked as wrongly hidden', g.marked),
    ...list('Not caught', g.missed),
  ].join('\n');
  try {
    await navigator.clipboard.writeText(text);
    $('copy').textContent = 'Copied';
  } catch {
    $('copy').textContent = 'Copying was blocked by the browser';
  }
  setTimeout(() => { $('copy').textContent = 'Copy report'; }, 2500);
});

// ---------- 4. Sign-in ----------

async function showSignInState() {
  const clientId = localStorage.getItem(CLIENT_ID);
  $('client-remove').disabled = !clientId;
  $('sign-in').disabled = true;
  if (!clientId) return say('client-message', 'No client ID saved yet.');
  say('client-message', 'A client ID is saved in this browser.');
  try {
    await loadSignIn();
    $('sign-in').disabled = !localStorage.getItem(CLIENT_ID);
  } catch (error) {
    say('sign-in-message', error.message, true);
  }
}
showSignInState();

$('client-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const clientId = $('client-input').value.trim();
  if (!isClientId(clientId)) return say('client-message', 'This is not a client ID. It should end in .apps.googleusercontent.com.', true);
  localStorage.setItem(CLIENT_ID, clientId);
  $('client-input').value = '';
  showSignInState();
});
$('client-remove').addEventListener('click', () => {
  localStorage.removeItem(CLIENT_ID);
  showSignInState();
});

$('sign-in').addEventListener('click', async () => {
  $('sign-in').disabled = true;
  $('subscriptions-box').hidden = true;
  say('sign-in-message', 'Waiting for the Google window…');
  try {
    const token = await signIn(localStorage.getItem(CLIENT_ID));
    say('sign-in-message', 'Signed in. Reading your subscriptions…');
    const subscriptions = await createClient({ token }).listSubscriptions();
    const installed = window.matchMedia('(display-mode: standalone)').matches;
    say('sign-in-message', `Sign-in works${installed ? ' from the home-screen icon' : ''}: ${subscriptions.length} subscriptions found.`);
    $('subscriptions').replaceChildren(...subscriptions.map(({ title }) => {
      const item = document.createElement('li');
      item.textContent = title;
      return item;
    }));
    $('use-subscriptions').onclick = () => {
      $('channels-input').value = subscriptions.map(({ id }) => id).join('\n');
      $('rules-form').scrollIntoView();
    };
    $('subscriptions-box').hidden = false;
  } catch (error) {
    say('sign-in-message', error.message, true);
  } finally {
    $('sign-in').disabled = false;
  }
});
