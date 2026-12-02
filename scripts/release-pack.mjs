#!/usr/bin/env node
// node scripts/release-pack.mjs [tag] — run by .github/workflows/release.yml after the build, on the Mac runner.
//   release/ui.zip            dist/                      (contents at the root)
//   release/Xanditur.app.zip  the built Xanditur.app     (Xanditur.app at the root)
//   release/manifest.json     version, tag, coreApi, notes, and per piece fingerprint, asset, bytes, sha256
// The tag comes from RELEASE_TAG, else GITHUB_REF_NAME, else the first argument; it must be `v` + package.json's
// version. The notes are the annotated tag's message. Nothing is published here: the workflow does that.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROOT, fingerprintAll } from './lib/pieces.mjs';
import { readCoreApi } from './lib/components.mjs';
import { ASSETS, MANIFEST, buildManifest, checkAssetSize, checkTag } from './lib/release.mjs';

const sha256File = (path) => new Promise((ok, fail) => {
  const h = createHash('sha256');
  createReadStream(path).on('data', (c) => h.update(c)).on('error', fail).on('end', () => ok(h.digest('hex')));
});

const git = (root, ...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim();

/** The annotated tag's message, or '' for a lightweight tag (whose "message" would be a commit's). */
function tagNotes(root, tag) {
  try {
    if (git(root, 'cat-file', '-t', `refs/tags/${tag}`) !== 'tag') return '';
    return git(root, 'tag', '-l', '--format=%(contents)', tag);
  } catch { return ''; }
}

export async function pack({ root = ROOT, tag, out = join(root, 'release'), ditto = (args) => execFileSync('/usr/bin/ditto', args, { stdio: 'inherit' }) } = {}) {
  const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
  checkTag(tag, version);
  const sources = {
    ui: join(root, 'dist'),
    core: join(root, 'src-tauri', 'target', 'release', 'bundle', 'macos', 'Xanditur.app'),
  };
  for (const [piece, path] of Object.entries(sources)) {
    if (!existsSync(path)) throw new Error(`The ${piece} build is missing: ${path}`);
  }
  if (!existsSync(join(sources.ui, 'index.html'))) throw new Error('The interface build has no index.html.');

  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  ditto(['-c', '-k', sources.ui, join(out, ASSETS.ui)]);
  ditto(['-c', '-k', '--keepParent', sources.core, join(out, ASSETS.core)]);

  const files = {};
  for (const piece of ['ui', 'core']) {
    const path = join(out, ASSETS[piece]);
    const bytes = statSync(path).size;
    checkAssetSize(ASSETS[piece], bytes);
    files[piece] = { bytes, sha256: await sha256File(path) };
  }
  const manifest = buildManifest({ version, tag, coreApi: readCoreApi(root), notes: tagNotes(root, tag), fingerprints: await fingerprintAll({ root }), files });
  writeFileSync(join(out, MANIFEST), `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const tag = process.env.RELEASE_TAG || process.env.GITHUB_REF_NAME || process.argv[2];
    const m = await pack({ tag });
    console.log(`Packed ${m.tag} into release/:`);
    for (const [piece, p] of Object.entries(m.pieces)) console.log(`  ${p.asset.padEnd(20)} ${String(p.bytes).padStart(11)} bytes  ${piece}  ${p.sha256.slice(0, 12)}`);
  } catch (e) {
    console.error(`\n${e.message}`);
    process.exit(1);
  }
}
