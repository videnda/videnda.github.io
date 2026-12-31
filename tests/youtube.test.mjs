import test from 'node:test';
import assert from 'node:assert/strict';
import { isClientId } from '../js/signin.js';
import { parseChannel, parseDuration, parseTakeout, parseVideoId, readVideo } from '../js/youtube.js';

const ID = `UC${'a'.repeat(22)}`;

test('durations', () => {
  assert.equal(parseDuration('PT1H2M3S'), 3723);
  assert.equal(parseDuration('PT3M'), 180);
  assert.equal(parseDuration('P1DT1S'), 86401);
  assert.equal(parseDuration('P0D'), null);
  assert.equal(parseDuration(undefined), null);
  assert.equal(parseDuration('nonsense'), null);
});

test('channel addresses, IDs and handles', () => {
  assert.deepEqual(parseChannel(ID), { id: ID });
  assert.deepEqual(parseChannel(` https://www.youtube.com/channel/${ID}/videos `), { id: ID });
  assert.deepEqual(parseChannel('@Example'), { handle: '@Example' });
  assert.deepEqual(parseChannel('https://www.youtube.com/@Ex%C3%A9mple/videos'), { handle: '@Exémple' });
  for (const line of [`${ID},http://www.youtube.com/channel/${ID},Name`, `"${ID}";"x"`, `${ID}\thttp://x`]) {
    assert.deepEqual(parseChannel(line), { id: ID }, line);
  }
  assert.equal(parseChannel('Channel Id,Channel Url,Channel Title'), null);
  assert.equal(parseChannel(`${ID}x`), null);
  assert.equal(parseChannel('Some name'), null);
  assert.equal(parseChannel('https://www.youtube.com/@bad%'), null);
});

test('video addresses and IDs', () => {
  for (const text of ['M7lc1UVf-VE', 'https://www.youtube.com/watch?v=M7lc1UVf-VE&t=3', 'https://m.youtube.com/watch?app=x&v=M7lc1UVf-VE',
    'https://youtu.be/M7lc1UVf-VE?si=x', 'https://www.youtube.com/shorts/M7lc1UVf-VE']) {
    assert.equal(parseVideoId(text), 'M7lc1UVf-VE', text);
  }
  assert.equal(parseVideoId('https://example.com/'), null);
});

test('missing facts in an API answer become null', () => {
  const video = readVideo({ id: 'x', snippet: { title: 't' }, contentDetails: {}, player: {} });
  assert.deepEqual([video.width, video.height, video.durationSeconds, video.live], [null, null, null, 'none']);
});

test('only a client ID is accepted, never a secret or a key', () => {
  assert.equal(isClientId('123-abc.apps.googleusercontent.com'), true);
  assert.equal(isClientId('GOCSPX-not-a-real-secret'), false);
  assert.equal(isClientId('not a key'), false);
});

test('the Takeout file is read whatever its language', () => {
  const other = `UC${'b'.repeat(22)}`;
  const text = `ID des chaînes,URL des chaînes,Titres des chaînes\r\n${ID},http://www.youtube.com/channel/${ID},Été\r\n${other},http://www.youtube.com/channel/${other},"A ""quoted"", name"\r\n\r\n`;
  assert.deepEqual(parseTakeout(text), [{ id: ID, label: 'Été' }, { id: other, label: 'A "quoted", name' }]);
  assert.deepEqual(parseTakeout(ID), [{ id: ID, label: '' }]);
  assert.deepEqual(parseTakeout('nothing here'), []);
});
