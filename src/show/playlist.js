// The playlist ("Sekwenza"): pure functions over a presentation. No Tauri, no DOM; tested in playlist.test.mjs.
//
// presentation = { id, name, created, updated, items: Item[] }
// Item = { id, path, name, kind: 'pdf' | 'image' | 'video', pages, notes, auto, video: { autoplay, loop, atEnd }, source? }
//   source PDF made from a Keynote / PowerPoint file: that file's path (the PDF lives in the app data folder)
//   pages  PDF only: the page count once it is known (0 = not known yet; one slide until it is)
//   auto   image / PDF page: advance by itself after this many seconds (0 = off)
//   video.atEnd  'wait' | 'next'
// Files are referenced by path: nothing here copies, moves or changes a user's file.
import { basename, ext } from '../lib/paths.js';

export const KINDS = {
  pdf: ['pdf'],
  image: ['jpg', 'jpeg', 'png', 'webp', 'gif'],
  video: ['mp4', 'mov', 'm4v'],
};
export const ACCEPTED = Object.values(KINDS).flat();
/** Keynote / PowerPoint / OpenDocument presentations: turned into a PDF when added (src-tauri/src/files.rs). */
export const DECKS = ['key', 'pptx', 'ppt', 'odp'];
export const isDeck = (path) => DECKS.includes(ext(path));

/** 'pdf' | 'image' | 'video' for a path, or '' when the type is not supported. */
export function kindOf(path) {
  const e = ext(path);
  for (const [kind, list] of Object.entries(KINDS)) if (list.includes(e)) return kind;
  return '';
}

export const AT_END = ['wait', 'next'];
const MAX_AUTO = 3600;

const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
const clampInt = (v, lo, hi) => Math.min(hi, Math.max(lo, Math.round(num(v))));

export function newItem(path, id) {
  const kind = kindOf(path);
  return {
    id,
    path,
    name: basename(path),
    kind,
    pages: 0,
    notes: '',
    auto: 0,
    video: { autoplay: true, loop: false, atEnd: 'wait' },
  };
}

/** A stored item read defensively: anything of the wrong shape is repaired or (for a missing path) dropped (→ null). */
export function cleanItem(raw, fallbackId) {
  if (!raw || typeof raw !== 'object' || typeof raw.path !== 'string' || !raw.path) return null;
  const kind = kindOf(raw.path);
  if (!kind) return null;
  const v = raw.video && typeof raw.video === 'object' ? raw.video : {};
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : fallbackId,
    path: raw.path,
    name: typeof raw.name === 'string' && raw.name ? raw.name : basename(raw.path),
    kind,
    pages: kind === 'pdf' ? clampInt(raw.pages, 0, 5000) : 0,
    notes: typeof raw.notes === 'string' ? raw.notes.slice(0, 20000) : '',
    auto: clampInt(raw.auto, 0, MAX_AUTO),
    video: {
      autoplay: v.autoplay !== false,
      loop: v.loop === true,
      atEnd: AT_END.includes(v.atEnd) ? v.atEnd : 'wait',
    },
    ...(kind === 'pdf' && typeof raw.source === 'string' && raw.source ? { source: raw.source } : {}),
  };
}

/** A stored presentation read defensively. Anything that is not an object with an id is null. */
export function cleanPresentation(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || typeof raw.id !== 'string' || !raw.id) return null;
  const seen = new Set();
  const items = [];
  (Array.isArray(raw.items) ? raw.items : []).forEach((r, i) => {
    const it = cleanItem(r, `${raw.id}-i${i}`);
    if (!it) return;
    while (seen.has(it.id)) it.id = `${it.id}x`;
    seen.add(it.id);
    items.push(it);
  });
  return {
    id: raw.id,
    name: typeof raw.name === 'string' ? raw.name : '',
    created: num(raw.created),
    updated: num(raw.updated),
    items,
  };
}

/**
 * Add dropped or picked paths at the end (or at `at`). Duplicates of a path are allowed (the same file twice is a
 * choice). → { items, added, skipped, decks }: `skipped` are the paths whose type is not supported, `decks` the
 * Keynote / PowerPoint files, which the caller converts to PDF first.
 */
export function addPaths(items, paths, makeId, at = items.length) {
  const added = [];
  const skipped = [];
  const decks = [];
  for (const p of paths || []) {
    if (typeof p !== 'string' || !p) continue;
    if (isDeck(p)) { decks.push(p); continue; }
    if (!kindOf(p)) { skipped.push(p); continue; }
    added.push(newItem(p, makeId()));
  }
  const i = Math.min(Math.max(0, at), items.length);
  return { items: [...items.slice(0, i), ...added, ...items.slice(i)], added, skipped, decks };
}

