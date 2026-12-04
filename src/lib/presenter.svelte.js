// A running presentation: the controller around the pure navigation state machine (show/nav.js).
// The presenter view (views/Presenter.svelte) only draws `pres` and calls `dispatch`. Everything that happens
// during a presentation passes through `dispatch`: keys (here and in the output window), the phone's commands,
// the video's end, auto-advance timers. Each change goes to the output window (`output://state`) and to the phones
// (`remote_publish`). The files themselves are never changed.
import { app, confirm, go, toast, ls } from './app.svelte.js';
import { emit, invoke, listen, allowFile } from './tauri.js';
import { checkFiles, flushShows, saveShow, showById } from './shows.svelte.js';
import { pageCount } from './pdf.js';
import { placeholderJpeg, slideJpeg } from './media.js';
import { STAGE } from './thumbsize.js';
import { expandSlides, update, refreshSlides, moveFileAt } from '../show/playlist.js';
import { autoSeconds, fromRemote, initNav, keyAction, reduce, resolve } from '../show/nav.js';
import { outputState, remoteState } from '../show/remote-state.js';
import { pickDisplay, sharesDisplay, displayLabel } from '../show/displays.js';
import { friendlyError, PR, RM, SK } from '../strings.js';

const idleVideo = () => ({ t: 0, d: 0, playing: false, started: false });

export const pres = $state({
  running: false,
  showId: '',
  slides: [],
  nav: { index: 0, count: 0, black: false, playing: false },
  startedAt: 0,
  now: Date.now(),
  output: { label: '', shared: false, aspect: STAGE },
  remoteOn: ls.get('xanditur_remote', '0') === '1',   // the Ixxandir switch is remembered
  remote: { running: false, url: '', ip: '', port: 0, qr: '', clients: 0, error: '', busy: false },
  video: idleVideo(),
});

let unlisten = [];
let tickTimer = null;
let autoTimer = null;
let clientsTimer = null;
let seq = 0;

const current = () => pres.slides[pres.nav.index];

// ── Pushing state out ─────────────────────────────────────────────────────────
function pushOutput() {
  emit('output://state', outputState(pres.slides, pres.nav, app.fade, ++seq)).catch(() => {});
}
function pushRemote() {
  if (!pres.remote.running) return;
  invoke('remote_publish', { data: remoteState(pres.slides, pres.nav, pres.startedAt, pres.output.aspect) }).catch(() => {});
}
function armAuto() {
  clearTimeout(autoTimer);
  const s = autoSeconds(current());
  if (!pres.running || !s || pres.nav.black) return;
  const index = pres.nav.index;
  autoTimer = setTimeout(() => dispatch({ type: 'auto', index }), s * 1000);
}

// ── The one way to change anything ────────────────────────────────────────────
export function dispatch(action) {
  if (!pres.running || !action) return;
  const a = resolve(action, pres.nav);
  if (a.type === 'stop') { askStop(); return; }
  const next = reduce(pres.nav, a, pres.slides);
  if (next === pres.nav) return;
  if (next.index !== pres.nav.index) pres.video = idleVideo();
  pres.nav = next;
  pushOutput();
  pushRemote();
  armAuto();
}

/** A key pressed in the presenter window or forwarded from the output window. Returns true when it was ours. */
export function handleKey(key) {
  const a = keyAction(key);
  if (!a) return false;
  dispatch(a);
  return true;
}

// ── Starting and stopping ─────────────────────────────────────────────────────
async function listFromOutside() {
  const list = await invoke('displays_list');
  return Array.isArray(list) ? list : [];
}

export async function startPresenting(show) {
  if (pres.running) { go('presenter'); return true; }
  await flushShows();

  // PDF page counts: a slide per page needs the count (also for a PDF added when this was not known yet).
  let items = show.items;
  for (const it of items.filter((i) => i.kind === 'pdf' && !i.pages)) {
    try { items = update(items, it.id, { pages: await pageCount(it.path) }); }
    catch { toast(`${SK.pdfBroken} (${it.name})`, 'warn'); items = update(items, it.id, { pages: 1 }); }
  }
  if (items !== show.items) { show.items = items; saveShow(show, { now: false }); }

  const slides = expandSlides(items);
  if (!slides.length) { toast(SK.noSlides, 'warn'); return false; }
  const gone = await checkFiles(show);
  if (gone) toast(SK.missingCount(gone), 'warn');
  for (const p of new Set(slides.map((s) => s.path))) await allowFile(p);

  // The output window, on the chosen display.
  try {
    const list = await listFromOutside();
    const d = pickDisplay(list, app.display);
    const shared = list.length < 2 || sharesDisplay(list, d);
    await invoke('output_open', d
      ? { x: d.x, y: d.y, width: d.width, height: d.height, fullscreen: !shared }
      : { x: 0, y: 0, width: 960, height: 540, fullscreen: false });
    pres.output = { label: d ? displayLabel(d) : '', shared, aspect: STAGE }; // the stage is 16:9 whatever the display
  } catch (e) {
    toast(`${PR.outputFailed} ${friendlyError(e?.message || e)}`, 'error');
    return false;
  }

  pres.showId = show.id;
  pres.slides = slides;
  pres.nav = initNav(slides);
  pres.startedAt = Date.now();
  pres.now = Date.now();
  pres.video = idleVideo();
  pres.running = true;
  app.presenting = true;
  app.busy.presenting = true;

  unlisten = await Promise.all([
    listen('output://ready', () => pushOutput()),
    listen('output://key', (p) => { handleKey(p?.key); }),
    listen('output://video', onVideo),
    listen('remote://command', (c) => dispatch(fromRemote(c))),
  ]);
  tickTimer = setInterval(() => { pres.now = Date.now(); }, 1000);
  pushOutput();
  armAuto();
  go('presenter');
  if (pres.remoteOn) startRemote();
  return true;
}

