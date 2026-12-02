import { test } from 'node:test';
import assert from 'node:assert/strict';
import { drawSize, displayAspect } from './thumbsize.js';

test('drawSize rounds up to a step and multiplies by the density (max 2)', () => {
  assert.deepEqual(drawSize(100, 50, 1), { w: 128, h: 64 });
  assert.deepEqual(drawSize(100, 50, 2), { w: 256, h: 128 });
  assert.deepEqual(drawSize(100, 50, 3), { w: 256, h: 128 });
  assert.deepEqual(drawSize(64, 64, 1), { w: 64, h: 64 });
});

test('drawSize: nothing for an empty box, capped at 4096', () => {
  assert.equal(drawSize(0, 100), null);
  assert.equal(drawSize(100, NaN), null);
  assert.deepEqual(drawSize(5000, 3000, 2), { w: 4096, h: 4096 });
});

test('displayAspect follows the display, 16:9 when unknown', () => {
  assert.equal(displayAspect({ width: 1920, height: 1200 }), 1.6);
  assert.equal(displayAspect({ width: 1024, height: 768 }), 1.333);
  assert.equal(displayAspect(null), 1.778);
});
