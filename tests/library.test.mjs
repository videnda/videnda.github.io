import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addFeed, channelsIn, clean, emptyLibrary, feedsOf, get, isSaved, isWatched, listFeeds, merge, moveFeed,
  readBackup, replaceWith, savedVideos, set, switchesOf, writeBackup,
} from '../js/library.js';

const CH = (n) => `UC${String(n).padStart(22, '0')}`;
const VID = (n) => String(n).padStart(11, 'v');
const at = (minute) => new Date(Date.UTC(2026, 0, 1, 0, minute));
const copy = (lib) => structuredClone(lib);
const bothWays = (a, b) => {
  const one = merge(a, b);
  assert.deepEqual(one, merge(b, a), 'the order must not matter');
  assert.deepEqual(merge(one, a), one, 'merging again must change nothing');
  return one;
};

function sample() {
  const lib = emptyLibrary();
  const science = addFeed(lib, 'Science');
  const tech = addFeed(lib, 'Tech');
  // Give everything an old time, so that later changes in the tests are newer.
  for (const feed of Object.values(lib.feeds)) for (const part of Object.values(feed)) part.changed = at(0).toISOString();
  set(lib, ['channels', CH(1), 'followed'], true, at(0));
  set(lib, ['channels', CH(2), 'followed'], true, at(0));
  return { lib, science, tech };
}

test('offline changes on two devices are all kept', () => {
  const { lib, science, tech } = sample();
  const pc = copy(lib);
  const phone = copy(lib);
  set(pc, ['channels', CH(1), 'feeds', science], true, at(1));
  set(phone, ['channels', CH(1), 'feeds', tech], true, at(2));
  set(pc, ['feeds', science, 'name'], 'Science!', at(1));
  set(phone, ['feeds', science, 'showShorts'], true, at(2));
  set(pc, ['saved', VID(1)], true, at(1));
  set(phone, ['watched', VID(1)], true, at(1));
  const both = bothWays(pc, phone);
  assert.deepEqual(new Set(feedsOf(both, CH(1))), new Set([science, tech]));
  assert.equal(get(both, 'feeds', science, 'name'), 'Science!');
  assert.equal(switchesOf(both, science).showShorts, true);
  assert.ok(isSaved(both, VID(1)) && isWatched(both, VID(1)));
});

test('the most recent change of the same value wins', () => {
  const { lib } = sample();
  const pc = copy(lib);
  const phone = copy(lib);
  set(pc, ['watched', VID(1)], true, at(1));
  set(phone, ['watched', VID(1)], true, at(2));
  set(phone, ['watched', VID(1)], false, at(3));
  assert.equal(isWatched(bothWays(pc, phone), VID(1)), false);
});

test('a deleted feed does not come back, and its channels return to Unsorted', () => {
  const { lib, science } = sample();
  set(lib, ['channels', CH(1), 'feeds', science], true, at(1));
  const phone = copy(lib);
  set(lib, ['feeds', science, 'deleted'], true, at(2));
  set(phone, ['channels', CH(2), 'feeds', science], true, at(3));
  const both = bothWays(lib, phone);
  assert.ok(!listFeeds(both).some(({ id }) => id === science));
  assert.deepEqual(channelsIn(both, 'unsorted').sort(), [CH(1), CH(2)]);
});

test('a device with a slow clock can still change something', () => {
  const { lib } = sample();
  set(lib, ['saved', VID(1)], true, at(10));
  const phone = copy(lib);
  set(phone, ['saved', VID(1)], false, at(5));
  assert.equal(isSaved(bothWays(lib, phone), VID(1)), false);
});

test('changes made at the same instant give the same result on both devices', () => {
  const { lib, science } = sample();
  const phone = copy(lib);
  set(lib, ['feeds', science, 'name'], 'A', at(1));
  set(phone, ['feeds', science, 'name'], 'B', at(1));
  bothWays(lib, phone);
});

test('export and restore give everything back', () => {
  const { lib, science } = sample();
  set(lib, ['channels', CH(1), 'feeds', science], true, at(1));
  set(lib, ['saved', VID(1)], true, at(1));
  set(lib, ['watched', VID(2)], true, at(1));
  set(lib, ['views', 'all', 'showShorts'], true, at(1));
  // clean() only adds an empty list of feeds to channels that have none.
  assert.deepEqual(merge(emptyLibrary(), readBackup(writeBackup(lib))), clean(lib));
  assert.ok(isSaved(readBackup(writeBackup(lib)), VID(1)));
  assert.deepEqual(feedsOf(readBackup(writeBackup(lib)), CH(1)), [science]);
});

test('going back to a backup undoes later changes, on the other device too', () => {
  const { lib, science, tech } = sample();
  set(lib, ['channels', CH(1), 'feeds', science], true, at(1));
  set(lib, ['saved', VID(1)], true, at(1));
  const backup = readBackup(writeBackup(lib));
  set(lib, ['feeds', science, 'deleted'], true, at(2));
  set(lib, ['feeds', tech, 'name'], 'Oops', at(2));
  set(lib, ['saved', VID(1)], false, at(2));
  set(lib, ['saved', VID(2)], true, at(2));
  set(lib, ['channels', CH(3), 'followed'], true, at(2));
  const added = addFeed(lib, 'Later');
  const phone = copy(lib);
  const restored = bothWays(phone, replaceWith(lib, backup));
  assert.deepEqual(listFeeds(restored).map(({ name }) => name), ['Science', 'Tech']);
  assert.equal(get(restored, 'feeds', added, 'deleted'), true);
  assert.deepEqual(savedVideos(restored), [VID(1)]);
  assert.deepEqual(channelsIn(restored, 'all').sort(), [CH(1), CH(2)]);
});

test('damaged, foreign or newer files are refused or cleaned', () => {
  assert.throws(() => readBackup('not json'), /could not be read/);
  assert.throws(() => readBackup('[]'), /not a Videnda file/);
  assert.throws(() => readBackup('{"app":"videnda","version":2}'), /newer version/);
  assert.throws(() => readBackup('{"app":"videnda"}'), /newer version/);
  const text = JSON.stringify({ app: 'videnda', version: 1, apiKey: 'x', saved: { bad: { is: true, changed: at(1) }, [VID(1)]: { is: 'yes', changed: at(1) }, [VID(2)]: { is: true, changed: 'never' }, [VID(3)]: { is: true, changed: at(1) } }, feeds: [], channels: null })
    .replace('"apiKey"', '"__proto__":{"polluted":true},"apiKey"');
  const lib = readBackup(text);
  assert.deepEqual(lib, { ...emptyLibrary(), saved: { [VID(3)]: { is: true, changed: at(1).toISOString() } } });
  assert.equal({}.polluted, undefined);
  assert.deepEqual(clean(null), emptyLibrary());
});

test('feeds move up and down', () => {
  const { lib, science, tech } = sample();
  moveFeed(lib, tech, -1);
  assert.deepEqual(listFeeds(lib).map(({ id }) => id), [tech, science]);
  moveFeed(lib, tech, -1);
  assert.deepEqual(listFeeds(lib).map(({ id }) => id), [tech, science]);
});

test('setting the same value again is not a change', () => {
  const { lib } = sample();
  assert.equal(set(lib, ['saved', VID(1)], true, at(1)), true);
  assert.equal(set(lib, ['saved', VID(1)], true, at(2)), false);
});