export async function stopPresenting() {
  if (!pres.running) return;
  pres.running = false;
  clearInterval(tickTimer); clearTimeout(autoTimer);
  unlisten.forEach((u) => { try { u(); } catch { /* already gone */ } });
  unlisten = [];
  await stopRemote(false);
  try { await invoke('output_close'); } catch { /* already closed */ }
  app.presenting = false;
  app.busy.presenting = false;
  go('sekwenza');
}

async function askStop() {
  if (await confirm(PR.stopAsk, { yes: PR.stopYes, no: PR.stopNo })) stopPresenting();
}
export { askStop };

// ── The video in the output window ────────────────────────────────────────────
function onVideo(e) {
  const s = current();
  if (!e || !s || e.key !== s.key) return;   // a late event from a slide we already left
  pres.video.t = Number(e.t) || 0;
  pres.video.d = Number(e.d) || 0;
  if (e.event === 'playing') {
    pres.video.playing = true;
    pres.video.started = true;
  } else if (e.event === 'pause' || e.event === 'waiting') {
    pres.video.playing = false;
  } else if (e.event === 'ended') {
    pres.video.playing = false;
    dispatch({ type: 'videoEnded', index: pres.nav.index });
  } else if (e.event === 'blocked') {
    pres.video.playing = false;
    toast(PR.blocked, 'warn');
    dispatch({ type: 'pause' });
  }
}

// ── The phone remote ──────────────────────────────────────────────────────────
export async function startRemote() {
  if (!pres.running || pres.remote.running || pres.remote.busy) return;
  pres.remote.busy = true; pres.remote.error = '';
  try {
    const info = await invoke('remote_start');
    pres.remote = { running: true, url: info.url, ip: info.ip, port: info.port, qr: info.qr, clients: 0, error: info.hasNetwork === false ? RM.noNetwork : '', busy: false };
    pushRemote();
    clientsTimer = setInterval(async () => {
      try { const st = await invoke('remote_status'); pres.remote.clients = st?.clients ?? 0; } catch { /* stopped */ }
    }, 2000);
    sendThumbs();
  } catch (e) {
    pres.remote = { running: false, url: '', ip: '', port: 0, qr: '', clients: 0, error: `${RM.failed} ${friendlyError(e?.message || e)}`, busy: false };
    pres.remoteOn = false; ls.set('xanditur_remote', '0');
  }
}

/** The phones' pictures, current and next first. A slide that cannot be drawn gets a grey one. */
let thumbRound = 0; // a new round (after a reorder) stops the one before
async function sendThumbs() {
  const round = ++thumbRound;
  const order = [...pres.slides.keys()];
  const from = pres.nav.index;
  order.sort((a, b) => Math.abs(a - from - 0.25) - Math.abs(b - from - 0.25));
  for (const i of order) {
    if (!pres.remote.running || round !== thumbRound) return;
    const s = pres.slides[i];
    let bytes;
    try { bytes = await slideJpeg(s); } catch { bytes = await placeholderJpeg(s.title); }
    // The bytes as the request body (raw IPC), not a JSON array of numbers: ~100× less work for a 100 kB JPEG.
    try { await invoke('remote_set_thumb', bytes, { headers: { 'x-index': String(i) } }); } catch { return; }
    await new Promise((r) => setTimeout(r, 40)); // leave room for the presenter's own drawing
  }
}

export async function stopRemote(remember = true) {
  clearInterval(clientsTimer);
  if (remember) { pres.remoteOn = false; ls.set('xanditur_remote', '0'); }
  if (!pres.remote.running && !pres.remote.busy) return;
  pres.remote = { running: false, url: '', ip: '', port: 0, qr: '', clients: 0, error: '', busy: false };
  try { await invoke('remote_stop'); } catch { /* not running */ }
}

export async function toggleRemote() {
  if (pres.remote.running || pres.remoteOn) { await stopRemote(true); return; }
  pres.remoteOn = true; ls.set('xanditur_remote', '1');
  await startRemote();
}

export const currentShow = () => showById(pres.showId);

/**
 * Reorder during the presentation (the presenter's filmstrip): the file of slide `from` goes where the file of slide
 * `to` is, the sequence is saved, the slide on screen stays on screen, and the phones get the new order.
 */
export function reorderLive(from, to) {
  const show = currentShow();
  if (!pres.running || !show) return;
  const r = moveFileAt(show.items, pres.slides, from, to, pres.slides[pres.nav.index]?.key);
  if (!r) return;
  show.items = r.items;
  saveShow(show);
  pres.slides = r.slides;
  pres.nav = { ...pres.nav, index: r.index, count: r.slides.length };
  pushOutput();
  pushRemote();
  if (pres.remote.running) { invoke('remote_clear_thumbs').catch(() => {}); sendThumbs(); }
}

/** Notes and options edited in Sekwenza while this show is presenting reach the presenter and the phones at once. */
export function refreshFromShow(show) {
  if (!pres.running || !show || pres.showId !== show.id) return;
  pres.slides = refreshSlides(pres.slides, show.items);
  pushRemote();
}
