import test from 'node:test';
import assert from 'node:assert/strict';
import { outputState, remoteState } from './remote-state.js';

const slides = [
  { key: 'a:1', kind: 'pdf', path: '/p/a.pdf', page: 1, name: 'a.pdf', title: 'a.pdf · 1/2', notes: 'Ibda hawn', video: null },
  { key: 'b:1', kind: 'video', path: '/p/b.mp4', page: 1, name: 'b.mp4', title: 'b.mp4', notes: '', video: { loop: true } },
];

test('phones get titles and notes, never paths', () => {
  const s = remoteState(slides, { index: 0, count: 2, black: false, playing: false }, 1000);
  assert.equal(s.title, 'a.pdf · 1/2');
  assert.equal(s.notes, 'Ibda hawn');
  assert.equal(s.isVideo, false);
  assert.deepEqual(s.slides, [{ t: 'a.pdf · 1/2', k: 'pdf' }, { t: 'b.mp4', k: 'video' }]);
  assert.equal(JSON.stringify(s).includes('/p/'), false);
  assert.equal(remoteState(slides, { index: 1, count: 2, black: true, playing: true }, null).isVideo, true);
});

test('the output window gets what it draws and nothing private', () => {
  const o = outputState(slides, { index: 1, count: 2, black: false, playing: true }, 200, 7);
  assert.deepEqual(o, { seq: 7, fade: 200, black: false, playing: true, slide: { key: 'b:1', kind: 'video', path: '/p/b.mp4', page: 1, name: 'b.mp4', loop: true } });
  assert.equal('notes' in o.slide, false);
  assert.equal(outputState(slides, { index: 0, count: 2, black: true, playing: false }, 0).black, true);
  assert.equal(outputState(slides, { index: 0, count: 2, black: false, playing: false }, 0).fade, 0);
  const none = outputState([], { index: 0, count: 0, black: false, playing: false });
  assert.deepEqual([none.black, none.slide], [true, null]);
});

test('remoteState carries the output shape, 16:9 by default', () => {
  const nav = { index: 0, count: 1, black: false, playing: false };
  assert.equal(remoteState([{ title: 'a', kind: 'pdf' }], nav).aspect, 1.778);
  assert.equal(remoteState([{ title: 'a', kind: 'pdf' }], nav, null, 4 / 3).aspect, 1.333);
});
