// PDF pages through pdfjs-dist, bundled with the app: nothing is fetched from the internet. The worker file is
// emitted by Vite into assets/ (renamed to .js, see vite.config.js) and served by the app itself.
// Loaded the first time a PDF is shown, so the main bundle stays small.
import { fileSrc } from './tauri.js';

let lib = null;
async function pdfjs() {
  if (!lib) {
    const [mod, worker] = await Promise.all([
      import('pdfjs-dist/legacy/build/pdf.mjs'),
      import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'),
    ]);
    mod.GlobalWorkerOptions.workerSrc = worker.default;
    lib = mod;
  }
  return lib;
}

const MAX_OPEN = 4;
const open = new Map(); // path → Promise<PDFDocumentProxy>, oldest first

/** The document at `path` (cached; the four most recent stay open). The file is read through the asset protocol, never changed. */
export function openPdf(path) {
  if (open.has(path)) {
    const p = open.get(path);
    open.delete(path); open.set(path, p); // most recent last
    return p;
  }
  const p = (async () => {
    const res = await fetch(fileSrc(path));
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = new Uint8Array(await res.arrayBuffer());
    const { getDocument } = await pdfjs();
    return getDocument({ data }).promise;
  })();
  p.catch(() => open.delete(path));
  open.set(path, p);
  while (open.size > MAX_OPEN) {
    const [oldPath, oldDoc] = open.entries().next().value;
    open.delete(oldPath);
    oldDoc.then((d) => d.destroy()).catch(() => {});
  }
  return p;
}

export async function pageCount(path) {
  return (await openPdf(path)).numPages;
}

/** Forget a path (the file changed on disk). */
export function forgetPdf(path) {
  const p = open.get(path);
  open.delete(path);
  p?.then((d) => d.destroy()).catch(() => {});
}

/**
 * Draw page `n` (1-based) into `canvas` so that it fits `boxW` × `boxH` CSS pixels (letterboxed by the caller's CSS),
 * sharp for `dpr`. → { width, height } in CSS pixels. Throws when the page cannot be drawn.
 */
export async function renderPage(path, n, canvas, boxW, boxH, dpr = 1) {
  const doc = await openPdf(path);
  const page = await doc.getPage(Math.min(Math.max(1, n), doc.numPages));
  const base = page.getViewport({ scale: 1 });
  const fit = Math.min(boxW / base.width, boxH / base.height);
  const scale = Math.max(0.05, fit) * dpr;
  const vp = page.getViewport({ scale });
  canvas.width = Math.max(1, Math.floor(vp.width));
  canvas.height = Math.max(1, Math.floor(vp.height));
  canvas.style.width = `${vp.width / dpr}px`;
  canvas.style.height = `${vp.height / dpr}px`;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport: vp }).promise;
  return { width: vp.width / dpr, height: vp.height / dpr };
}
