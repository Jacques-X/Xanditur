<script>
  // One slide, drawn to fit the window (letterboxed on black): an image, a PDF page or a video.
  import { onMount } from 'svelte';
  import { fileSrc } from '../../lib/tauri.js';
  import { renderPage } from '../../lib/pdf.js';
  import { OUT } from '../../strings.js';

  let { slide, playing = false, onVideo = () => {} } = $props();

  let failed = $state('');
  let canvas = $state();
  let video = $state();
  let lastTime = 0;

  async function drawPdf() {
    if (!canvas) return;
    try {
      await renderPage(slide.path, slide.page, canvas, window.innerWidth, window.innerHeight, window.devicePixelRatio || 1);
      failed = '';
    } catch (e) {
      failed = /HTTP 404|not found|Missing/i.test(String(e?.message || e)) ? OUT.missing : OUT.broken;
    }
  }

  onMount(() => {
    if (slide.kind !== 'pdf') return;
    drawPdf();
    let t;
    const onResize = () => { clearTimeout(t); t = setTimeout(drawPdf, 150); };
    window.addEventListener('resize', onResize);
    return () => { clearTimeout(t); window.removeEventListener('resize', onResize); };
  });

  // The presenter says play or pause; a browser may refuse to start sound without a click ("blocked").
  $effect(() => {
    const v = video; const on = playing;
    if (!v) return;
    if (on) v.play().catch(() => onVideo('blocked'));
    else v.pause();
  });

  const tick = () => {
    const now = Date.now();
    if (now - lastTime > 500 && video) { lastTime = now; onVideo('time', video.currentTime, video.duration || 0); }
  };
</script>

<div class="fit">
  {#if slide.kind === 'image'}
    <img src={fileSrc(slide.path)} alt="" draggable="false" onerror={() => (failed = OUT.missing)} />
  {:else if slide.kind === 'pdf'}
    <canvas bind:this={canvas}></canvas>
  {:else}
    <!-- svelte-ignore a11y_media_has_caption -->
    <video bind:this={video} src={fileSrc(slide.path)} loop={slide.loop} playsinline preload="auto"
           onended={() => onVideo('ended')} ontimeupdate={tick} onerror={() => (failed = OUT.missing)}></video>
  {/if}
  {#if failed}<p class="err">{failed}</p>{/if}
</div>

<style>
  .fit { position: absolute; inset: 0; display: grid; place-items: center; background: #000; }
  img, video { width: 100%; height: 100%; object-fit: contain; display: block; }
  canvas { display: block; max-width: 100%; max-height: 100%; }
  .err { position: absolute; color: #a3a7b0; font: 600 20px -apple-system, sans-serif; }
</style>
