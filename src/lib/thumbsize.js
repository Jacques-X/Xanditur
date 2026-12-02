// How big to draw a slide picture for a box on screen. Pure; tested in thumbsize.test.mjs.

const STEP = 64;   // CSS px: sizes are rounded up to a step, so a small resize reuses the cached picture
const MAX = 4096;  // device px: no picture larger than this either way

/** A box of `w` × `h` CSS pixels on a screen of density `dpr` → { w, h } device pixels to draw, or null when empty. */
export function drawSize(w, h, dpr = 1) {
  if (!(w > 0) || !(h > 0)) return null;
  const d = Math.min(2, Math.max(1, Number(dpr) || 1));
  const up = (v) => Math.min(MAX, Math.ceil(v / STEP) * STEP * d);
  return { w: Math.round(up(w)), h: Math.round(up(h)) };
}

/** The shape of a display (width / height), 16:9 when unknown. */
export function displayAspect(d) {
  const a = d && d.width > 0 && d.height > 0 ? d.width / d.height : 16 / 9;
  return Math.round(a * 1000) / 1000;
}

/** The stage every slide is fitted into (output, presenter previews, phones): 16:9, letterboxed in black. */
export const STAGE = 16 / 9;
