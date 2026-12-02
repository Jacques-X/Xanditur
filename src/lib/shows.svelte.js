// The saved presentations ("sekwenzi"): one JSON file each in the app data folder (src-tauri/src/presentations.rs).
// The playlist logic is pure and lives in show/playlist.js; this file is the store around it: loading, saving
// (debounced), the Undo on delete, and which files are missing right now.
import { invoke } from './tauri.js';
import { toast } from './app.svelte.js';
import { cleanPresentation, expandSlides } from '../show/playlist.js';
import { friendlyError, HOME } from '../strings.js';
import { withUndo } from './undo.js';

export const shows = $state({ items: [], loaded: false });
/** path → true while the file is not there. Not saved: it is looked at again whenever a sequence opens. */
export const missing = $state({});

const SAVE_DELAY = 400;
const timers = new Map();

export const makeId = (prefix = 'x') => `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
export const showById = (id) => shows.items.find((s) => s.id === id) ?? null;
const sortNewest = () => shows.items.sort((a, b) => b.updated - a.updated);

export async function loadShows() {
  try {
    const raw = await invoke('presentations_list');
    shows.items = (Array.isArray(raw) ? raw : []).map(cleanPresentation).filter(Boolean);
    sortNewest();
  } catch (e) {
    toast(`${HOME.loadFailed} ${friendlyError(e?.message || e)}`, 'error');
  } finally {
    shows.loaded = true;
  }
}

async function write(show) {
  try {
    await invoke('presentation_save', { id: show.id, data: JSON.parse(JSON.stringify(show)) });
  } catch (e) {
    toast(`${HOME.saveFailed} ${friendlyError(e?.message || e)}`, 'error');
  }
}

/** Save soon (typing and dragging make many changes). `updated` is the time of the change. */
export function saveShow(show, { now = true } = {}) {
  if (now) show.updated = Date.now();
  clearTimeout(timers.get(show.id));
  timers.set(show.id, setTimeout(() => { timers.delete(show.id); write(show); }, SAVE_DELAY));
}

/** Write everything that is waiting (before presenting, before the window closes). */
export async function flushShows() {
  const pending = [...timers.keys()];
  for (const id of pending) {
    clearTimeout(timers.get(id));
    timers.delete(id);
    const s = showById(id);
    if (s) await write(s);
  }
}

export async function createShow(name = '') {
  const now = Date.now();
  const show = { id: makeId('s'), name: name || HOME.newName, created: now, updated: now, items: [] };
  shows.items.unshift(show);
  await write(show);
  return show;
}

export async function duplicateShow(id) {
  const src = showById(id);
  if (!src) return null;
  await flushShows();
  const now = Date.now();
  const copy = cleanPresentation({ ...JSON.parse(JSON.stringify(src)), id: makeId('s'), name: HOME.copyOf(src.name || HOME.newName), created: now, updated: now });
  // Every item keeps its settings but gets its own id.
  copy.items = copy.items.map((it) => ({ ...it, id: makeId('i') }));
  shows.items.unshift(copy);
  await write(copy);
  return copy;
}

/** A sequence read from an exported folder (`import_show`): a new sequence with new ids, saved and listed first. */
export async function importShow(raw) {
  const now = Date.now();
  const show = cleanPresentation({ ...raw, id: makeId('s'), name: raw?.name || HOME.newName, created: now, updated: now });
  if (!show) return null;
  show.items = show.items.map((it) => ({ ...it, id: makeId('i') }));
  shows.items.unshift(show);
  await write(show);
  return show;
}

/** Delete, and offer Undo in the toast (the data is put back as it was). */
export async function deleteShow(id) {
  const s = showById(id);
  if (!s) return;
  const backup = JSON.parse(JSON.stringify(s));
  clearTimeout(timers.get(id)); timers.delete(id);
  try {
    await invoke('presentation_delete', { id });
  } catch (e) {
    toast(friendlyError(e?.message || e), 'error');
    return;
  }
  shows.items = shows.items.filter((x) => x.id !== id);
  const name = backup.name || HOME.newName;
  withUndo(HOME.removed(name), async () => {
    const back = cleanPresentation(backup);
    if (!back) return;
    shows.items.unshift(back);
    sortNewest();
    await write(back);
    toast(HOME.restored(name), 'ok');
  });
}

/** Which of this sequence's files are missing right now? Updates `missing`; returns the count. */
export async function checkFiles(show) {
  const paths = [...new Set(show.items.map((i) => i.path))];
  if (!paths.length) return 0;
  let present = [];
  try { present = await invoke('files_exist', { paths }); } catch { present = paths.map(() => true); }
  let n = 0;
  paths.forEach((p, i) => { if (present[i] === false) { missing[p] = true; n++; } else delete missing[p]; });
  return n;
}

/** The slides of a sequence (one per PDF page, once the page counts are known). */
export const slidesOf = (show) => expandSlides(show?.items ?? []);
