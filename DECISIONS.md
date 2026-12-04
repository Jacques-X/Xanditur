# Decisions

A short log of the non-obvious product and architecture decisions behind Xanditur — the *why* that the README, AGENTS.md
and RELEASE.md don't capture. Add an entry when a choice would otherwise be re-litigated later.

Reviewed against the source on **2026-12-02**. Dated entries are in date order and preserve history; a superseded choice says so
in its heading *(superseded …)*, so the current decision is the latest entry on a subject. Current implementation details belong
in AGENTS.md and README.md.

---

## Product

### Who it's for
Xanditur is Banditur's sister app, for the same Maltese band and festa committees (każini u għaqdiet): playing a sequence of PDFs,
pictures and videos on a screen or projector, with a phone as the remote. The UI is **Maltese-first** with English technical terms
(*Sekwenza*, *Preżentazzjoni*, *Ixxandir*), in `src/strings.js`.

### Every slide is a file
**Decision (2026-12-02):** a presentation is a list of **files** (PDF, image, video); there is no slide editor and no PPTX/Keynote import.
A PDF gives one slide per page. **Why:** the committees already make their material in other tools and export it; a player that
accepts what they have is small, reliable and offline. **Trade-off:** no transitions beyond a crossfade, no per-slide text.

### Files are referenced by path, not copied
**Decision (2026-12-02):** a sequence stores the path of each file; nothing is copied, moved or changed. **Why:** videos are big, copying
doubles the disk use and takes minutes at the moment someone drags a file in, and the app must never touch the user's originals.
**Trade-off:** moving or renaming a file in Finder breaks the sequence until it is put back; the Sekwenza editor and the presenter mark
missing files instead of failing. A later `Esporta` (copy files and JSON into one folder, for another computer) is the answer to portability.

### Notes per file, not per PDF page
**Decision (2026-12-02):** notes belong to a file in the sequence. **Why:** one place to edit, a simple data shape. **Trade-off:** a long
PDF has one note for all its pages. **Revisit if** presenters ask for per-page notes (then store a map page → note on the item).

### Esc asks before stopping
**Decision (2026-12-02):** `Esc` during a presentation asks "stop?" instead of stopping at once. **Why:** it sits next to the keys used all
the time, and a mistaken stop in front of an audience is costly; clickers do not send it.

---

## Architecture

### Separate repository instead of a Banditur monorepo
**Decision (2026-12-02):** Xanditur is its own repository, `Jacques-X/Xanditur`, not a folder inside Banditur. **Why:** the code the two apps
share is small (the styles, a few components, the update method) and is copied rather than packaged; the release flow uses
`releases/latest/download/manifest.json`, so a second app in the same repository would need a second "latest" and a tag scheme that keeps
the two apart, and the Banditur flow (which is tuned and in use) would have to change. Separate repositories keep each `releases/latest` clean and each release
independent. **Trade-off:** a fix to a shared piece (e.g. `Modal.svelte`, the update rules) is made twice. **Revisit if** the shared part
grows past a few files, then extract a package.

### macOS Apple Silicon only
**Decision (2026-12-02):** no Windows, no Intel Mac. **Why:** the machines in use are Apple silicon Macs; Windows would need a second
build, installer and update path (Banditur 2.5.0 shows the cost) for no one who asked. All Windows, Python, engine and model code of
Banditur is left out, so the app has two update pieces instead of four. **Revisit if** a Windows laptop becomes the presenting machine.

### Two update pieces: interface and app core
**Decision (2026-12-02):** the same method as Banditur, reduced to two pieces. The interface (`ui.zip`) is served from
`<components>/ui/<n>/` by `ui_loader.rs` and replaced without a restart; the app core (`Xanditur.app.zip`) is staged and swapped after quit by a
static `update-helper.sh` that only receives arguments. Fingerprints are per piece, with the version hashed out, so a screens-only release downloads only `ui.zip`.
A draft release is made public last, so `releases/latest` never shows half a release. Updates are offered only for a higher version, and SHA-256 and size are checked before use.
**Why:** it works without an Apple Developer account or a signing key, which the signed Tauri updater needed (see Banditur's DECISIONS.md, "Signed updater removed").
**Trade-off:** ad-hoc signing only; no notarization (RELEASE.md).

### The pure Rust is a separate crate without Tauri
**Decision (2026-12-02):** `src-tauri` is a workspace; update rules, download, interface choice, store and the remote server live in `src-tauri/logic`
(`xanditur-logic`), which does not depend on Tauri. **Why:** Tauri needs the Mac's web view libraries to compile; the logic crate (including the real
server, tested over TCP and WebSocket, and the real helper script, run with `/bin/sh`) compiles and tests on any machine, in CI on Linux too.
The app crate only wires it to windows and commands. **Trade-off:** one more `Cargo.toml` and a thin layer of wrappers.

