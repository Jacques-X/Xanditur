<script>
  // A slide's picture (PDF page, image, first frame of a video), drawn when it scrolls into view.
  import Icon from './Icon.svelte';
  import { slideThumbUrl } from '../lib/media.js';

  let { slide, width = 200, missing = false, label = '' } = $props();
  let url = $state('');
  let failed = $state(false);
  let box = $state();

  $effect(() => {
    // Watch the three things that make a different picture.
    const s = slide; const w = width; const gone = missing;
    url = ''; failed = false;
    if (!s || gone || !box) return;
    let dead = false;
    // Drawn at the screen's pixel density (2× on Retina), shown at the box's CSS size.
    const px = Math.round(w * Math.min(2, (typeof devicePixelRatio === 'number' && devicePixelRatio) || 1));
    const draw = () => slideThumbUrl(s, px).then((u) => { if (!dead) url = u; }).catch(() => { if (!dead) failed = true; });
    if (typeof IntersectionObserver === 'undefined') { draw(); return () => { dead = true; }; }
    const io = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) { io.disconnect(); draw(); } }, { rootMargin: '200px' });
    io.observe(box);
    return () => { dead = true; io.disconnect(); };
  });
</script>

<div class="thumb" bind:this={box} aria-label={label || undefined}>
  {#if url}<img src={url} alt="" draggable="false" />
  {:else if missing || failed}<span class="ph warn"><Icon name="warn" size={18} /></span>
  {:else}<span class="ph"><Icon name={slide?.kind === 'video' ? 'video' : slide?.kind === 'image' ? 'image' : 'doc'} size={18} /></span>{/if}
  {#if slide?.kind === 'video'}<span class="badge"><Icon name="play" size={10} /></span>{/if}
</div>

<style>
  .thumb { position: relative; width: 100%; aspect-ratio: 16 / 9; background: #000; border-radius: 6px; overflow: hidden; border: 1px solid var(--line); display: grid; place-items: center; }
  img { width: 100%; height: 100%; object-fit: contain; display: block; -webkit-user-drag: none; }
  .ph { color: var(--muted); display: grid; place-items: center; }
  .ph.warn { color: var(--warn); }
  .badge { position: absolute; right: 4px; bottom: 4px; background: rgba(0,0,0,.65); color: #fff; border-radius: 4px; padding: 2px 4px; display: flex; }
</style>
