import test from 'node:test';
import assert from 'node:assert/strict';
import { addFeed, emptyLibrary, feedsOf, get, isSaved, isWatched, listFeeds, merge, readBackup, set, writeBackup, writeFile } from '../js/library.js';
import { createRemote, isToken, parseRepository } from '../js/github.js';
import { createSync, syncOnce } from '../js/sync.js';

const VID = (n) => String(n).padStart(11, 'v');
const CH = `UC${'c'.repeat(22)}`;
const noWait = async () => {};

/** A pretend GitHub that behaves like the real one: versions, conflicts, refusals. */
function github({ isPrivate = true } = {}) {
  const hub = { text: null, version: 0, writes: 0, active: 0, overlap: false, fail: null, before: null, messages: [], addresses: [] };
  const reply = (status, body, headers = {}) => ({ ok: status < 300, status, json: async () => body, headers: new Headers(headers) });
  globalThis.fetch = async (address, options = {}) => {
    hub.addresses.push(address);
    assert.equal(options.cache, 'no-store');
    if (hub.fail === 'offline') throw new TypeError('offline');
    if (hub.fail) return reply(...hub.fail);
    if (!address.includes('/contents/')) return reply(200, { private: isPrivate });
    if (options.method !== 'PUT') {
      if (hub.text === null) return reply(404, {});
      const bytes = Buffer.from(hub.text);
      const big = bytes.length > 1024 * 1024;
      const answer = { sha: String(hub.version), size: bytes.length, encoding: big ? 'none' : 'base64', content: big ? '' : bytes.toString('base64').replace(/(.{60})/g, '$1\n') };
      const hook = hub.before;
      hub.before = null;
      await hook?.();
      return reply(200, answer);
    }
    hub.active += 1;
    if (hub.active > 1) hub.overlap = true;
    await new Promise((resolve) => { setTimeout(resolve, 2); });
    hub.active -= 1;
    const { sha, content, message } = JSON.parse(options.body);
    if (hub.text !== null && sha === undefined) return reply(422, {});
    if (hub.text !== null && sha !== String(hub.version)) return reply(409, {});
    hub.text = Buffer.from(content, 'base64').toString();
    hub.version += 1;
    hub.writes += 1;
    hub.messages.push(message);
    return reply(200, {});
  };
  hub.remote = () => createRemote({ repository: 'o/r', token: 'github_pat_secret' });
  return hub;
}
function device(lib = emptyLibrary()) {
  const d = { lib, keep: (combined) => { d.lib = merge(d.lib, combined); } };
  d.sync = (hub) => syncOnce(hub.remote(), () => d.lib, d.keep, noWait);
  return d;
}

test('two devices end up the same, whatever changed offline', async () => {
  const hub = github();
  const pc = device();
  const science = addFeed(pc.lib, 'Sciënce 🔬 日本');
  const tech = addFeed(pc.lib, 'Tech');
  await pc.sync(hub);
  const phone = device();
  await phone.sync(hub);
  assert.equal(listFeeds(phone.lib)[0].name, 'Sciënce 🔬 日本');
  set(pc.lib, ['channels', CH, 'feeds', science], true);
  set(phone.lib, ['channels', CH, 'feeds', tech], true);
  set(pc.lib, ['saved', VID(1)], true);
  set(phone.lib, ['watched', VID(1)], true);
  await pc.sync(hub);
  await phone.sync(hub);
  await pc.sync(hub);
  assert.equal(writeFile(pc.lib), writeFile(phone.lib));
  assert.equal(feedsOf(pc.lib, CH).length, 2);
  assert.ok(isSaved(phone.lib, VID(1)) && isWatched(pc.lib, VID(1)));
});

test('a deleted feed does not come back', async () => {
  const hub = github();
  const pc = device();
  const id = addFeed(pc.lib, 'Old');
  await pc.sync(hub);
  const phone = device();
  await phone.sync(hub);
  set(pc.lib, ['feeds', id, 'deleted'], true);
  set(phone.lib, ['saved', VID(1)], true);
  await pc.sync(hub);
  await phone.sync(hub);
  await pc.sync(hub);
  assert.deepEqual([listFeeds(pc.lib), listFeeds(phone.lib)], [[], []]);
});

test('a conflict is combined and retried', async () => {
  const hub = github();
  const pc = device();
  const phone = device();
  await pc.sync(hub);
  set(pc.lib, ['saved', VID(1)], true);
  set(phone.lib, ['saved', VID(2)], true);
  hub.before = () => phone.sync(hub); // the phone writes between the reading and writing of the PC
  await pc.sync(hub);
  const file = readBackup(hub.text);
  assert.ok(isSaved(file, VID(1)) && isSaved(file, VID(2)));
});

test('two devices creating the file at the same moment lose nothing', async () => {
  const hub = github();
  const [pc, phone] = [device(), device()];
  set(pc.lib, ['saved', VID(1)], true);
  set(phone.lib, ['saved', VID(2)], true);
  await Promise.all([pc.sync(hub), phone.sync(hub)]);
  const file = readBackup(hub.text);
  assert.ok(isSaved(file, VID(1)) && isSaved(file, VID(2)));
});

