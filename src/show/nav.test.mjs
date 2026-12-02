import test from 'node:test';
import assert from 'node:assert/strict';
import { autoSeconds, autoplays, clock, fromRemote, initNav, keyAction, reduce, resolve } from './nav.js';

const img = { kind: 'image', video: null, auto: 0 };
const vid = (o = {}) => ({ kind: 'video', video: { autoplay: true, loop: false, atEnd: 'wait', ...o }, auto: 0 });
const slides = [img, vid(), img, vid({ autoplay: false, atEnd: 'next' }), img];
const run = (s, ...types) => types.reduce((st, t) => reduce(st, typeof t === 'string' ? { type: t } : t, slides), s);

test('a presentation starts on the first slide, not black', () => {
  assert.deepEqual(initNav(slides), { index: 0, count: 5, black: false, playing: false });
  assert.equal(initNav([vid()]).playing, true, 'a first slide that is a video starts');
  assert.deepEqual(initNav([]), { index: 0, count: 0, black: false, playing: false });
});

test('next and previous stop at the ends', () => {
  const s0 = initNav(slides);
  assert.equal(reduce(s0, { type: 'prev' }, slides), s0, 'no change returns the same object');
  const s2 = run(s0, 'next', 'next');
  assert.equal(s2.index, 2);
  const last = run(s0, 'end');
  assert.equal(last.index, 4);
  assert.equal(reduce(last, { type: 'next' }, slides), last);
  assert.equal(run(last, 'prev').index, 3);
  assert.equal(run(last, 'home').index, 0);
});

test('goto only accepts a real slide', () => {
  const s0 = initNav(slides);
  assert.equal(reduce(s0, { type: 'goto', index: 3 }, slides).index, 3);
  for (const bad of [-1, 5, 1.5, '2', null, undefined]) assert.equal(reduce(s0, { type: 'goto', index: bad }, slides), s0, String(bad));
});

test('a video slide starts playing when it appears, if autoplay is on', () => {
  const s1 = run(initNav(slides), 'next');
  assert.deepEqual([s1.index, s1.playing], [1, true]);
  const s3 = run(s1, 'next', 'next');
  assert.deepEqual([s3.index, s3.playing], [3, false], 'autoplay off: waits for play');
  assert.equal(run(s3, 'play').playing, true);
  assert.equal(run(s3, 'play', 'pause').playing, false);
  assert.equal(run(s3, 'next').playing, false, 'moving on to an image');
});

test('play does nothing on a slide that is not a video', () => {
  const s0 = initNav(slides);
  assert.equal(reduce(s0, { type: 'play' }, slides), s0);
  assert.equal(reduce(s0, { type: 'pause' }, slides), s0);
});

test('black toggles and any move ends it', () => {
  const s0 = initNav(slides);
  const b = run(s0, 'black');
  assert.equal(b.black, true);
  assert.equal(run(b, 'black').black, false);
  assert.equal(run(b, 'next').black, false);
  assert.equal(run(b, 'next').index, 1);
  assert.equal(reduce(b, { type: 'goto', index: 0 }, slides).black, false, 'jumping to the same slide also ends black');
  const playing = run(s0, 'next', 'black');
  assert.equal(playing.playing, true, 'black does not stop a video');
});

test('a video that ends moves on only when it is told to', () => {
  const s3 = run(initNav(slides), 'goto', { type: 'goto', index: 3 }, 'play');
  assert.equal(s3.index, 3);
  const next = reduce(s3, { type: 'videoEnded', index: 3 }, slides);
  assert.equal(next.index, 4, 'at end: next');
  const s1 = run(initNav(slides), 'next');
  const waited = reduce(s1, { type: 'videoEnded', index: 1 }, slides);
  assert.equal(waited.index, 1, 'at end: wait');
  assert.equal(waited.playing, false);
  assert.equal(reduce(s1, { type: 'videoEnded', index: 3 }, slides), s1, 'a late event from another slide is ignored');
  const looping = [vid({ loop: true, atEnd: 'next' }), img];
  const l = initNav(looping);
  assert.equal(reduce(l, { type: 'videoEnded', index: 0 }, looping), l, 'a looping video never ends');
  const lastVideo = [img, vid({ atEnd: 'next' })];
  const lv = reduce(initNav(lastVideo), { type: 'next' }, lastVideo);
  assert.equal(reduce(lv, { type: 'videoEnded', index: 1 }, lastVideo).index, 1, 'nothing after the last slide');
});

test('auto-advance moves on only from the slide it was set for, never under black', () => {
  const s0 = initNav(slides);
  assert.equal(reduce(s0, { type: 'auto', index: 0 }, slides).index, 1);
  assert.equal(reduce(s0, { type: 'auto', index: 2 }, slides), s0, 'stale timer');
  const b = run(s0, 'black');
  assert.equal(reduce(b, { type: 'auto', index: 0 }, slides), b);
  assert.equal(autoSeconds({ kind: 'image', auto: 5 }), 5);
  assert.equal(autoSeconds({ kind: 'pdf', auto: 0 }), 0);
  assert.equal(autoSeconds({ kind: 'video', auto: 5 }), 0);
  assert.equal(autoSeconds(undefined), 0);
});

test('keys, including a presentation clicker\'s PageUp and PageDown', () => {
  for (const k of ['ArrowRight', ' ', 'PageDown']) assert.deepEqual(keyAction(k), { type: 'next' }, k);
  for (const k of ['ArrowLeft', 'PageUp']) assert.deepEqual(keyAction(k), { type: 'prev' }, k);
  assert.deepEqual(keyAction('b'), { type: 'black' });
  assert.deepEqual(keyAction('B'), { type: 'black' });
  assert.deepEqual(keyAction('Home'), { type: 'home' });
  assert.deepEqual(keyAction('End'), { type: 'end' });
  assert.deepEqual(keyAction('Escape'), { type: 'stop' });
  assert.equal(keyAction('x'), null);
  assert.equal(keyAction('F5'), null);
});

test('the play key flips with the state', () => {
  const s = run(initNav(slides), 'next');
  assert.deepEqual(resolve({ type: 'toggleplay' }, s), { type: 'pause' });
  assert.deepEqual(resolve({ type: 'toggleplay' }, { ...s, playing: false }), { type: 'play' });
  assert.deepEqual(resolve({ type: 'next' }, s), { type: 'next' });
});

test('phone commands become actions; nonsense does not', () => {
  assert.deepEqual(fromRemote({ cmd: 'next' }), { type: 'next' });
  assert.deepEqual(fromRemote({ cmd: 'goto', index: 2 }), { type: 'goto', index: 2 });
  assert.equal(fromRemote({ cmd: 'goto', index: '2' }), null);
  assert.equal(fromRemote({ cmd: 'stop' }), null);
  assert.equal(fromRemote(null), null);
  assert.equal(autoplays(undefined), false);
});

test('the clock', () => {
  assert.equal(clock(0), '00:00');
  assert.equal(clock(65), '01:05');
  assert.equal(clock(3725), '1:02:05');
  assert.equal(clock(-3), '00:00');
  assert.equal(clock('x'), '00:00');
});
