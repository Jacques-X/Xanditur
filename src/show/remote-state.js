// What the desktop tells the phones (published with `remote_publish`) and the output window, built from the
// slide list and the navigation state. Pure; tested in remote-state.test.mjs. Phones get titles and notes,
// never paths: the files themselves are never served (src-tauri/logic/src/remote.rs).

/** The state for the phones. `startedAt` is the presentation's start (epoch ms) or null. */
export function remoteState(slides, nav, startedAt = null, aspect = 16 / 9) {
  const cur = slides[nav.index];
  return {
    index: nav.index,
    count: nav.count,
    black: nav.black,
    playing: nav.playing,
    isVideo: cur?.kind === 'video',
    startedAt,
    aspect: Math.round((aspect > 0 ? aspect : 16 / 9) * 1000) / 1000, // the output display's shape, for the phone's frames
    title: cur?.title ?? '',
    notes: cur?.notes ?? '',
    slides: slides.map((s) => ({ t: s.title, k: s.kind })),
  };
}

/** What the output window draws. Only what it needs to draw: no notes. `fade` is the crossfade in ms (0 or 200). */
export function outputState(slides, nav, fade = 200, seq = 0) {
  const s = slides[nav.index];
  return {
    seq,
    fade: fade > 0 ? 200 : 0,
    black: nav.black || !s,
    playing: nav.playing,
    slide: s ? { key: s.key, kind: s.kind, path: s.path, page: s.page, name: s.name, loop: !!s.video?.loop } : null,
  };
}
