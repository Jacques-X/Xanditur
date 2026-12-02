# AGENTS.md

Guidance for AI coding agents working in this repository. Read this first; it is short on purpose.
Anything that explains *how a feature works* is in README.md → "Technical reference".

## Documents

Four project documents, all tracked in Git. Keep them in sync with the code in the same change.
Nothing is described in two places: put a fact where it belongs and link to it.

| File | Holds |
|------|-------|
| **AGENTS.md** (this file) | Commands, the architecture diagram, where each kind of code lives, conventions, gotchas |
| **README.md** | What the app does, setup, the technical reference (module maps, data flows, the remote protocol, build internals) and the current limitations |
| **RELEASE.md** | Release runbook: bump, commit, tag, push the tag; GitHub Actions builds and publishes; post-release checks |
| **DECISIONS.md** | Why deliberate choices were made. Keep history; mark superseded details |

If a change makes a statement in any of them wrong, fix it in the same change. If a change is a deliberate
trade-off, add a DECISIONS.md entry. Do not add other Markdown files; `PLAN.md` is temporary and is deleted when v1.0.0 ships.

## What this is

**Xanditur** — a Tauri 2 desktop app (Rust + Svelte 5) for **macOS Apple Silicon only**: a slides player where every slide
is a file (PDF pages, images, videos). The *Sekwenza* is a playlist of files; the presentation runs on an output window on
another display, the presenter view stays on the main window, and a phone on the same Wi-Fi works as a remote. Sister app of
Banditur (same look, same update method). The UI is Maltese with English technical terms. No account, no cloud, no engine.

## Setup and commands

```bash
npm install
npm run build:local     # builds what changed and installs the app into /Applications
```

Needs macOS on Apple silicon, Rust + Cargo, Node 20.x or 22+. Nothing else (no Python, no cmake).

| Command | Purpose |
|---------|---------|
| `npm run tauri dev` | App with hot reload |
| `npm run dev` → `http://127.0.0.1:5173/?mock` | UI in a browser with sample data and a fake PDF; no Tauri (mock never ships). Open `#output` in a second tab for the output window; the two talk over a BroadcastChannel |
| `npm test` | All `*.test.mjs` under `src/` and `scripts/` (`node:test`) |
| `npm run build` | Vite build into `dist/` |
| `npm run check` | test + build |
| `npm run test:rust` | `cargo test -p xanditur-logic`: the Tauri-free Rust (updates, remote server, store, interface choice). Runs on any OS |
| `cargo test --manifest-path src-tauri/Cargo.toml --workspace` | Also the app crate's tests (needs the Mac, or Linux with webkit2gtk; `dist/` must exist) |
| `npm run build:local` | Build only changed pieces and install them (`--dry-run`, `--force ui,core`, `--yes`, `--no-app`, `--app <path>`) |
| `node scripts/release-pack.mjs [tag]` | Run by the release workflow after the build: zips the two pieces into `release/` and writes `manifest.json`; the tag must be `v` + the `package.json` version |

Checks after any change: `npm run check`, `npm run test:rust` when `src-tauri/` changed, and a click-through of the touched
screens at `?mock`. The real app (`npm run tauri dev`) must be run on the Mac: the author's Linux sandbox cannot build it.

## Architecture

```text
Main window (Svelte 5)  ── presenter view, Sekwenza editor, Home, Settings
  |-- Tauri IPC --> Rust commands (src-tauri/src/*.rs)
  |       |-- presentations/*.json in the app data folder (the files a sequence names are referenced by path, never copied)
  |       |-- output window (second Tauri window, same index.html with window.__XANDITUR_OUTPUT__)
  |       |-- remote server (axum + WebSocket, only while presenting) <-- phone browser (embedded page, token in the URL)
  |       '-- GitHub Releases --> in-app update (interface + app core)
  '-- events: output://state|ready|key|video, remote://command, update://progress
Output window (Svelte 5, no chrome) ── draws the current slide, crossfade, plays video
Shared pure Rust: src-tauri/logic (crate xanditur-logic) — no Tauri, tested anywhere
```

The **main window is the source of truth**. It owns the navigation state (`src/show/nav.js`) and sends the output window
what to draw (`output://state`); phone commands arrive in Rust and are forwarded to the main window (`remote://command`).
The phone gets state JSON back through `remote_publish`.

## Where code lives

| Kind | Place |
|------|-------|
| Pure UI logic (testable) | `src/show/*.js` (playlist, navigation state machine, what phones and the output may see, display choice), `src/lib/*.js` |
| Views | `src/views/*.svelte` (Home, Sekwenza, Presenter, Output, Settings) |
| Shared components | `src/components/` (Modal, Toasts, ConfirmDialog, CommandPalette, Toolbar, Icon, Thumb) |
| Stores (runes) | `src/lib/*.svelte.js` (`app`, `shows`, `presenter`, `updates`) |
| All user-facing text | `src/strings.js` (Maltese) |
| Tauri wrappers | `src/lib/tauri.js` (invoke, events, dialogs, drag-drop, `?mock` hooks); mock data in `src/lib/mock.js` |
| PDF and image rendering | `src/lib/pdf.js`, `src/lib/media.js` |
| Rust commands | `src-tauri/src/` (`presentations`, `output`, `remote`, `platform`, `components`, `ui_loader`, `release_update`, `video_poster`, `files` (export / import / find / convert decks; pure part in `logic/src/bundle.rs`)), registered in `lib.rs` |
| Rust that needs no window | `src-tauri/logic/src/` (`release`, `download`, `components`, `ui_choice`, `store`, `remote`) and `logic/assets/remote.html` (the phone page) |
| Build and release scripts | `scripts/` (`build-local.mjs`, `release-pack.mjs`, `lib/pieces.mjs`, `lib/components.mjs`, `lib/release.mjs`) |

