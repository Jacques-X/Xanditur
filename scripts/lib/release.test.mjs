import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ASSETS, buildManifest, checkAssetSize, checkTag, cleanNotes, MAX_ASSET_BYTES } from './release.mjs';

const sha = 'a'.repeat(64);
const good = () => ({
  version: '1.2.3', tag: 'v1.2.3', coreApi: 1, notes: ' hello ',
  fingerprints: { ui: 'fu', core: 'fc' },
  files: { ui: { bytes: 10, sha256: sha }, core: { bytes: 20, sha256: sha } },
});

test('the tag must be v + the package version', () => {
  assert.equal(checkTag('v1.2.3', '1.2.3'), 'v1.2.3');
  assert.throws(() => checkTag('v1.2.4', '1.2.3'), /expected "v1\.2\.3"/);
  assert.throws(() => checkTag('', '1.2.3'), /expected/);
  assert.throws(() => checkTag('v1.2', '1.2'), /not X\.Y\.Z/);
});

test('the manifest has the two pieces the app reads', () => {
  const m = buildManifest(good());
  assert.equal(m.schema, 1);
  assert.deepEqual(Object.keys(m.pieces), ['ui', 'core']);
  assert.equal(m.pieces.ui.asset, ASSETS.ui);
  assert.equal(m.pieces.core.asset, 'Xanditur.app.zip');
  assert.equal(m.pieces.core.fingerprint, 'fc');
  assert.equal(m.notes, 'hello');
  assert.equal(m.coreApi, 1);
});

test('the manifest refuses missing or broken input', () => {
  assert.throws(() => buildManifest({ ...good(), coreApi: 0 }), /coreApi/);
  assert.throws(() => buildManifest({ ...good(), fingerprints: { ui: 'x' } }), /No fingerprint for core/);
  assert.throws(() => buildManifest({ ...good(), files: { ui: { bytes: 0, sha256: sha }, core: { bytes: 1, sha256: sha } } }), /empty or missing/);
  assert.throws(() => buildManifest({ ...good(), files: { ui: { bytes: 1, sha256: 'zz' }, core: { bytes: 1, sha256: sha } } }), /SHA-256/);
  assert.throws(() => buildManifest({ ...good(), tag: 'v9.9.9' }), /expected/);
});

test('notes are trimmed and capped; assets stay under 2 GiB', () => {
  assert.equal(cleanNotes('a\r\nb '), 'a\nb');
  assert.equal(cleanNotes('x'.repeat(50), 10).length, 10);
  assert.throws(() => checkAssetSize('big.zip', MAX_ASSET_BYTES + 1), /2 GiB|GiB/);
  assert.doesNotThrow(() => checkAssetSize('ok.zip', 1000));
});
