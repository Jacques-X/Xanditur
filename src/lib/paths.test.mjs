import test from 'node:test';
import assert from 'node:assert/strict';
import { basename, dirname, ext, join, parentName, stem } from './paths.js';

test('paths are split and joined in one place', () => {
  assert.equal(basename('/a/b/clip.mp4'), 'clip.mp4');
  assert.equal(basename('/a/b/'), 'b');
  assert.equal(basename(null), '');
  assert.equal(dirname('/a/b/clip.mp4'), '/a/b');
  assert.equal(dirname('/clip.mp4'), '/');
  assert.equal(dirname('clip.mp4'), '');
  assert.equal(join('/a', 'b', '/c.txt'), '/a/b/c.txt');
  assert.equal(join('/a/', 'b'), '/a/b');
  assert.equal(join('', ''), '');
  assert.equal(stem('/a/clip.final.mp4'), 'clip.final');
  assert.equal(ext('/a/CLIP.MP4'), 'mp4');
  assert.equal(ext('/a/noext'), '');
  assert.equal(parentName('/a/Shoot/IMG.jpg'), 'Shoot');
});