## Conventions

- **Words**: the UI is Maltese, but technical words are always English (file, image, page, slide, notes, timer, black screen, output, display, window, remote, update, version, Settings, Appearance, Options…), with Maltese grammar around them (`il-file`, `l-files`, `bil-version`). The list is at the top of `src/strings.js`; Rust error strings and the phone page follow it too.
- Svelte 5 runes. Logic that can be pure lives in a `.js` beside the view, with a `*.test.mjs` (`node:test`).
- Saved data is read defensively (`ls.list()` / `ls.object()` in `app.svelte.js`; `cleanPresentation` in `playlist.js`): a wrong-shaped value never breaks start-up.
- Errors reach the user through `friendlyError()` and Maltese strings in `src/strings.js`. Toasts bottom-centre; errors stay until closed.
- `Modal.svelte` owns focus trap, Esc and focus return; ask with `confirm()` (`ConfirmDialog.svelte`). `⌘K` go anywhere, `⌘,` Settings, `⌘1/2/3` screens.
- Paths go through `lib/paths.js`. Before showing a user file through the asset protocol call `allowFile(path)` (or `allowFolder`).
- A Tauri command is `#[tauri::command]` in a feature module, registered in `lib.rs`, returns `Result<T, String>` with a Maltese message; heavy work runs in `spawn_blocking`. **Bump `CORE_API`** (`src-tauri/src/components.rs`) when a command changes shape: an installed interface that needs a newer core is refused.
- Anything that can be tested without a window goes in `src-tauri/logic`, not the app crate.
- **Never write into the user's files.** The app only writes its own folders (app data, components folder). Never put a user path into a shell string: spawn with argument arrays.
- The remote server runs only while presenting, answers nothing without the token, and serves slide images only by index (README → Remote).
- System fonts only (the app works offline); no network call except the update check and the remote server.
- Versions: `package.json`, `package-lock.json` (two fields), `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock` (the `xanditur` entry), `src-tauri/tauri.conf.json` (RELEASE.md → Version numbers).

## Gotchas

- **WebKit and files**: videos and images load through the `asset:` protocol; the CSP and `assetProtocol.scope` in `tauri.conf.json` must allow the folder (`$HOME/**`, `/Volumes/**`). A file outside the scope shows as missing.
- **pdf.js worker**: bundled and served from the app itself (`?url` import). Vite renames `.mjs` assets to `.js` (`vite.config.js`) because the Tauri asset store serves `.mjs` with a wrong MIME type. The CSP needs `worker-src 'self' blob:` and `script-src 'wasm-unsafe-eval'`.
- **Drag and drop**: files come from Finder through Tauri's drag-drop event (`onDragDrop`), not the HTML5 API. Reordering rows uses pointer events for that reason: HTML5 drag inside the page conflicts with the native drop handler.
- **Output window**: a second window with the same `index.html`; `main.js` mounts `Output.svelte` when `window.__XANDITUR_OUTPUT__` is set. Closing the main window destroys it (`lib.rs`). It needs its own capability entry (`capabilities/default.json` lists both labels).
- **Updates**: the running `.app` is never modified while it runs; the app core is staged and swapped by `update-helper.sh` after quit (README → In-app updates). `update-helper.sh` receives arguments only.
- **Fingerprints** hash the version out of the versioned files (`scripts/lib/pieces.mjs`): a version bump alone changes no piece.
- The first time the remote listens, macOS asks to allow incoming connections (firewall). Without it phones cannot connect.
- **Slide pictures** (`lib/media.js`, `components/Thumb.svelte`): images are read with `fetch` → `createImageBitmap`, never an `<img>` on the asset URL (WebKit taints the canvas and `toBlob()` throws). A video's first frame comes from macOS Quick Look (`video_poster` in `src-tauri/src/video_poster.rs`, `/usr/bin/qlmanage -t`, PNG bytes): the asset protocol sends no CORS header, so a `<video>` taints the canvas and `crossOrigin` makes it fail to load. Nothing assumes 16:9: `Thumb` measures its box (ResizeObserver) and draws at that size × `devicePixelRatio` (max 2, rounded up to 64 px steps, `lib/thumbsize.js`), at the file's own shape; the **stage is always 16:9** (`STAGE` in `lib/thumbsize.js`): the output window centres a 16:9 stage on black and fits every file in it (`object-fit: contain`, PDFs drawn for the stage's size and never sized by inline CSS, so they cannot be squeezed); presenter previews, the filmstrip and the phone use the same 16:9 (`pres.output.aspect`, `aspect` in the phone state). A video slide in the presenter shows a muted live `<video>` that follows the output (play/pause, jumps when > 0.5 s away); Sekwenza shows each file bare at its own shape.
- **Decks → PDF** (`src-tauri/src/files.rs`): `osascript -e <script> <in> <out>` with `on run argv` (paths are arguments, never script text); Keynote first, then LibreOffice (`soffice --headless --convert-to pdf` into a private folder), then PowerPoint for `.pptx/.ppt`; 5-minute timeout; output via `.partial.pdf` → rename. `src-tauri/Info.plist` carries `NSAppleEventsUsageDescription` (Tauri merges it), without which macOS refuses to let the app drive Keynote. Keynote is quit afterwards only if Xanditur started it.
