import test from 'node:test';
import assert from 'node:assert/strict';
import { KEEP, openCatalogue } from '../js/catalogue.js';

const DAY = 24 * 60 * 60 * 1000;

/** A pretend YouTube: each channel has a number of uploads, one every `gap` days. */
function world(channels) {
  const state = { time: Date.UTC(2026, 5, 1), calls: { lists: 0, videos: 0, channels: 0 }, gone: new Set(), live: new Set(), brokenToken: false };
  const uploads = (id) => Array.from({ length: channels[id].count }, (_, i) => `${id}-${channels[id].count - i}`);
  const client = {
    async resolveChannels(wanted) {
      state.calls.channels += 1;
      const found = wanted.filter(({ id }) => channels[id]);
      return { channels: found.map(({ id }) => ({ id, title: `Channel ${id}`, uploads: id })), notFound: wanted.filter(({ id }) => !channels[id]).map(({ id }) => id) };
    },
    async listUploads(id, token) {
      state.calls.lists += 1;
      if (token && state.brokenToken) throw Object.assign(new Error('x'), { reason: 'invalidPageToken' });
      const start = Number(token ?? 0);
      const all = uploads(id).filter((v) => !state.gone.has(v));
      return { videos: all.slice(start, start + 50), next: start + 50 < all.length ? String(start + 50) : null };
    },
    async getVideos(ids) {
      state.calls.videos += 1;
      assert.ok(ids.length <= 50);
      return ids.filter((v) => !state.gone.has(v)).map((v) => {
        const [id, n] = v.split('-');
        const age = (channels[id].count - Number(n)) * channels[id].gap;
        return { id: v, channelId: id, title: v, live: state.live.has(v) ? 'live' : 'none', publishedAt: new Date(Date.UTC(2026, 5, 1) - age * DAY).toISOString() };
      });
    },
  };
  const disk = { channels: new Map(), lists: new Map(), videos: new Map() };
  const cache = {
    load: async () => structuredClone(Object.fromEntries(Object.entries(disk).map(([k, m]) => [k, [...m.values()]]))),
    write: async (put, remove = {}) => {
      for (const [k, items] of Object.entries(put)) items.forEach((item) => disk[k].set(item.id, structuredClone(item)));
      for (const [k, ids] of Object.entries(remove)) ids.forEach((id) => disk[k].delete(id));
    },
    clear: async () => Object.values(disk).forEach((m) => m.clear()),
  };
  return { state, client, cache, disk, open: () => openCatalogue(cache, () => state.time) };
}
const newestFirst = (videos) => assert.deepEqual(videos, [...videos].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt)));

test('a list stops where a busy channel is not loaded further, then continues', async () => {
  const w = world({ busy: { count: 200, gap: 1 }, calm: { count: 60, gap: 30 } });
  const c = await w.open();
  await c.refresh(w.client, ['busy', 'calm']);
  const first = c.listFor(['busy', 'calm']);
  assert.equal(first.videos.filter((v) => v.channelId === 'busy').length, 50);
  assert.equal(first.videos.filter((v) => v.channelId === 'calm').length, 2, 'older ones wait for the busy channel');
  await c.loadOlder(w.client, ['busy', 'calm'], () => c.listFor(['busy', 'calm']).videos.length >= 120);
  const next = c.listFor(['busy', 'calm']).videos;
  assert.ok(next.length >= 120);
  newestFirst(next);
  await c.loadOlder(w.client, ['busy', 'calm'], () => false);
  assert.equal(c.listFor(['busy', 'calm']).videos.length, 260);
  assert.equal(c.listFor(['busy', 'calm']).more, false);
});

test('a second check costs one call per channel and only fetches new videos', async () => {
  const channels = { a: { count: 80, gap: 1 } };
  const w = world(channels);
  const c = await w.open();
  await c.refresh(w.client, ['a']);
  assert.deepEqual(c.needsCheck(['a']), []);
  w.state.time += 60 * 60 * 1000;
  assert.deepEqual(c.needsCheck(['a']), ['a']);
  channels.a.count = 82;
  w.state.calls = { lists: 0, videos: 0, channels: 0 };
  await c.refresh(w.client, ['a']);
  assert.deepEqual(w.state.calls, { lists: 1, videos: 1, channels: 0 });
  assert.equal(c.listFor(['a']).videos.length, 52);
});

test('after a long absence the list starts again, without a hidden gap', async () => {
  const channels = { a: { count: 100, gap: 1 } };
  const w = world(channels);
  const c = await w.open();
  await c.refresh(w.client, ['a']);
  channels.a.count = 300;
  await c.refresh(w.client, ['a']);
  assert.deepEqual(c.listFor(['a']).videos.map((v) => v.id), Array.from({ length: 50 }, (_, i) => `a-${300 - i}`));
});

test('nothing is kept beyond 30 days, and used data is renewed before that', async () => {
  const w = world({ a: { count: 10, gap: 1 }, b: { count: 10, gap: 1 } });
  let c = await w.open();
  await c.refresh(w.client, ['a', 'b']);
  w.state.time += 21 * DAY;
  await c.refresh(w.client, ['a']);
  w.state.time += 10 * DAY;
  c = await w.open();
  assert.deepEqual([...c.channels.keys()], ['a']);
  assert.equal(c.videos.size, 10);
  for (const store of Object.values(w.disk)) for (const item of store.values()) assert.ok((item.fetched ?? item.checked) > w.state.time - KEEP);
  assert.equal(c.lastCheck(['a', 'b']), null);
});

test('live streams are looked at again, and finished ones become normal', async () => {
  const w = world({ a: { count: 3, gap: 1 } });
  w.state.live.add('a-3');
  const c = await w.open();
  await c.refresh(w.client, ['a']);
  assert.equal(c.videos.get('a-3').live, 'live');
  w.state.live.clear();
  w.state.time += 60 * 60 * 1000;
  await c.refresh(w.client, ['a']);
  assert.equal(c.videos.get('a-3').live, 'none');
});

test('removed videos and unknown channels are reported, not fatal', async () => {
  const w = world({ a: { count: 3, gap: 1 } });
  const c = await w.open();
  const problems = await c.refresh(w.client, ['a', 'zzz']);
  assert.equal(problems.length, 1);
  w.state.gone.add('a-2');
  w.state.time += 21 * DAY;
  await c.refresh(w.client, ['a']);
  assert.deepEqual(c.listFor(['a']).videos.map((v) => v.id), ['a-3', 'a-1']);
  await c.ensureVideos(w.client, ['a-2']); // as the Saved screen does
  assert.ok(c.unavailable.has('a-2') && !c.videos.has('a-2'));
});

test('an expired page position starts the channel again', async () => {
  const w = world({ a: { count: 120, gap: 1 } });
  const c = await w.open();
  await c.refresh(w.client, ['a']);
  w.state.brokenToken = true;
  await c.loadOlder(w.client, ['a'], () => false);
  assert.deepEqual(c.needsCheck(['a']), ['a']);
});
