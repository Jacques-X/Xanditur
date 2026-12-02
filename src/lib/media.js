// Pictures of slides: small JPEGs for the filmstrip, the editor and the phones. Everything is drawn from the
// user's files through the asset protocol; nothing is written to them.
import { fileSrc, invoke, isTauri } from './tauri.js';
import { renderPage } from './pdf.js';

// Read through fetch → createImageBitmap, never an <img> on the asset URL: WebKit marks a canvas that drew such an
// <img> as tainted and toBlob() then throws (the same rule as Banditur's album cover).
async function loadImage(src) {
  const res = await fetch(src);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return createImageBitmap(await res.blob());
}

// The first frame of a video comes from macOS Quick Look (`video_poster`, PNG bytes), not from a <video>:
// the asset protocol sends no CORS header, so a <video> either taints the canvas or (with crossOrigin) fails to load.
// In the browser (?mock) the sample videos are same-origin, so a <video> is fine there.
async function videoFrame(path, size) {
  if (isTauri) {
    const buf = await invoke('video_poster', { path, size: Math.round(size) });
    return createImageBitmap(new Blob([buf], { type: 'image/png' }));
  }
  const v = await new Promise((ok, fail) => {
    const el = document.createElement('video');
    el.muted = true; el.preload = 'auto'; el.playsInline = true;
    el.onloadeddata = () => { el.currentTime = Math.min(0.1, (el.duration || 1) / 2); };
    el.onseeked = () => ok(el);
    el.onerror = () => fail(new Error('video'));
    el.src = fileSrc(path);
  });
  const bmp = await createImageBitmap(v);
  v.removeAttribute('src'); v.load();
  return bmp;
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
    source = await videoFrame(slide.path, Math.max(width, height));
    sw = source.width; sh = source.height;
  }
  const k = Math.min(width / sw, height / sh);
  canvas.width = Math.max(1, Math.round(sw * k));
  canvas.height = Math.max(1, Math.round(sh * k));
  canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
  source.close?.();
  return canvas;
}

/** A slide as JPEG bytes (Uint8Array), at its own shape within `size` × `size` px, for the phones' thumbnails. */
export async function slideJpeg(slide, size = 720, quality = 0.75) {
  const c = await slideCanvas(slide, size, size);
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

/** An object URL of the slide drawn to fit `width` × `height` px at its own shape (cached; the oldest are released). Rejects when it cannot be drawn. */
export function slideThumbUrl(slide, width = 200, height = width) {
  const key = `${slide.kind}|${slide.path}|${slide.page || 1}|${width}x${height}`;
  if (URL_CACHE.has(key)) {
    const u = URL_CACHE.get(key);
    URL_CACHE.delete(key); URL_CACHE.set(key, u);
    return Promise.resolve(u);
  }
  if (PENDING.has(key)) return PENDING.get(key);
  const p = (async () => {
    const c = await slideCanvas(slide, width, height);
    const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.85));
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
