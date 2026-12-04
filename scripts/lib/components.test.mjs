import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { APP_ID, componentsDir, inlineScriptProblems, installPiece, prune, readCoreApi, readInstalled, readPieces, writePieces } from './components.mjs';

const tmp = (n) => mkdtempSync(join(tmpdir(), `xd-${n}-`));

test('the components folder is under Application Support, overridable', () => {
  assert.equal(APP_ID, 'app.xanditur.desktop');
  assert.equal(componentsDir({}, '/Users/j'), '/Users/j/Library/Application Support/app.xanditur.desktop/components');
  assert.equal(componentsDir({ XANDITUR_COMPONENTS_DIR: '/x' }, '/Users/j'), '/x');
});

test('pieces.json merges patches and ignores empty values', () => {
  const dir = tmp('pieces');
  assert.deepEqual(readPieces(dir), {});
  writePieces(dir, { ui: 'u1', version: '1.0.0' });
  writePieces(dir, { core: 'c1', ui: '' });
  assert.deepEqual(readPieces(dir), { version: '1.0.0', ui: 'u1', core: 'c1' });
  assert.ok(!existsSync(join(dir, 'pieces.json.tmp')));
  rmSync(dir, { recursive: true });
});

test('installPiece copies, records the version last and keeps the previous one', async () => {
  const dir = tmp('inst'); const src = tmp('src');
  writeFileSync(join(src, 'index.html'), '<html></html>');
  for (const v of [1, 2, 3]) {
    await installPiece({ dir, kind: 'ui', version: v, srcDir: src, extra: { 'ui.json': `{"version":"${v}"}\n` } });
  }
  assert.deepEqual(readInstalled(dir), { ui: '3' });
  assert.ok(existsSync(join(dir, 'ui', '3', 'index.html')));
  assert.equal(readFileSync(join(dir, 'ui', '3', 'ui.json'), 'utf8'), '{"version":"3"}\n');
  assert.ok(existsSync(join(dir, 'ui', '2')));
  assert.ok(!existsSync(join(dir, 'ui', '1')));
  await assert.rejects(installPiece({ dir, kind: 'ui', version: 4, srcDir: join(dir, 'nope') }), /nothing to install/);
  rmSync(dir, { recursive: true }); rmSync(src, { recursive: true });
});

test('prune removes partial and old folders', () => {
  const dir = tmp('prune');
  for (const n of ['1', '2', '3', '4.partial']) mkdirSync(join(dir, n));
  assert.deepEqual(prune(dir, 3, 2).sort(), ['1', '4.partial']);
  assert.deepEqual(prune(join(dir, 'none'), 1, 1), []);
  rmSync(dir, { recursive: true });
});

test('inline scripts are found, script files are not', () => {
  const dir = tmp('dist');
  writeFileSync(join(dir, 'index.html'), '<script type="module" src="/a.js"></script>');
  assert.deepEqual(inlineScriptProblems(dir), []);
  writeFileSync(join(dir, 'index.html'), '<script>alert(1)</script><a onclick="x()">');
  assert.equal(inlineScriptProblems(dir).length, 2);
  rmSync(dir, { recursive: true });
});

test('CORE_API is read from the real Rust source', () => {
  const root = fileURLToPath(new URL('../..', import.meta.url));
  assert.ok(readCoreApi(root) >= 1);
});
