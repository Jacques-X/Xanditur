import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pack } from './release-pack.mjs';

function project(version = '1.0.0') {
  const root = mkdtempSync(join(tmpdir(), 'xd-pack-'));
  const put = (rel, text) => { mkdirSync(join(root, rel, '..'), { recursive: true }); writeFileSync(join(root, rel), text); };
  put('package.json', JSON.stringify({ name: 'xanditur', version }));
  put('src/main.js', 'a'); put('index.html', 'h');
  put('src-tauri/src/components.rs', 'pub const CORE_API: u32 = 1;');
  put('src-tauri/Cargo.toml', '[package]\nversion = "1.0.0"');
  put('dist/index.html', '<html></html>');
  put('src-tauri/target/release/bundle/macos/Xanditur.app/Contents/MacOS/xanditur', 'bin');
  // A fake ditto: writes a file whose bytes depend on the source, so sizes and hashes are real.
  const ditto = (args) => writeFileSync(args[args.length - 1], `zip of ${args.slice(0, -1).join(' ')}`);
  return { root, ditto };
}

test('pack writes both assets and a manifest that matches them', async () => {
  const { root, ditto } = project();
  const m = await pack({ root, tag: 'v1.0.0', ditto });
  const onDisk = JSON.parse(readFileSync(join(root, 'release', 'manifest.json'), 'utf8'));
  assert.deepEqual(onDisk, m);
  assert.equal(m.pieces.ui.asset, 'ui.zip');
  assert.equal(m.pieces.core.asset, 'Xanditur.app.zip');
  assert.equal(m.pieces.ui.bytes, readFileSync(join(root, 'release', 'ui.zip')).length);
  assert.match(m.pieces.core.sha256, /^[0-9a-f]{64}$/);
  rmSync(root, { recursive: true });
});

test('pack refuses a wrong tag and a missing build', async () => {
  const { root, ditto } = project();
  await assert.rejects(pack({ root, tag: 'v2.0.0', ditto }), /expected "v1\.0\.0"/);
  rmSync(join(root, 'dist'), { recursive: true });
  await assert.rejects(pack({ root, tag: 'v1.0.0', ditto }), /ui build is missing/);
  rmSync(root, { recursive: true });
});
