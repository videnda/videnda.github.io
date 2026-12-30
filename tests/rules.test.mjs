import test from 'node:test';
import assert from 'node:assert/strict';
import { classify, isHidden } from '../js/rules.js';

const vertical = { width: 405, height: 720 };
const wide = { width: 720, height: 405 };
const video = (changes) => ({
  live: 'none', durationSeconds: 45, publishedAt: '2026-06-01T12:00:00Z', categoryId: '28', ...vertical, ...changes,
});
const kind = (changes) => classify(video(changes)).kind;

test('vertical and square videos up to 3 minutes are Shorts', () => {
  assert.equal(kind({}), 'short');
  assert.equal(kind({ durationSeconds: 180 }), 'short');
  assert.equal(kind({ width: 720, height: 720 }), 'short');
});

test('normal videos are never hidden', () => {
  assert.equal(kind({ ...wide }), 'normal', 'short but wide');
  assert.equal(kind({ durationSeconds: 181 }), 'normal', 'vertical but long');
  assert.equal(kind({ width: 720, height: 719 }), 'normal', 'barely wide');
});

test('missing facts mean the video is shown', () => {
  assert.equal(kind({ width: null, height: null }), 'normal');
  assert.equal(kind({ height: null }), 'normal');
  assert.equal(kind({ durationSeconds: null }), 'normal');
  assert.equal(kind({ publishedAt: null }), 'normal');
});

test('the limit is 60 seconds before 15 October 2024', () => {
  assert.equal(kind({ publishedAt: '2024-10-14T23:59:59Z', durationSeconds: 60 }), 'short');
  assert.equal(kind({ publishedAt: '2024-10-14T23:59:59Z', durationSeconds: 61 }), 'normal');
  assert.equal(kind({ publishedAt: '2024-10-15T00:00:00Z', durationSeconds: 61 }), 'short');
});

test('music videos of 1 to 3 minutes stay normal until 8 December 2025', () => {
  const music = { categoryId: '10', durationSeconds: 120 };
  assert.equal(kind({ ...music, publishedAt: '2025-12-07T23:59:59Z' }), 'normal');
  assert.equal(kind({ ...music, publishedAt: '2025-12-08T00:00:00Z' }), 'short');
  assert.equal(kind({ ...music, publishedAt: '2025-06-01T00:00:00Z', durationSeconds: 60 }), 'short');
});

test('live and upcoming are recognised whatever their shape', () => {
  assert.equal(kind({ live: 'live', ...wide, durationSeconds: null }), 'live');
  assert.equal(kind({ live: 'upcoming', ...wide, durationSeconds: null }), 'upcoming');
});

test('a finished stream is a normal video', () => {
  assert.equal(kind({ finishedStream: true, ...wide, durationSeconds: 7200 }), 'normal');
});

test('each feed switch shows only its own kind', () => {
  assert.equal(isHidden('normal'), false);
  assert.deepEqual(['short', 'live', 'upcoming'].map((k) => isHidden(k)), [true, true, true]);
  assert.deepEqual(['short', 'live', 'upcoming'].map((k) => isHidden(k, { showShorts: true })), [false, true, true]);
  assert.deepEqual(['short', 'live', 'upcoming'].map((k) => isHidden(k, { showLive: true })), [true, false, false]);
});
