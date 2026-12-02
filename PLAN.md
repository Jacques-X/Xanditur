# Xanditur — build plan (temporary: delete when v1.0.0 ships)

Xanditur is Banditur's sister app: a slides player where every slide is a file, controlled from a phone over the
local network. Tauri 2 (Rust) + Svelte 5, **macOS Apple Silicon only**. UI in Maltese with English technical terms.
Repo: `github.com/Jacques-X/Xanditur` (must be **public**: the updater reads releases unauthenticated).
Reference app: `../Banditur` (read its AGENTS.md, README "Technical reference", RELEASE.md, DECISIONS.md first).

## Principles carried over from Banditur
- **Four docs only**, tracked, kept in sync with code in the same change: AGENTS.md (commands, architecture,
  where code lives, conventions, gotchas), README.md (what it does, setup, technical reference, current limitations),
  RELEASE.md (release runbook), DECISIONS.md (why, dated entries, history kept). No other Markdown; this plan is deleted when v1 ships.
- Svelte 5 runes. Logic that can be pure lives in a `.js` beside the view with a `*.test.mjs` (`node:test`).
- Saved data read defensively (Banditur's `ls.list()` / `ls.object()` pattern) so a wrong-shaped value never breaks start-up.
- Errors reach the user through `friendlyError()` and Maltese strings in `src/strings.js`. Toasts bottom-centre, errors stay.
- `Modal.svelte` owns focus trap / Esc / focus return; `confirm()` via `ConfirmDialog.svelte`. `⌘K` go anywhere, `⌘,` Settings.
- Same look: copy `src/styles/tokens.css` + `base.css`, Toolbar, Modal, Toasts, ConfirmDialog, CommandPalette, Icon;
  theme follows the system; same window chrome (Overlay title bar, traffic lights at 20,28).
- Paths only through `lib/paths.js`; `await allowFolder(path)` before showing a user file via the asset protocol.
- Tauri commands: `#[tauri::command]` in a feature module, registered in `lib.rs`, `Result<T, String>`, heavy work in
  `spawn_blocking`; bump `CORE_API` when a command changes shape. Downloads/unzip/reveal via a `platform.rs` (Mac-only copy).
- `?mock` dev mode: UI in a browser with sample data, never ships.
- Never overwrite or write into the user's files. Never put a user path into a shell string.
- `npm run check` = tests + build; Rust unit tests with `cargo test`.

## Updates and releases (same method as Banditur, Mac only)
- Tag `vX.Y.Z` → `.github/workflows/release.yml` on `macos-latest` builds and publishes: `manifest.json`,
  `ui.zip`, `Xanditur.app.zip`. Publish job creates a **draft**, uploads, then flips it to latest.
- Pieces: **interface** and **app core** only (no engine, no models, no Python). Fingerprints per piece
  (`scripts/lib/pieces.mjs`); app version hashed out of the core fingerprint so a screens-only release downloads only `ui.zip`.
- `release_update.rs` reads `releases/latest/download/manifest.json`, offers an update only when higher, downloads only
  pieces whose fingerprint differs from `<components>/pieces.json`, SHA-256 checked; interface installed via `.partial` → rename
  and loaded by a `ui_loader.rs`; app core staged and swapped after quit by a static `update-helper.sh` (args only, `ditto`).
- `npm run build:local` builds changed pieces and installs the app (`--dry-run`, `--force`, `--yes`, `--no-app`).
- Strip everything Windows, engine, models and Python from the ported code.

## Features (v1)
1. **Sekwenza (playlist)**: drag files from Finder into the window; reorder by drag; remove; duplicate.
   Types: PDF (one slide per page, rendered with bundled `pdfjs-dist`, offline), JPG/PNG/WEBP/GIF, MP4/MOV/M4V.
   Files are referenced by path (not copied); a missing file shows a warning, never crashes. Per-slide options:
   notes; video: autoplay (default on), loop, at end → wait | next; image/PDF: optional auto-advance seconds.
   Presentations saved as JSON in the app data folder, listed on Home; `Esporta` copies all files + JSON into a folder (later).
2. **Output window**: a second Tauri window, black, fullscreen on the chosen display (default: the non-main display),
   letterboxed fit, crossfade 0/200 ms. Video plays here only (audio from here).
3. **Presenter view** (main window): current + next, slide n/N, elapsed timer, clock, notes, filmstrip to jump.
   Keys: →/Space/PageDown next, ←/PageUp previous, B black screen, Home/End, Esc stop. (Clickers send PageUp/Down.)
4. **Remote (phone)**: "Ixxandir" toggle starts an `axum` server on `0.0.0.0:<free port>` only while presenting; stops on end.
   Shows IP + QR code (URL contains a random token). Every HTTP and WebSocket request needs the token. Phone page
   (plain HTML/JS embedded in the binary, same tokens.css look): big Next/Previous, black, current/next thumbnail,
   notes, timer, slide list to jump, video play/pause. WebSocket JSON: state broadcasts; commands next|prev|goto|black|play|pause.
   Files are served **only by slide index** (thumbnails cached by the app), never by path. Multiple phones may connect.
5. **Settings**: output display, remote port (auto), theme, updates card (as Banditur).

## Out of scope for v1
Windows, transitions beyond crossfade, slide editing, PPTX/Keynote import, internet (non-LAN) remote.

## Build checks available
The agent's shell is a Linux VM: `npm test`, `npm run build`, and `cargo test` where possible. The real Mac build
(`npm run tauri dev`, `npm run build:local`) is run by Jacques on the Mac; say so, do not claim the app was built.
