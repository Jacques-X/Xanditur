// Paths. Everything the interface splits, joins or shows goes through here (Mac paths use "/"; a dropped or
// typed path is read leniently). Pure.

const SEP = /[\\/]/;
const TRAIL = /[\\/]+$/;

/** Last part: "/a/b/clip.mp4" → "clip.mp4"; a trailing separator is ignored. */
export const basename = (p) => String(p ?? '').replace(TRAIL, '').split(SEP).pop() || '';

/** Everything before the last part: "/a/b/x.mp4" → "/a/b"; "" when there is no folder; the root stays a root. */
export function dirname(p) {
  const s = String(p ?? '').replace(TRAIL, '');
  const i = Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\'));
  if (i < 0) return '';
  if (i === 0) return s[0];
  return s.slice(0, i);
}

/** Join parts with "/", no doubled separators. */
export function join(...parts) {
  const list = parts.map((x) => String(x ?? '')).filter((x) => x !== '');
  if (!list.length) return '';
  let out = list[0];
  for (const x of list.slice(1)) {
    const part = x.replace(/^[\\/]+/, '');
    if (part) out = (SEP.test(out.slice(-1)) ? out : `${out}/`) + part;
  }
  return out;
}

/** The name without its extension: "a/clip.final.mp4" → "clip.final". */
export const stem = (p) => basename(p).replace(/\.[^.]+$/, '');

/** The extension in lower case without the dot: "a/CLIP.MP4" → "mp4"; "" when there is none. */
export const ext = (p) => { const m = /\.([^.\\/]+)$/.exec(basename(p)); return m ? m[1].toLowerCase() : ''; };

/** The parent folder's own name: "/a/Shoot/IMG.jpg" → "Shoot". */
export const parentName = (p) => basename(dirname(p));
