// Pictures of slides: small JPEGs for the filmstrip, the editor and the phones. Everything is drawn from the
// user's files through the asset protocol; nothing is written to them.
import { fileSrc } from './tauri.js';
import { renderPage } from './pdf.js';

// Read through fetch → createImageBitmap, never an <img> on the asset URL: WebKit marks a canvas that drew such an
// <img> as tainted and toBlob() then throws (the same rule as Banditur's album cover).
async function loadImage(src) {
  const res = await fetch(src);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return createImageBitmap(await res.blob());
}

function firstFrame(src) {
  return new Promise((ok, fail) => {
    const v = document.createElement('video');
    v.muted = true; v.preload = 'auto'; v.playsInline = true;
    v.crossOrigin = 'anonymous'; // or the canvas is tainted; only on this hidden element, never on a visible <video>
    const done = (fn, x) => { v.removeAttribute('src'); v.load(); fn(x); };
    v.onloadeddata = () => { v.currentTime = Math.min(0.1, (v.duration || 1) / 2); };
    v.onseeked = () => done(ok, v);
    v.onerror = () => done(fail, new Error('video'));
    setTimeout(() => done(fail, new Error('video timeout')), 8000);
    v.src = src;
  });
}

/**
 * Draw a slide (a playlist.js slide: { kind, path, page }) into a new canvas that fits `width` × `height`.
 * → canvas. Throws when the file is missing or cannot be read.
 */
export async function slideCanvas(slide, width, height = Math.round(width * 9 / 16)) {
  const canvas = document.createElement('canvas');
  if (slide.kind === 'pdf') {
    await renderPage(slide.path, slide.page || 1, canvas, width, height, 1);
    return canvas;
  }
  let source;
  let sw; let sh;
  if (slide.kind === 'image') {
    source = await loadImage(fileSrc(slide.path));
    sw = source.width; sh = source.height;
  } else {
    source = await firstFrame(fileSrc(slide.path));
    sw = source.videoWidth; sh = source.videoHeight;
  }
  const k = Math.min(width / sw, height / sh);
  canvas.width = Math.max(1, Math.round(sw * k));
  canvas.height = Math.max(1, Math.round(sh * k));
  canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
  source.close?.();
  return canvas;
}

/** A slide as JPEG bytes (Uint8Array) of at most `width` px wide, for the phones' thumbnails. */
export async function slideJpeg(slide, width = 480, quality = 0.7) {
  const c = await slideCanvas(slide, width, Math.round(width * 9 / 16));
  const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', quality));
  if (!blob) throw new Error('jpeg');
  return new Uint8Array(await blob.arrayBuffer());
}

/** A grey 16:9 JPEG for a slide that cannot be drawn (missing file), so the phone still has something. */
export async function placeholderJpeg(label = '') {
  const c = document.createElement('canvas');
  c.width = 320; c.height = 180;
  const x = c.getContext('2d');
  x.fillStyle = '#2a2d33'; x.fillRect(0, 0, 320, 180);
  x.fillStyle = '#a3a7b0'; x.font = '16px -apple-system, sans-serif'; x.textAlign = 'center';
  x.fillText(label.slice(0, 40), 160, 95);
  const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.7));
  return new Uint8Array(await blob.arrayBuffer());
}

// ── Cached pictures for the filmstrip, the editor and the presenter ───────────
const URL_CACHE = new Map(); // key → object URL (oldest first)
const PENDING = new Map();   // key → Promise<string>
const MAX_URLS = 240;

/** An object URL of the slide drawn at `width` px wide (cached; the oldest are released). Rejects when it cannot be drawn. */
export function slideThumbUrl(slide, width = 200) {
  const key = `${slide.kind}|${slide.path}|${slide.page || 1}|${width}`;
  if (URL_CACHE.has(key)) {
    const u = URL_CACHE.get(key);
    URL_CACHE.delete(key); URL_CACHE.set(key, u);
    return Promise.resolve(u);
  }
  if (PENDING.has(key)) return PENDING.get(key);
  const p = (async () => {
    const c = await slideCanvas(slide, width, Math.round(width * 9 / 16));
    const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.8));
    if (!blob) throw new Error('jpeg');
    const url = URL.createObjectURL(blob);
    URL_CACHE.set(key, url);
    while (URL_CACHE.size > MAX_URLS) {
      const [oldKey, oldUrl] = URL_CACHE.entries().next().value;
      URL_CACHE.delete(oldKey);
      URL.revokeObjectURL(oldUrl);
    }
    return url;
  })().finally(() => PENDING.delete(key));
  PENDING.set(key, p);
  return p;
}

/** Forget every picture of a path (the file changed). */
export function forgetThumbs(path) {
  for (const [k, u] of [...URL_CACHE]) if (k.split('|')[1] === path) { URL_CACHE.delete(k); URL.revokeObjectURL(u); }
}
