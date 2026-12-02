// The two pieces Xanditur is built and installed in: the interface and the app core.
// A piece's fingerprint is a SHA-256 over its inputs, so `npm run build:local` rebuilds and installs only what
// changed, and the release manifest tells the app which pieces to download. Pure functions here are tested in
// scripts/lib/pieces.test.mjs; the CLI at the bottom prints the fingerprints.
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, lstatSync, readFileSync, readdirSync, readlinkSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = fileURLToPath(new URL('../..', import.meta.url));

const IGNORE_DIR = new Set(['node_modules', '.git', '.build-cache', 'target', '.DS_Store']);
const IGNORE_FILE = /(^\.DS_Store$)|(\.test\.m?js$)/;

/** The build machine's platform id (Mac only: Apple silicon). */
export const PLATFORM = 'macos-aarch64';

/** Each piece's inputs: paths (files or folders) relative to the project root. */
export const INPUTS = {
  ui: { paths: ['src', 'index.html', 'vite.config.js', 'package-lock.json', 'public'] },
  core: {
    paths: [
      'src-tauri/src', 'src-tauri/logic', 'src-tauri/build.rs', 'src-tauri/Cargo.toml', 'src-tauri/Cargo.lock',
      'src-tauri/tauri.conf.json', 'src-tauri/tauri.local.json', 'src-tauri/capabilities', 'src-tauri/icons',
    ],
  },
};

/** Every file under `rel` (a file or a folder), sorted, as project-relative paths with "/" separators. */
export function listFiles(root, rel, skip = () => false) {
  const abs = join(root, rel);
  if (!existsSync(abs)) return [];
  const out = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir).sort()) {
      if (IGNORE_DIR.has(name)) continue;
      const full = join(dir, name);
      const st = statSync(full);
      const r = relative(root, full).split(sep).join('/');
      if (st.isDirectory()) walk(full);
      else if (!IGNORE_FILE.test(name) && !skip(r)) out.push(r);
    }
  };
  if (statSync(abs).isDirectory()) walk(abs);
  else out.push(rel);
  return out;
}

const hashFile = (path) => new Promise((ok, fail) => {
  const h = createHash('sha256');
  createReadStream(path).on('data', (c) => h.update(c)).on('error', fail).on('close', () => ok(h.digest('hex')));
});

/**
 * Files whose only change in a release is the version number. That number is hashed out, so a release that
 * touches only the screens downloads only the interface (the app keeps its own, older number; the updater
 * records the release's version in pieces.json, see src-tauri/src/release_update.rs).
 */
export const VERSIONED = new Set(['package-lock.json', 'src-tauri/tauri.conf.json', 'src-tauri/Cargo.toml', 'src-tauri/Cargo.lock']);

