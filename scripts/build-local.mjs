#!/usr/bin/env node
// npm run build:local — build only what changed and install it on this Mac.
//
//   npm run build:local                 plan, ask, build + install what changed
//   npm run build:local -- --dry-run    only show the plan
//   npm run build:local -- --force ui,core   redo pieces even if unchanged
//   npm run build:local -- --yes        don't ask
//   npm run build:local -- --app ~/Applications/Xanditur.app   where the app goes
//   npm run build:local -- --no-app     leave the installed app alone
//
// Pieces: see scripts/lib/pieces.mjs. The interface is copied into the app's components folder (the app serves the
// newest installed one; a screen change needs no new app). The app core is built with `tauri build --bundles app`
// and replaces the installed app.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { ROOT, fingerprintAll, makePlan, describePlan } from './lib/pieces.mjs';
import { componentsDir, copyTree, inlineScriptProblems, installPiece, readCoreApi, readInstalled, writePieces } from './lib/components.mjs';

export const BUILT_APP = (root) => join(root, 'src-tauri', 'target', 'release', 'bundle', 'macos', 'Xanditur.app');
export const DEFAULT_APP = '/Applications/Xanditur.app';

export const loadCache = (root) => {
  try { return JSON.parse(readFileSync(join(root, '.build-cache', 'manifest.json'), 'utf8')); } catch { return {}; }
};
export function saveCache(root, cache) {
  mkdirSync(join(root, '.build-cache'), { recursive: true });
  const tmp = join(root, '.build-cache', 'manifest.json.tmp');
  writeFileSync(tmp, `${JSON.stringify(cache, null, 2)}\n`);
  renameSync(tmp, join(root, '.build-cache', 'manifest.json'));
}

/** The real build steps. Tests pass fakes. */
export function realSteps(root) {
  const sh = (cmd, args) => {
    console.log(`$ ${[cmd, ...args].join(' ')}`);
    const r = spawnSync(cmd, args, { cwd: root, stdio: 'inherit' });
    if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed (exit ${r.status}).`);
  };
  return {
    buildUi: () => sh('npm', ['run', 'build']),
    buildCore: () => sh('npm', ['run', 'tauri', '--', 'build', '--bundles', 'app', '--config', 'src-tauri/tauri.local.json']),
    isAppRunning: () => {
      try { execFileSync('pgrep', ['-f', 'Xanditur.app/Contents/MacOS/']); return true; } catch { return false; }
    },
    installApp: (src, dest) => {
      const staged = `${dest}.new`;
      mkdirSync(dirname(dest), { recursive: true });
      rmSync(staged, { recursive: true, force: true });
      copyTree(src, staged);
      rmSync(dest, { recursive: true, force: true });
      renameSync(staged, dest);
    },
  };
}

const nextVersion = (...seen) => Math.max(0, ...seen.filter(Number.isInteger)) + 1;

export async function runBuild({
  root = ROOT, dir = componentsDir(), appPath = DEFAULT_APP, installApp = true,
  dryRun = false, force = [], log = console.log, confirm = async () => true, steps = realSteps(root),
} = {}) {
  const current = await fingerprintAll({ root });
  const cache = loadCache(root);
  const installed = readInstalled(dir);
  const have = {
    uiBuilt: existsSync(join(root, 'dist', 'index.html')),
    uiInstalled: !!installed.ui && existsSync(join(dir, 'ui', installed.ui, 'index.html')),
    appBuilt: existsSync(BUILT_APP(root)),
    appInstalled: !installApp || existsSync(appPath),
  };
  const plan = makePlan({ current, cache, have, force });
  if (!installApp) plan.core.install = false;

  log('Xanditur — what will happen:');
  log(describePlan(plan));
  const work = plan.ui.build || plan.ui.install || plan.core.build || plan.core.install;
  // pieces.json tells the in-app update what this Mac has (a local build counts as installed).
  const recordPieces = () => {
    if (dryRun) return;
    const patch = { ui: current.ui };
    if (installApp) {
      patch.core = current.core;
      try { patch.version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version; } catch { /* keep the old one */ }
    }
    writePieces(dir, patch);
  };
  if (!work) { log('\nNothing to do: everything is up to date.'); recordPieces(); return { plan, done: [] }; }
  if (dryRun) { log('\n(dry run: nothing was changed)'); return { plan, done: [] }; }
  if (plan.core.install && installApp && steps.isAppRunning()) throw new Error('Xanditur is running. Quit it first, then run this again.');
  if (!(await confirm())) { log('Cancelled.'); return { plan, done: [] }; }

  const done = [];
  const next = { ...cache };

  if (plan.ui.build) {
    log('\n▸ Building the interface…');
    steps.buildUi();
    const problems = inlineScriptProblems(join(root, 'dist'));
    if (problems.length) throw new Error(`The built interface has ${problems.join(' and ')}; the app only allows script files. Nothing was installed.`);
  }
  if (plan.ui.install) {
    const changed = cache.ui?.fingerprint !== current.ui || plan.ui.build;
    const version = changed || !cache.ui?.version ? nextVersion(cache.ui?.version, Number(installed.ui)) : cache.ui.version;
    log('\n▸ Installing the interface…');
    await installPiece({
      dir, kind: 'ui', version: String(version), srcDir: join(root, 'dist'), log,
      extra: { 'ui.json': `${JSON.stringify({ version: String(version), needsCoreApi: readCoreApi(root) })}\n` },
    });
    next.ui = { fingerprint: current.ui, version };
    saveCache(root, next);
    done.push(`interface ${version}`);
  }

  if (plan.core.build) {
    log('\n▸ Building the app…');
    steps.buildCore();
    next.core = { fingerprint: current.core };
    saveCache(root, next);
    done.push('app core');
  }
  if (plan.core.install && installApp) {
    log(`\n▸ Replacing ${appPath}…`);
    if (steps.isAppRunning()) throw new Error('Xanditur is running. Quit it first, then run this again.');
    steps.installApp(BUILT_APP(root), appPath);
    done.push(`installed ${appPath}`);
  }

  recordPieces();
  log(`\nDone: ${done.join(', ') || 'nothing'}.`);
  log(`Installed interface: ${readInstalled(dir).ui ?? '—'}.`);
  if (plan.ui.install && !plan.core.install) log('The new interface shows the next time Xanditur starts (or Settings → Aġġornamenti).');
  return { plan, done };
}

// ── CLI ─────────────────────────────────────────────────────────────────────
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2);
  const val = (flag) => { const i = a.indexOf(flag); return i >= 0 ? a[i + 1] : undefined; };
  const untilde = (p) => (p && p.startsWith('~') ? join(homedir(), p.slice(1)) : p);
  const force = (val('--force') || '').split(',').filter(Boolean);
  const bad = force.filter((p) => !['ui', 'core'].includes(p));
  if (bad.length) { console.error(`Unknown piece to force: ${bad.join(', ')} (use ui, core)`); process.exit(1); }
  const yes = a.includes('--yes') || !process.stdin.isTTY;
  try {
    await runBuild({
      dryRun: a.includes('--dry-run'), force, installApp: !a.includes('--no-app'), appPath: untilde(val('--app')) || DEFAULT_APP,
      confirm: async () => {
        if (yes) return true;
        const rl = createInterface({ input: process.stdin, output: process.stdout });
        const answer = (await rl.question('\nContinue? [Y/n] ')).trim().toLowerCase();
        rl.close();
        return answer === '' || answer === 'y' || answer === 'yes';
      },
    });
  } catch (e) {
    console.error(`\n${e.message}`);
    process.exit(1);
  }
}