/** Move the item at `from` so that it ends up at index `to` (both in 0..n-1). Out of range changes nothing. */
export function move(items, from, to) {
  const n = items.length;
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || from >= n || to < 0 || to >= n || from === to) return items;
  const out = items.slice();
  const [it] = out.splice(from, 1);
  out.splice(to, 0, it);
  return out;
}

export const remove = (items, id) => items.filter((x) => x.id !== id);

/** A copy of the item right after the original, with a new id (its own options and notes). */
export function duplicate(items, id, makeId) {
  const i = items.findIndex((x) => x.id === id);
  if (i < 0) return items;
  const copy = { ...items[i], id: makeId(), video: { ...items[i].video } };
  return [...items.slice(0, i + 1), copy, ...items.slice(i + 1)];
}

/** Change one item's fields (validated the same way as stored ones). */
export function update(items, id, patch) {
  return items.map((x) => (x.id === id ? cleanItem({ ...x, ...patch, video: { ...x.video, ...(patch.video || {}) } }, x.id) || x : x));
}

/** The slide list: one slide per PDF page (one until the page count is known), one per image or video. */
export function expandSlides(items) {
  const out = [];
  for (const it of items) {
    const pages = it.kind === 'pdf' ? Math.max(1, it.pages || 1) : 1;
    for (let p = 1; p <= pages; p++) {
      out.push({
        key: `${it.id}:${p}`,
        itemId: it.id,
        kind: it.kind,
        path: it.path,
        page: p,
        pages,
        name: it.name,
        title: it.kind === 'pdf' && pages > 1 ? `${it.name} · ${p}/${pages}` : it.name,
        notes: it.notes,
        auto: it.kind === 'video' ? 0 : it.auto,
        video: it.kind === 'video' ? it.video : null,
      });
    }
  }
  return out;
}

/**
 * The running presentation's slides with the notes and options of `items` as they are now (edited in Sekwenza
 * while presenting). The order and the slides themselves stay as they were when the presentation started.
 */
export function refreshSlides(slides, items) {
  const byId = new Map((items || []).map((it) => [it.id, it]));
  return slides.map((s) => {
    const it = byId.get(s.itemId);
    if (!it) return s;
    return { ...s, notes: it.notes, auto: s.kind === 'video' ? 0 : it.auto, video: s.kind === 'video' ? it.video : null };
  });
}

/**
 * Point missing files at where they were found. `isMissing(path)` says which are missing; `found` maps a lowercased
 * file name to its new full path (from `find_files`). → { items, fixed } (fixed = how many items changed).
 */
export function relinkItems(items, isMissing, found) {
  let fixed = 0;
  const out = items.map((it) => {
    if (!isMissing(it.path)) return it;
    const to = found?.[basename(it.path).toLowerCase()];
    if (!to || to === it.path) return it;
    fixed++;
    return { ...it, path: to };
  });
  return { items: fixed ? out : items, fixed };
}

/** Slide number (0-based) of the first slide of an item. */
export function firstSlideOf(items, id) {
  let n = 0;
  for (const it of items) {
    if (it.id === id) return n;
    n += it.kind === 'pdf' ? Math.max(1, it.pages || 1) : 1;
  }
  return -1;
}

/**
 * Where a dragged row ends up: `mids` are the rows' vertical centres (top to bottom, the dragged row `from`
 * included), `y` the pointer height. The result is the index the row has after the move (use with `move`).
 */
export function targetIndex(mids, from, y) {
  const others = mids.filter((_, i) => i !== from);
  let i = 0;
  while (i < others.length && y > others[i]) i++;
  return i;
}

/**
 * Reorder while presenting: the file of slide `from` goes to where the file of slide `to` is (a PDF moves with all
 * its pages, as in Sekwenza). The slide with key `keepKey` stays the current one.
 * → { items, slides, index } or null when nothing moves.
 */
export function moveFileAt(items, slides, from, to, keepKey) {
  const a = slides[from]?.itemId;
  const b = slides[to]?.itemId;
  if (!a || !b || a === b) return null;
  const fi = items.findIndex((x) => x.id === a);
  const ti = items.findIndex((x) => x.id === b);
  if (fi < 0 || ti < 0) return null;
  const moved = move(items, fi, ti);
  const out = expandSlides(moved);
  const index = Math.max(0, out.findIndex((s) => s.key === keepKey));
  return { items: moved, slides: out, index };
}

/** Short summary for the Home list: "12 slides". */
export const slideCount = (items) => expandSlides(items).length;
