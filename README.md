<div align="center">

# Xanditur

**A slides player where every slide is a file, with a phone as the remote**

Built with [Tauri](https://tauri.app) · Rust · Svelte 5 · Vite · pdf.js

`macOS Apple Silicon` &nbsp;·&nbsp; `Maltese UI` &nbsp;·&nbsp; `private project`

[Quick start](#quick-start) · [Features](#features) · [Technical reference](#technical-reference) · [Current limitations](#current-limitations) · [Development](#development)

</div>

> Documentation checked against the source on **2026-12-02**. Version 1.0.0 is written but **the Mac build has not been run yet** (see Current limitations).

## Overview

Xanditur plays a **Sekwenza**: a list of files. A PDF contributes one slide per page; an image or a video is one slide. The
presentation is drawn on an **output window** on the display you choose (a projector, a TV); the **presenter view** stays on the
laptop (current and next slide, timer, notes, the filmstrip); a **phone** on the same Wi-Fi works as a remote.
It is the sister app of Banditur: same look, same update method, Mac only.

## Quick start

On an Apple silicon Mac with Rust and Node 20.x or 22+:

```bash
npm install
npm run tauri dev       # try it
npm run build:local     # build and install into /Applications/Xanditur.app
```

Then: **Home → Sekwenza ġdida**, drag PDFs, images and videos from Finder into the window, reorder them, **Preżentazzjoni → Ibda**.
To use a phone: click **Remote (phone)** in the presenter view (it starts the remote and shows a dialog with the QR code and link; closing the dialog leaves it on, the button shows how many phones are connected, **Itfi r-remote** in the dialog turns it off), scan the QR code (same Wi-Fi), and choose **Allow** if macOS asks about incoming connections. On the phone the buttons sit in a bar at the bottom; swipe the pictures left/right for next/previous; the slide list is folded away so a stray tap cannot jump; a red bar shows when the connection drops.

## Features

| Area | What it does |
|------|--------------|
| **Home** | Your sequences (newest first), create, open, duplicate, delete (with Undo), **Import…** a folder made by Export |
| **Sekwenza** | Drag files from Finder; reorder rows by dragging; remove; duplicate; add with a file dialog. Per slide: notes; video: autoplay (on by default), loop, at the end *wait* or *next*; image/PDF: advance by itself after N seconds. Files are referenced by path, never copied. A missing file is marked in the list (never an error). **Sib il-files…** looks in a folder (and its subfolders, by file name) for every missing file at once; **Sib…** on a row points at one file and then looks in its folder for the rest. **Export…** makes one folder with `sequence.json` and a copy of every file, for another Mac or a USB stick. **Keynote / PowerPoint** (`.key`, `.pptx`, `.ppt`, `.odp`) become a PDF when added (Keynote, else LibreOffice, else PowerPoint, whichever is installed); *Erġa' kkonverti* in Options after the deck changed |
| **Output window** | A black second window, fullscreen on the chosen display (default: the display that is not the main one), letterboxed, crossfade 0 or 200 ms. Video audio comes from here |
| **Presenter view** | Current and next slide, `n / N`, elapsed timer, clock, notes, filmstrip: click to jump, **drag to reorder** (the whole file moves, a PDF with all its pages; saved to the sequence; the slide on screen stays on screen; the phones get the new order). Keys below |
| **Remote** | *Remote (phone)* starts a small server while presenting; the phone gets big Next/Previous, black, current and next thumbnail, notes, timer, the slide list, and video play/pause |
| **Settings** | Output display, crossfade, theme (follows the system), shortcuts, updates card |
| **Anywhere** | `⌘K` finds screens, settings and sequences; `⌘,` Settings; `⌘1/2/3` Home, Sekwenza, Preżentazzjoni |

**Keys while presenting**: `→` `Space` `PageDown` next · `←` `PageUp` previous · `Home` `End` first/last · `B` black screen · `P` play/pause a video · `Esc` stop (asks first). Clickers that send PageUp/PageDown work.

## Technical reference

### Module map

| Layer | Files |
|-------|-------|
| Entry | `src/main.js` (mounts `Output.svelte` when `window.__XANDITUR_OUTPUT__` or `#output`, else `App.svelte`) |
| Pure logic | `src/show/playlist.js` (file kinds, add/move/remove/duplicate, cleaning stored data, expanding to slides), `nav.js` (navigation state machine, key and phone-command mapping, clock), `remote-state.js` (what phones and the output are allowed to see), `displays.js` (default output display); `src/lib/paths.js`, `format.js`, `visible.js`, `palette.js`, `updates.js` |
| State | `src/lib/app.svelte.js` (view, settings, toasts, confirm), `shows.svelte.js` (sequences: load, debounced save, check files, Undo delete), `presenter.svelte.js` (the controller of a running presentation), `updates.svelte.js` |
| Rendering | `src/lib/pdf.js` (pdf.js, lazy, cache of 4 open documents), `media.js` (slide canvases and JPEG thumbnails, LRU cache) |
| Rust commands | `src-tauri/src/presentations.rs`, `output.rs`, `remote.rs`, `platform.rs`, `components.rs`, `ui_loader.rs`, `release_update.rs` |
| Tauri-free Rust | `src-tauri/logic/src/`: `release.rs` (update rules and the helper script), `download.rs`, `components.rs`, `ui_choice.rs`, `store.rs`, `remote.rs` (server), `assets/remote.html` |

### Data

- **Sequences**: one JSON file per sequence in `~/Library/Application Support/app.xanditur.desktop/presentations/<id>.json` (written atomically, newest `updated` first). It holds paths, not files.
- **Settings** (theme, display, crossfade): the web view's local storage, read defensively.
- **Components folder**: `~/Library/Application Support/app.xanditur.desktop/components/` (see In-app updates).
- **Converted decks**: `~/Library/Application Support/app.xanditur.desktop/converted/<name>-<hash>.pdf` (hash of path, size and modified time, so a changed deck gives a new PDF and an unchanged one is not converted again). The item keeps the deck's path as `source`.
- **Export folder**: `<name>/sequence.json` (`format: "xanditur-sequence"`, `version: 1`, paths relative: `files/<name>`) + `files/` (each file once; same names get ` (2)`). Import refuses paths that are absolute or contain `..`, and uses the files where they are (in that folder).
- The app never writes to, moves or changes the files a sequence names (export and conversion only read them).

### Presenting

`presenter.svelte.js` starts a presentation: it saves the sequence, counts the pages of every PDF, checks that the files exist (missing ones
are counted in a warning and show as a warning slide), allows the files through the asset protocol, opens the output window on the chosen display
(`displays_list` → `output_open`; fullscreen only when it is a different display from the presenter's, otherwise a window), and listens to keys, the output window and the phone.
The state `{ index, count, black, playing }` lives in `nav.js` and changes only through `reduce(state, action, slides)`. After every change the
controller sends `output://state` to the output window and `remote_publish` to the phones. The output window answers `output://ready`
when it has drawn and forwards keys (`output://key`), so a clicker works whichever window has focus.

On macOS, one AVFoundation player supplies the audio and decoded video frames. One frame is read on the audience display clock and
submitted to native layers over the audience stage and presenter preview. The presenter can skip a frame if its layer is busy. Browser
mock mode uses a web video in the output window. The desktop reports position, errors, and end of playback through `output://video`.

### Remote

A server (`axum` 0.7, in `src-tauri/logic/src/remote.rs`) exists **only while presenting**: `remote_start` binds `0.0.0.0` on a free port,
`remote_stop` (or stopping the presentation, or quitting) closes it. Once stopped it answers nothing.

- **Token**: 128 random bits (32 hex digits) in the URL (`http://<ip>:<port>/?t=<token>`, shown as text and a QR code). **Every** request and WebSocket upgrade needs it; it is compared in constant time. A new token for every start.
- **LAN only**: a peer whose address is not private (RFC 1918, link-local, loopback) is refused.
- **Files by index only**: `GET /thumb/<index>?t=…` serves a JPEG the app made and uploaded (`remote_set_thumb`). No route takes a path; there is no file serving at all.
- **Limit**: 16 clients at once.
- **Phone page**: plain HTML/JS embedded in the binary (`logic/assets/remote.html`), no external requests, Maltese UI.
- **WebSocket**: the server sends `{"type":"state","index","count","black","playing","isVideo","startedAt","title","notes","slides":[{"t","k"}]}` whenever the state changes (and on connect). The phone sends `{"cmd":"next"|"prev"|"black"|"play"|"pause"}` or `{"cmd":"goto","index":N}`. A command goes to Rust, then as `remote://command` to the main window, which applies it through the same `reduce` as a key press. The desktop is the source of truth.
- Phones never receive paths, only titles, notes and kinds (`remote-state.js` builds the message and has a test for that).

### Rust commands

`presentations_list`, `presentation_save`, `presentation_delete`, `files_exist` · `allow_file`, `allow_folder`, `reveal_in_finder` ·
`displays_list`, `output_open`, `output_close`, `video_update`, `video_surface` · `remote_start`, `remote_stop`, `remote_status`, `remote_publish`, `remote_set_thumb`,
`remote_clear_thumbs` · `components_status`, `interface_ready`, `reload_interface` · `update_status`, `update_install`, `update_restart`,
`update_clear_result` · `video_poster` · `export_show` (progress event `export://progress`), `import_show`, `find_files`, `convert_deck`. `CORE_API` (in `src-tauri/src/components.rs`) is the version of this set.

### Build internals

`src-tauri` is a Cargo **workspace**: the app crate `xanditur` (lib `xanditur_lib`, needs Tauri) and `src-tauri/logic` (`xanditur-logic`, no Tauri).
`npm run test:rust` tests the logic crate on any OS; the app crate needs the Mac's web view libraries.

**Pieces.** Two: the **interface** (everything `vite build` makes) and the **app core** (the Rust app). Each has a fingerprint, a SHA-256 over its input files
(`scripts/lib/pieces.mjs`); the app's own version number is hashed out, so a release that only changes screens changes only the interface fingerprint.

**`npm run build:local`** compares the fingerprints with `.build-cache/manifest.json` and with what is installed, prints a plan, and builds and installs
only what changed: the interface goes to `<components>/ui/<n>/` (written beside, checked, renamed, then `installed.json` is switched; the previous
version is kept), the app is built with `tauri build --bundles app --config src-tauri/tauri.local.json` (ad-hoc signed) and replaces the installed `.app`.
It records the fingerprints in `<components>/pieces.json`, which is what the in-app update compares with.

### In-app updates

Settings → Aġġornamenti reads `https://github.com/Jacques-X/Xanditur/releases/latest/download/manifest.json` at start and every 3 hours.

1. An update is offered only when the manifest's version is **higher** than the installed one, and only for pieces whose fingerprint differs from `pieces.json`.
2. Each piece downloads over https with progress, and its size and SHA-256 are checked before anything is used.
3. The **interface** is unpacked (`ditto`) into `ui/<n>.partial`, checked for `index.html`, renamed to `ui/<n>`, and `installed.json` switched last; it reloads without a restart. It carries `ui.json` with the `needsCoreApi` it was built for: if the installed core is older, the loader refuses it.
4. The **app core** is unpacked into `staged-app/` with `pieces.next.json`. The running app is untouched until *Restart*: then `update-helper.sh` (static, arguments only) waits for the app to quit, moves the old `.app` aside, moves the new one in (putting the old one back if that fails), clears the quarantine flag, records the result in `update-result.json` and reopens the app.
5. **Safety net**: if a newly installed interface never reports ready (`interface_ready`), the next start marks it bad and goes back to the previous one, or the interface embedded in the app.
6. In `tauri dev` (not running from a `.app`) the card says updates are not available.

The rules (versions, manifest, which pieces, the helper script and its tests) are in `src-tauri/logic/src/release.rs`; the Tauri side is `release_update.rs`.
The release flow is in RELEASE.md.

### Dependencies

Runtime: `@tauri-apps/api`, plugins `dialog` and `opener`, `pdfjs-dist` 4.10.38 (legacy build, its worker is bundled and served locally), Svelte 5.
Rust: `tauri` 2, `axum` 0.7, `tokio`, `ureq` 2, `sha2`, `qrcode`, `serde`. Dev: Vite 6, `@sveltejs/vite-plugin-svelte`, `@tauri-apps/cli`.
No fonts are downloaded: the interface uses the system fonts.

## Current limitations

- The whole Rust workspace compiles and passes `cargo test` on Linux (with the GTK/WebKit libraries); the Mac build runs (`npm run tauri dev`). Converting Keynote / PowerPoint files, export to a USB stick and relinking have not been tried on a real Mac yet; the PowerPoint path (AppleScript `save … as save as PDF`) is the least certain, and PowerPoint's sandbox may ask for access to the folder.
- Unverified on a Mac: the macOS fullscreen behaviour of the output window on a second display (Spaces); the pdf.js worker under the Tauri asset store; the first-run firewall prompt for the remote.
- The remote works on a trusted local network. It is plain HTTP and WebSocket, protected by the random token, private-address check and the fact that it runs only while presenting; it is not for the internet and not for networks where strangers can sniff traffic.
- Notes are per file, not per PDF page.
- Supported types: PDF, JPG, PNG, WEBP, GIF (shown as a still image), MP4, MOV, M4V. What WebKit cannot decode (some HEVC or ProRes files) shows as an error on the slide.
- Files are referenced by path: moving them in Finder breaks a sequence until they are found again (**Sib il-files…**); renaming them needs **Sib…** on each row, because the search is by name.
- No transitions beyond a crossfade; no editing of slides; Keynote / PowerPoint only through a PDF (no animations or builds; videos inside a deck are lost); no Windows.
- The app is ad-hoc signed and not notarized; a manual first install may need right-click → Open.
- Update progress, restart and the helper script are tested on Linux with a fake `open`; the real swap of a signed `.app` on macOS is untested.

## Development

```bash
npm install
npm run dev             # http://127.0.0.1:5173/?mock — the UI in a browser with sample data (open /#output in a second tab)
npm run tauri dev       # the real app
npm run check           # tests + build
npm run test:rust       # the Tauri-free Rust tests
```

Conventions, where things live and gotchas are in AGENTS.md; why things are the way they are is in DECISIONS.md.
