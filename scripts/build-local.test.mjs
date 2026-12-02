import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runBuild, loadCache } from './build-local.mjs';
import { readInstalled, readPieces } from './lib/components.mjs';

function setup() {
  const root = mkdtempSync(join(tmpdir(), 'xd-bl-'));
  const dir = join(mkdtempSync(join(tmpdir(), 'xd-bl-c-')), 'components');
  const put = (rel, text) => { mkdirSync(join(root, rel, '..'), { recursive: true }); writeFileSync(join(root, rel), text); };
  put('package.json', '{"version":"1.0.0"}'); put('src/main.js', 'a'); put('index.html', 'h'); put('vite.config.js', 'v'); put('package-lock.json', 'l');
  put('src-tauri/src/lib.rs', 'r'); put('src-tauri/src/components.rs', 'pub(crate) const CORE_API: u32 = 1;'); put('src-tauri/Cargo.toml', 'c'); put('src-tauri/tauri.conf.json', '{}');
  const appPath = join(mkdtempSync(join(tmpdir(), 'xd-bl-a-')), 'Xanditur.app');
  const calls = [];
  const steps = {
    buildUi: () => { calls.push('ui'); mkdirSync(join(root, 'dist/assets'), { recursive: true }); writeFileSync(join(root, 'dist/index.html'), '<script type="module" src="/assets/a.js"></script>'); writeFileSync(join(root, 'dist/assets/a.js'), 'x'); },
    buildCore: () => { calls.push('core'); mkdirSync(join(root, 'src-tauri/target/release/bundle/macos/Xanditur.app'), { recursive: true }); writeFileSync(join(root, 'src-tauri/target/release/bundle/macos/Xanditur.app/x'), 'app'); },
    isAppRunning: () => false,
    installApp: (src, dest) => { calls.push('installApp'); mkdirSync(dest, { recursive: true }); writeFileSync(join(dest, 'x'), readFileSync(join(src, 'x'))); },
  };
  const out = [];
  return { root, dir, appPath, calls, steps, out, put, opts: { root, dir, appPath, steps, log: (m) => out.push(m) } };
}

test('first run builds and installs both pieces; the second run does nothing', async () => {
  const t = setup();
  await runBuild(t.opts);
  assert.deepEqual(t.calls, ['ui', 'core', 'installApp']);
  assert.deepEqual(readInstalled(t.dir), { ui: '1' });
  assert.deepEqual(JSON.parse(readFileSync(join(t.dir, 'ui/1/ui.json'), 'utf8')), { version: '1', needsCoreApi: 1 });
  assert.ok(existsSync(join(t.appPath, 'x')));
  assert.equal(loadCache(t.root).ui.version, 1);
  assert.equal(readPieces(t.dir).version, '1.0.0');
  assert.ok(readPieces(t.dir).core && readPieces(t.dir).ui);

  t.calls.length = 0; t.out.length = 0;
  const again = await runBuild(t.opts);
  assert.deepEqual(t.calls, []);
  assert.deepEqual(again.done, []);
  assert.match(t.out.join('\n'), /Nothing to do/);
  rmSync(t.root, { recursive: true });
});

test('a screen change builds and installs only the interface', async () => {
  const t = setup();
  await runBuild(t.opts);
  t.calls.length = 0;
  t.put('src/main.js', 'changed');
  const r = await runBuild(t.opts);
  assert.deepEqual(t.calls, ['ui']);
  assert.equal(r.plan.core.build, false);
  assert.deepEqual(readInstalled(t.dir), { ui: '2' });
  rmSync(t.root, { recursive: true });
});

test('a Rust change rebuilds the core and replaces the app, not the interface', async () => {
  const t = setup();
  await runBuild(t.opts);
  t.calls.length = 0;
  t.put('src-tauri/src/lib.rs', 'changed');
  await runBuild(t.opts);
  assert.deepEqual(t.calls, ['core', 'installApp']);
  rmSync(t.root, { recursive: true });
});

test('dry run changes nothing; a running app stops the install; --no-app leaves the app alone', async () => {
  const t = setup();
  const d = await runBuild({ ...t.opts, dryRun: true });
  assert.deepEqual(d.done, []); assert.deepEqual(t.calls, []);
  assert.deepEqual(readPieces(t.dir), {});
  await assert.rejects(runBuild({ ...t.opts, steps: { ...t.steps, isAppRunning: () => true } }), /is running/);
  await runBuild({ ...t.opts, installApp: false });
  assert.ok(!t.calls.includes('installApp'));
  assert.equal(readPieces(t.dir).core, undefined);
  rmSync(t.root, { recursive: true });
});

test('an interface with an inline script is refused and not installed', async () => {
  const t = setup();
  const steps = { ...t.steps, buildUi: () => { mkdirSync(join(t.root, 'dist'), { recursive: true }); writeFileSync(join(t.root, 'dist/index.html'), '<script>x()</script>'); } };
  await assert.rejects(runBuild({ ...t.opts, steps }), /inline <script>/);
  assert.deepEqual(readInstalled(t.dir), {});
  rmSync(t.root, { recursive: true });
});
