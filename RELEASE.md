# Xanditur Release Flow

Checked against the release workflow and scripts on **2026-12-02** (first version, 1.0.0).

There is nothing to deploy: no backend, no database. Shipping a version is: checks, bump, commit, tag, push the tag.
GitHub Actions builds the Mac app and publishes it; every Mac updates itself from the release.

## One-time setup

- Create the GitHub repository **`Jacques-X/Xanditur`** and keep it **public**: the app downloads releases without a token.
- Push `main`. Settings → Actions → General: workflow permissions "Read and write", or rely on `permissions: contents: write` in `release.yml`.
- There is no signing key and no Apple Developer account: the app is **ad-hoc signed** by the workflow (`signingIdentity: "-"` in
  `src-tauri/tauri.local.json`) and is not notarized. The first manual install (from a zip downloaded in a browser) may need
  right-click → Open, or `xattr -dr com.apple.quarantine /Applications/Xanditur.app`. Updates installed by the app itself clear the quarantine flag.
- **The first version must be installed by hand** (`npm run build:local`, or download `Xanditur.app.zip` from the release). From then on the app updates itself.
- Commit `src-tauri/Cargo.lock` after the first Mac build (cargo extends it) and `package-lock.json`: fingerprints hash both.

## Build prerequisites (local builds and development)

Apple silicon Mac, Xcode command line tools, Rust stable, Node 20.x or 22+. `npm install`, then `npm run build:local`.
No other tools. `build:local` builds the interface and/or the app, whichever changed, copies the interface into the components
folder (`~/Library/Application Support/app.xanditur.desktop/components/ui/<n>/`) and replaces `/Applications/Xanditur.app`.
Quit Xanditur first.

## Desktop App

`.github/workflows/release.yml` runs on `macos-latest` (about 15–30 minutes) and a *publish* job. The tag's GitHub release holds
three assets: `ui.zip`, `Xanditur.app.zip`, `manifest.json`. The manifest holds the version, notes, the core API number, and per
piece the fingerprint, size and SHA-256. Each Mac compares the fingerprints with what it has and downloads only what changed
(README → In-app updates). *publish* creates the release as a **draft**, uploads, then makes it public and latest, so nobody sees half a release.

### Shipping a new version

1. Run the checks: `npm run check`, `npm run test:rust`, and a click-through at `?mock` and in `npm run tauri dev`.
2. Bump the version in the places listed under "Version numbers" and commit it on `main`.
3. Tag it **annotated** (the message becomes the release notes shown in Settings: write what changed, in Maltese or English):
   `git tag -a vX.Y.Z -m "<what changed>"`.
4. `git push origin main vX.Y.Z`. The *Release* workflow starts on the tag: tests, interface, app, packing, then publish
   (draft, upload, manifest last, make public). Watch it in the repository's **Actions** tab; do not run `gh release create` by hand.
5. When it is green, the release is public. Macs see it in Settings → Aġġornamenti (checked at start and every few hours), or at once with *Iċċekkja issa*.

The workflow refuses a tag that is not `v` + the version in `package.json`. It can also be started by hand (Actions → Release →
Run workflow, with an existing tag) to build a tag again if nothing was published.

**If the build fails**: nothing is published; fix the cause and push the **next patch** version. Do not move a tag that is already on GitHub.
**If publish fails**: a **draft** release may be left behind (invisible to the apps). Delete it (`gh release delete vX.Y.Z --yes`)
before re-running; keep the tag only if nothing was public, otherwise release the next number.

### Version numbers

The same number must be in: `package.json`, `package-lock.json` (the root `version` and `packages[""].version`),
`src-tauri/Cargo.toml`, `src-tauri/Cargo.lock` (the `xanditur` package) and `src-tauri/tauri.conf.json`. `cargo` and `npm install` update
the two lock files when you run them after changing the manifests. Check with `git grep -n '"1.0.0"'` (replace by the old number).

### Which pieces a release carries

Both pieces are always uploaded, but a Mac downloads only the ones whose **fingerprint** differs from what it recorded:

- **interface** (`ui.zip`): `src/`, `index.html`, `vite.config.js`, `package-lock.json`, `public/`. A screens-only release is a few MB and needs no restart.
- **app core** (`Xanditur.app.zip`): `src-tauri/` (`src`, `logic`, `Cargo.*`, `tauri*.json`, `capabilities`, `icons`). Needs a restart: the app swaps itself.

The version number is hashed out of the files that carry it, so a bump alone changes neither piece. Bump `CORE_API` when a Rust command
changes shape; an interface that needs a newer core than the installed one is not used (README → In-app updates).

## After a release

- On a Mac with the previous version: Settings → Aġġornamenti → *Iċċekkja issa* shows the new version; *Aġġorna* downloads and installs it.
- Check on a clean Mac (or a new user) that the app opens, a PDF imports, the output window opens on the second display and a phone can connect.
- `https://github.com/Jacques-X/Xanditur/releases/latest/download/manifest.json` must open in a browser and list `ui` and `core`.
