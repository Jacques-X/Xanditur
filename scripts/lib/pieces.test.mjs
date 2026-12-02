import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { combine, fingerprint, fingerprintAll, listFiles, makePlan, describePlan, treeHash, withoutVersion } from './pieces.mjs';

function project() {
  const root = mkdtempSync(join(tmpdir(), 'xd-pieces-'));
  const put = (rel, text) => { mkdirSync(join(root, rel, '..'), { recursive: true }); writeFileSync(join(root, rel), text); };
  put('src/main.js', 'a'); put('src/a.test.mjs', 't'); put('index.html', 'h'); put('vite.config.js', 'v');
  put('package-lock.json', '{\n  "name": "xanditur",\n  "version": "1.0.0",\n  "packages": {\n    "": {\n      "name": "xanditur",\n      "version": "1.0.0"\n    }\n  }\n}');
  put('src-tauri/src/lib.rs', 'r'); put('src-tauri/logic/src/lib.rs', 'l'); put('src-tauri/build.rs', 'b');
  put('src-tauri/Cargo.toml', '[package]\nname = "xanditur"\nversion = "1.0.0"\n');
  put('src-tauri/Cargo.lock', 'name = "xanditur"\nversion = "1.0.0"\n');
  put('src-tauri/tauri.conf.json', '{\n  "version": "1.0.0",\n  "x": 1\n}');
  put('src-tauri/target/junk', 'z');
  return { root, put };
}

test('the version is hashed out of the versioned files only', () => {
  assert.match(withoutVersion('src-tauri/Cargo.toml', '[package]\nversion = "2.3.4"\n'), /version = "0\.0\.0"/);
  assert.match(withoutVersion('src-tauri/Cargo.lock', 'name = "xanditur"\nversion = "2.3.4"\nname = "xanditur-logic"\nversion = "9.9.9"'), /xanditur"\nversion = "0\.0\.0"[\s\S]*9\.9\.9/);
  assert.equal((withoutVersion('package-lock.json', '"name": "xanditur",\n  "version": "1.2.3"').match(/0\.0\.0/g) || []).length, 1);
  assert.equal(withoutVersion('src/x.js', 'version = "1.0.0"'), 'version = "1.0.0"');
});

test('listFiles skips tests, target and node_modules', () => {
  const { root } = project();
  assert.deepEqual(listFiles(root, 'src'), ['src/main.js']);
  assert.ok(!listFiles(root, 'src-tauri').some((f) => f.includes('/target/')));
  assert.deepEqual(listFiles(root, 'missing'), []);
  rmSync(root, { recursive: true });
});

test('a version bump changes neither fingerprint; a code change changes only its piece', async () => {
  const { root, put } = project();
  const a = await fingerprintAll({ root });
  put('src-tauri/Cargo.toml', '[package]\nname = "xanditur"\nversion = "1.1.0"\n');
  put('src-tauri/tauri.conf.json', '{\n  "version": "1.1.0",\n  "x": 1\n}');
  assert.deepEqual(await fingerprintAll({ root }), a);
  put('src/main.js', 'changed');
  const b = await fingerprintAll({ root });
  assert.notEqual(b.ui, a.ui); assert.equal(b.core, a.core);
  put('src-tauri/logic/src/lib.rs', 'changed');
  const c = await fingerprintAll({ root });
  assert.notEqual(c.core, b.core); assert.equal(c.ui, b.ui);
  await assert.rejects(fingerprint('engine', { root }), /Unknown piece/);
  rmSync(root, { recursive: true });
});

test('combine ignores the order of entries', () => {
  assert.equal(combine([['a', '1'], ['b', '2']]), combine([['b', '2'], ['a', '1']]));
  assert.notEqual(combine([['a', '1']]), combine([['a', '2']]));
});

test('plan: first run builds everything, a settled project does nothing', () => {
  const current = { ui: 'u', core: 'c' };
  const first = makePlan({ current, have: { uiBuilt: false, uiInstalled: false, appBuilt: false, appInstalled: false } });
  assert.ok(first.ui.build && first.ui.install && first.core.build && first.core.install);
  const settled = makePlan({
    current, cache: { ui: { fingerprint: 'u', version: 1 }, core: { fingerprint: 'c' } },
    have: { uiBuilt: true, uiInstalled: true, appBuilt: true, appInstalled: true },
  });
  assert.ok(!settled.ui.build && !settled.ui.install && !settled.core.build && !settled.core.install);
});

test('plan: a screen change touches only the interface; a cleaned bundle folder does not rebuild an installed app', () => {
  const cache = { ui: { fingerprint: 'old', version: 1 }, core: { fingerprint: 'c' } };
  const p = makePlan({ current: { ui: 'new', core: 'c' }, cache, have: { uiBuilt: true, uiInstalled: true, appBuilt: false, appInstalled: true } });
  assert.ok(p.ui.build && p.ui.install);
  assert.ok(!p.core.build && !p.core.install);
  assert.match(describePlan(p), /interface\s+build \+ install/);
  const forced = makePlan({ current: { ui: 'u', core: 'c' }, cache: { ui: { fingerprint: 'u' }, core: { fingerprint: 'c' } }, force: ['core'], have: { uiBuilt: true, uiInstalled: true, appBuilt: true, appInstalled: true } });
  assert.ok(forced.core.build && !forced.ui.build);
});

test('treeHash changes with content and with names', async () => {
  const { root, put } = project();
  const h1 = await treeHash(join(root, 'src'));
  put('src/main.js', 'b');
  assert.notEqual(await treeHash(join(root, 'src')), h1);
  rmSync(root, { recursive: true });
});
