<script>
  // A slide's picture (PDF page, image, first frame of a video), drawn when it scrolls into view.
  // Nothing assumes 16:9: the picture keeps the file's own shape and is drawn at the size the box really has
  // on screen (measured, × the screen's pixel density), again when the box is resized.
  //   aspect: the frame's shape (width / height), e.g. the output display's; the picture is letterboxed in it.
  //   bare:   no frame at all; the parent sets the space and the picture shows at its own shape inside it.
  import Icon from './Icon.svelte';
  import { slideThumbUrl } from '../lib/media.js';
  import { drawSize } from '../lib/thumbsize.js';

  //   eager:  draw at once (no waiting for the box to scroll into view): the presenter's own boxes.
  //   ahead:  slides to draw in the background at the same size once this one is shown, so moving to them is instant.
  let { slide, missing = false, label = '', aspect = 16 / 9, bare = false, eager = false, ahead = [] } = $props();
  let url = $state('');
  let failed = $state(false);
  let box = $state();
  let size = $state(null);   // { w, h } in device pixels, rounded up to a step so small resizes reuse the picture
  let seen = $state(false);  // scrolled into view at least once

  // Watch the box: in view yet, and how big.
  $effect(() => {
    const el = box;
    if (!el) return;
    let t;
    const measure = () => { size = drawSize(el.clientWidth, el.clientHeight, globalThis.devicePixelRatio); };
    const ro = typeof ResizeObserver === 'undefined' ? null
      : new ResizeObserver(() => { clearTimeout(t); t = setTimeout(measure, size ? 150 : 0); });
    ro?.observe(el);
    measure();
    const io = typeof IntersectionObserver === 'undefined' ? null
      : new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) { seen = true; io.disconnect(); } }, { rootMargin: '200px' });
    if (io && !eager) io.observe(el); else seen = true;
    return () => { clearTimeout(t); ro?.disconnect(); io?.disconnect(); };
  });

  // Draw (again) when the slide, the size or "missing" changes. The old picture stays until the new one is ready.
  $effect(() => {
    const s = slide; const z = size; const gone = missing;
    failed = false;
    if (!s || gone) { url = ''; return; }
    if (!seen || !z) return;
    let dead = false;
    const later = ahead.filter(Boolean);
    slideThumbUrl(s, z.w, z.h)
      .then((u) => { if (!dead) url = u; })
      .catch(() => { if (!dead) { url = ''; failed = true; } })
      .then(async () => {
        // One at a time, and only while this box still shows the same slide: never in the way of the current one.
        for (const n of later) { if (dead) return; await slideThumbUrl(n, z.w, z.h).catch(() => {}); }
      });
    return () => { dead = true; };
  });
</script>

<div class="thumb" class:bare bind:this={box} style:aspect-ratio={bare ? null : aspect} aria-label={label || undefined}>
  {#if url}<img src={url} alt="" draggable="false" />
  {:else if missing || failed}<span class="ph warn"><Icon name="warn" size={18} /></span>
  {:else}<span class="ph"><Icon name={slide?.kind === 'video' ? 'video' : slide?.kind === 'image' ? 'image' : 'doc'} size={18} /></span>{/if}
  {#if slide?.kind === 'video'}<span class="badge"><Icon name="play" size={10} /></span>{/if}
</div>

<style>
  .thumb { position: relative; width: 100%; background: #000; border-radius: 6px; overflow: hidden; border: 1px solid var(--line); display: grid; place-items: center; }
  /* Absolutely placed (not a grid item, where WebKit ignores height: 100%), scaled to fit the box. */
  .thumb img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; display: block; -webkit-user-drag: none; }
  /* Bare: the picture at its own shape, centred in the parent's space, framed by its own edge. */
  /* Pinned to the parent's box (which must be position: relative with a fixed size): percentages then always resolve. */
  .thumb.bare { position: absolute; inset: 0; width: auto; background: none; border: 0; border-radius: 0; overflow: hidden; display: flex; align-items: center; justify-content: center; }
  .thumb.bare img { position: static; width: auto; height: auto; max-width: 100%; max-height: 100%; border-radius: 4px; border: 1px solid var(--line); background: #000; }
  .thumb.bare .ph { width: 100%; height: 100%; background: var(--bg-sunken); border-radius: 4px; border: 1px solid var(--line); }
  .ph { color: var(--muted); display: grid; place-items: center; }
  .ph.warn { color: var(--warn); }
  .badge { position: absolute; right: 4px; bottom: 4px; background: rgba(0,0,0,.65); color: #fff; border-radius: 4px; padding: 2px 4px; display: flex; }
</style>