### Remote security: token, index-only files, LAN only, server only while presenting
**Decision (2026-12-02):** the phone remote is an `axum` server with these rules, each tested in `logic/src/remote.rs`:
1. **Token.** A random 128-bit token in the URL (QR code) is required on every HTTP request and WebSocket upgrade, compared in constant time; a new one at every start.
2. **Files only by slide index.** The phone page asks for `/thumb/<index>`; there is no route that takes a path and no directory serving. The thumbnails are JPEGs the app made itself and uploaded.
3. **LAN only.** Peers with a non-private address are refused, even with the token.
4. **Only while presenting.** The server starts with *Ixxandir* and stops when the presentation ends; a stopped server answers nothing, so nothing listens while the app is just open. At most 16 clients.
5. The phone never receives file paths, only titles, notes and kinds (`remote-state.js`).
**Why:** anyone on a venue's Wi-Fi can try addresses; the token makes a guess worthless, and with no path routes there is nothing to read on the computer even if the token leaked.
**Trade-off:** plain HTTP (a certificate for a LAN address is not practical); on a hostile network someone who can sniff traffic can read the token. Not for the internet. macOS asks once to allow incoming connections.

### The main window is the source of truth
**Decision (2026-12-02):** navigation state lives in the main window (`nav.js`); the output window only draws what it is sent, and phone commands go
Rust → main window → the same `reduce` as a key press. **Why:** one state machine, one place to test it; no way for the phone and the keyboard to disagree.
**Trade-off:** the main window must stay open while presenting (closing it ends the presentation and closes the output window).

### Pointer-based reordering
**Decision (2026-12-02):** rows in the Sekwenza are reordered with pointer events, not HTML5 drag and drop. **Why:** files dragged in from Finder arrive through Tauri's native
drag-drop event, which takes over the window's HTML5 drop handling; mixing the two is unreliable. The pure part (`targetIndex`, `move`) is tested.

### pdf.js is bundled; its worker is served locally and renamed to `.js`
**Decision (2026-12-02):** `pdfjs-dist` 4.10.38 (legacy build) is a dependency, not a CDN link; its worker is imported with `?url`, and Vite renames `.mjs` assets to `.js`.
**Why:** the app must work offline; the Tauri asset store served `.mjs` with a MIME type that browsers refuse for module workers, and `.js` avoids the problem. The CSP allows `worker-src 'self' blob:`
and `'wasm-unsafe-eval'`. **Unverified on a Mac** (README → Current limitations).

### System fonts only
**Decision (2026-12-02):** no web fonts. **Why:** the app runs on laptops without internet in halls; the system font stack looks right on macOS and avoids a download or a bundled font.

---

### Audience playback starts before the presenter preview (superseded)

**Decision (2026-12-04):** the muted preview follows the audience player and yields while it buffers. **Why:** the audience
player has the first chance to load and decode the clip. **Trade-off:** the presenter sees the video slightly later.

### Both windows draw frames from one macOS player

**Decision (2026-12-04):** use one AVFoundation player and share its decoded frames with both windows. **Why:** two media
elements had independent clocks and duplicated decoding. **Trade-off:** playback uses native macOS layers coordinated with
the Svelte layout. The app still has one audio output and the presenter can skip frames independently.

## Maintenance

### Four documents, `PLAN.md` temporary
**Decision (2026-12-02):** AGENTS.md, README.md, RELEASE.md and DECISIONS.md, as in Banditur, kept in sync with the code in the same change. `PLAN.md` was the build brief and is deleted when 1.0.0 ships.

### Banditur's emblem and look, in purple
**Decision (2026-12-02):** the icon is Banditur's emblem on purple (`#5B1E8C`) instead of wine, and the accent tokens
(`src/styles/tokens.css`, the phone page in `src-tauri/logic/assets/remote.html`) are the same set shifted to purple
(light accent `#5B1E8C`, hover `#48176F`; dark accent `#B99BEA`, fill `#6D28A8`). **Why:** the two apps read as one family
at a glance in the Dock, and the colour tells them apart. Keep the two files' colours in step.

### Export is a plain folder, import uses it in place
**Decision (2026-12-02):** *Export…* writes `<name>/sequence.json` + `files/` (copies, relative paths), not a zip or a
package. *Import…* reads it and points at the files in that folder; nothing is copied again. **Why:** a folder opens in
Finder, copies to a USB stick (FAT/exFAT-safe names), can be fixed by hand, and a 4 GB video is not zipped and unzipped.
Import refuses absolute and `..` paths so a crafted `sequence.json` cannot point outside its folder.

### Relink by file name
**Decision (2026-12-02):** missing files are found by **name** (case ignored) under a folder the user picks, up to 8
levels and 200 000 entries, nearer folders first, skipping hidden folders and app bundles. **Why:** the usual cause is a
folder that moved or a USB stick with another name; names survive that. Renamed files need *Sib…* on their row.

### Keynote / PowerPoint through the installed apps, PDFs in app data
**Decision (2026-12-02):** a deck is turned into a PDF by Keynote (it also opens PowerPoint files), else LibreOffice,
else PowerPoint, driven by AppleScript / the command line; the PDF goes to `<app data>/converted/` named by a hash of
path + size + mtime, and the item remembers the deck as `source` (*Erġa' kkonverti*). **Why:** no converter of our own
can match Keynote's rendering; the user's folder is never written to; an unchanged deck is not converted twice.
Trade-off: animations, builds and embedded videos are lost (a PDF is still pictures), and the first run asks for the
macOS Automation permission.

