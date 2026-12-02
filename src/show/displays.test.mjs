import test from 'node:test';
import assert from 'node:assert/strict';
import { displayLabel, pickDisplay, sharesDisplay } from './displays.js';

const a = { key: 'a@0,0', name: 'Built-in', x: 0, y: 0, width: 1512, height: 982, main: true };
const b = { key: 'b@1512,0', name: 'Projector', x: 1512, y: 0, width: 1920, height: 1080, main: false };
const c = { key: 'c@3432,0', name: 'TV', x: 3432, y: 0, width: 3840, height: 2160, main: false };

test('the default is the display the presenter is not on', () => {
  assert.equal(pickDisplay([a, b]), b);
  assert.equal(pickDisplay([b, a]), b);
  assert.equal(pickDisplay([a, b, c]), b, 'the first other display');
  assert.equal(pickDisplay([a]), a, 'a single display: the same one');
  assert.equal(pickDisplay([]), null);
  assert.equal(pickDisplay(null), null);
});

test('a chosen display wins, a vanished one falls back to the default', () => {
  assert.equal(pickDisplay([a, b, c], c.key), c);
  assert.equal(pickDisplay([a, b, c], a.key), a, 'the user may pick the main display');
  assert.equal(pickDisplay([a, b], 'gone@0,0'), b);
});

test('one display means a window, not full screen', () => {
  assert.equal(sharesDisplay([a], a), true);
  assert.equal(sharesDisplay([a, b], b), false);
  assert.equal(sharesDisplay([a, b], a), true, 'the main display chosen on purpose');
  assert.equal(sharesDisplay([], null), false);
});

test('labels', () => {
  assert.equal(displayLabel(b), 'Projector · 1920×1080');
  assert.equal(displayLabel(a), 'Built-in · 1512×982 · ewlieni');
  assert.equal(displayLabel({ ...b, name: '' }, 1), 'Display 2 · 1920×1080');
  assert.equal(displayLabel(null), '');
});