/** `text` of a VERSIONED file with Xanditur's own version replaced by "0.0.0". Other files are returned as is. */
export function withoutVersion(rel, text) {
  const zero = (m, a, b) => `${a}0.0.0${b}`;
  if (rel === 'package-lock.json') {
    // The two top-level "version" fields: the root object's and packages[""]'s (both right after "name": "xanditur").
    return text.replace(/("name": "xanditur",\s*"version": ")[^"]*(")/g, zero);
  }
  if (rel === 'src-tauri/tauri.conf.json') return text.replace(/^(\s*"version": ")[^"]*(")/m, zero);
  if (rel === 'src-tauri/Cargo.toml') return text.replace(/^(version\s*=\s*")[^"]*(")/m, zero);
  if (rel === 'src-tauri/Cargo.lock') return text.replace(/(name = "xanditur"\nversion = ")[^"]*(")/, zero);
  return text;
}

const hashText = (text) => createHash('sha256').update(text).digest('hex');

/** SHA-256 over [name, content-hash] pairs. Entries are sorted so order never matters. */
export function combine(entries) {
  const h = createHash('sha256');
  for (const [name, value] of [...entries].sort((a, b) => (a[0] < b[0] ? -1 : 1))) h.update(`${name}\0${value}\n`);
  return h.digest('hex');
}

/** The fingerprint of one piece. `extra` are strings mixed in. */
export async function fingerprint(piece, { root = ROOT, extra = [] } = {}) {
  const spec = INPUTS[piece];
  if (!spec) throw new Error(`Unknown piece: ${piece}`);
  const entries = extra.map((e, i) => [`#extra${i}`, e]);
  for (const p of spec.paths) {
    for (const rel of listFiles(root, p)) {
      const abs = join(root, rel);
      entries.push([rel, VERSIONED.has(rel) ? hashText(withoutVersion(rel, readFileSync(abs, 'utf8'))) : await hashFile(abs)]);
    }
  }
  return combine(entries);
}

/** Both fingerprints. The interface has its own loader, so the core does not depend on it. → { platform, ui, core } */
export async function fingerprintAll({ root = ROOT } = {}) {
  const ui = await fingerprint('ui', { root });
  const core = await fingerprint('core', { root, extra: [`platform:${PLATFORM}`] });
  return { platform: PLATFORM, ui, core };
}

// ── Plan ────────────────────────────────────────────────────────────────────

/**
 * What `build:local` should do.
 *   cache:     { ui?: {fingerprint, version}, core?: {fingerprint} }   what was last built
 *   have:      { uiBuilt, uiInstalled, appBuilt, appInstalled }         what exists on disk
 *   force:     array of pieces to redo
 * → { ui, core } each { build, install, reason }.
 */
export function makePlan({ current, cache = {}, have = {}, force = [] }) {
  const changed = (p) => cache[p]?.fingerprint !== current[p];
  const forced = (p) => force.includes(p);
  const plan = {};

  const noDist = have.uiBuilt === false;
  plan.ui = { build: forced('ui') || changed('ui') || noDist, install: false, reason: '' };
  plan.ui.reason = forced('ui') ? 'forced' : changed('ui') ? (cache.ui ? 'screens or shared logic changed' : 'first build') : noDist ? 'no interface build yet' : '';
  plan.ui.install = plan.ui.build || have.uiInstalled === false;
  if (plan.ui.install && !plan.ui.reason) plan.ui.reason = 'not installed in the components folder';

  // An unchanged, installed app is not rebuilt because target/release/bundle was cleaned.
  const coreBuild = forced('core') || changed('core') || (!have.appBuilt && !have.appInstalled);
  plan.core = { build: coreBuild, install: coreBuild || !have.appInstalled, reason: '' };
  plan.core.reason = forced('core') ? 'forced'
    : changed('core') ? (cache.core ? 'Rust code or app settings changed' : 'first build')
      : !have.appBuilt && !have.appInstalled ? 'no app build yet'
        : !have.appInstalled ? 'app not installed' : '';
  return plan;
}

/** Human-readable plan: one line per piece. */
export function describePlan(plan) {
  const name = { ui: 'interface', core: 'app core' };
  return ['ui', 'core'].map((p) => {
    const x = plan[p];
    const act = x.build && x.install ? 'build + install' : x.install ? 'install' : x.build ? 'build' : 'unchanged';
    return `  ${name[p].padEnd(9)} ${act}${x.reason ? `  (${x.reason})` : ''}`;
  }).join('\n');
}

// ── Hash of a whole folder (for checking a copy) ───────────────────────────

/** SHA-256 of a folder's files (relative names + contents). Symlinks count by target. */
export async function treeHash(dir) {
  const entries = [];
  const walk = async (d) => {
    for (const name of readdirSync(d).sort()) {
      const full = join(d, name);
      const st = lstatSync(full);
      const rel = relative(dir, full).split(sep).join('/');
      if (st.isSymbolicLink()) entries.push([rel, `link:${readlinkSync(full)}`]);
      else if (st.isDirectory()) await walk(full);
      else entries.push([rel, await hashFile(full)]);
    }
  };
  await walk(dir);
  return combine(entries);
}

// ── CLI: node scripts/lib/pieces.mjs → prints the fingerprints ────────────

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  console.log(JSON.stringify(await fingerprintAll(), null, 2));
}