test('nothing new means nothing is written', async () => {
  const hub = github();
  const pc = device();
  set(pc.lib, ['saved', VID(1)], true);
  await pc.sync(hub);
  assert.deepEqual([(await pc.sync(hub)).wrote, hub.writes], [false, 1]);
});

test('a cleared device gets everything back and never empties the file', async () => {
  const hub = github();
  const pc = device();
  set(pc.lib, ['saved', VID(1)], true);
  await pc.sync(hub);
  const cleared = device();
  await cleared.sync(hub);
  assert.ok(isSaved(cleared.lib, VID(1)));
  assert.equal(hub.writes, 1);
});

test('an unreadable, foreign, newer or oversized file is never overwritten', async () => {
  for (const text of ['', '{ broken', '{"app":"other"}', '{"app":"videnda","version":99}', 'x'.repeat(1024 * 1024 + 1)]) {
    const hub = github();
    hub.text = text;
    const pc = device();
    set(pc.lib, ['saved', VID(1)], true);
    await assert.rejects(pc.sync(hub), /othing was changed/);
    assert.deepEqual([hub.text, hub.writes], [text, 0]);
    assert.ok(isSaved(pc.lib, VID(1)));
  }
});

test('each GitHub problem has a plain message, and local changes stay', async () => {
  for (const [fail, message] of [['offline', /could not be reached/], [[401, {}], /no longer accepts the token/], [[403, {}], /Read and write/], [[404, {}], /cannot find this repository/],
    [[403, {}, { 'x-ratelimit-remaining': '0' }], /too many requests/], [[502, {}], /GitHub has a problem/]]) {
    const hub = github();
    hub.fail = fail;
    const pc = device();
    set(pc.lib, ['saved', VID(1)], true);
    await assert.rejects(pc.sync(hub), message);
    assert.ok(isSaved(pc.lib, VID(1)));
  }
});

test('a public repository is refused', async () => {
  const hub = github({ isPrivate: false });
  await assert.rejects(hub.remote().check(), /is public/);
  const pc = device();
  await assert.rejects(pc.sync(hub), /is public/);
  assert.equal(hub.writes, 0);
});

test('many quick changes become one write, and rounds never overlap', async () => {
  const hub = github();
  const pc = device();
  let state;
  const sync = createSync({ connect: hub.remote, getLocal: () => pc.lib, keep: pc.keep, onState: (s) => { state = s; }, delay: 20 });
  await sync.run();
  const before = hub.writes;
  for (let i = 0; i < 30; i += 1) { set(pc.lib, ['watched', VID(i)], true); sync.changed(); }
  await new Promise((resolve) => { setTimeout(resolve, 80); });
  assert.equal(hub.writes, before + 1);
  // A change made while a round is running is sent afterwards.
  set(pc.lib, ['saved', VID(1)], true);
  const round = sync.run();
  set(pc.lib, ['saved', VID(2)], true);
  sync.changed();
  sync.run();
  await round;
  await new Promise((resolve) => { setTimeout(resolve, 80); });
  assert.ok(isSaved(readBackup(hub.text), VID(2)));
  assert.equal(hub.overlap, false);
  assert.deepEqual([state.waiting, state.busy, state.problem], [false, false, '']);
});

test('after a failure, sync tries again by itself', async () => {
  const hub = github();
  const pc = device();
  let state;
  const sync = createSync({ connect: hub.remote, getLocal: () => pc.lib, keep: pc.keep, onState: (s) => { state = s; }, delay: 5, retry: 20 });
  hub.fail = 'offline';
  set(pc.lib, ['saved', VID(1)], true);
  await sync.run();
  assert.match(state.problem, /could not be reached/);
  hub.fail = null;
  await new Promise((resolve) => { setTimeout(resolve, 60); });
  assert.equal(state.problem, '');
  assert.ok(isSaved(readBackup(hub.text), VID(1)));
});

test('the token stays out of addresses, the file and commit messages', async () => {
  const hub = github();
  const pc = device();
  set(pc.lib, ['saved', VID(1)], true);
  await pc.sync(hub);
  assert.ok(![...hub.addresses, ...hub.messages, hub.text].join().includes('github_pat'));
  assert.deepEqual(hub.messages, ['Update']);
});

test('the client ID is synced but not exported', () => {
  const lib = emptyLibrary();
  set(lib, ['settings', 'googleClientId'], '1-a.apps.googleusercontent.com');
  assert.equal(get(readBackup(writeFile(lib)), 'settings', 'googleClientId'), '1-a.apps.googleusercontent.com');
  assert.ok(!writeBackup(lib).includes('googleusercontent'));
});

test('a watched mark takes little room in the sync file', () => {
  const lib = emptyLibrary();
  for (let i = 0; i < 1000; i += 1) set(lib, ['watched', VID(i)], true);
  const perVideo = writeFile(lib).length / 1000;
  assert.ok(perVideo < 80, `${perVideo} characters per watched video`);
});

test('repository names and tokens are recognised', () => {
  assert.equal(parseRepository('me/data'), 'me/data');
  assert.equal(parseRepository(' https://github.com/me/my.data/ '), 'me/my.data');
  assert.equal(parseRepository('me'), null);
  assert.equal(parseRepository('me/data/../../x'), null);
  assert.ok(isToken(`github_pat_${'a'.repeat(40)}`));
  assert.ok(!isToken(`ghp_${'a'.repeat(36)}`));
});
