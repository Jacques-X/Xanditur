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
  let firstFrame;

  async function drawPdf() {
    if (!canvas) return;
    try {
      const box = canvas.parentElement; // the stage (16:9), not the window
      await renderPage(slide.path, slide.page, canvas, box.clientWidth, box.clientHeight, window.devicePixelRatio || 1);
      canvas.style.width = ''; canvas.style.height = ''; // CSS fits it (object-fit), so it can never be squeezed
      failed = '';
    } catch (e) {
      failed = /HTTP 404|not found|Missing/i.test(String(e?.message || e)) ? OUT.missing : OUT.broken;
    }
  }

  onMount(() => {
    if (slide.kind === 'video') return cancelFirstFrame;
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
    if (on) v.play().catch((error) => { if (error.name !== 'AbortError') report('blocked'); });
    else v.pause();
  });

  function report(event) {
    onVideo(slide.key, event, video?.currentTime ?? 0, video?.duration || 0);
  }

  function cancelFirstFrame() {
    if (firstFrame === undefined) return;
    video?.cancelVideoFrameCallback(firstFrame);
    firstFrame = undefined;
  }

  function started() {
    cancelFirstFrame();
    if (!video?.requestVideoFrameCallback) {
      report('playing');
      return;
    }
    // Let the audience player submit a frame before the presenter starts decoding.
    firstFrame = video.requestVideoFrameCallback(() => {
      firstFrame = undefined;
      report('playing');
    });
  }

  function stopped(event) {
    cancelFirstFrame();
    report(event);
  }

  const tick = () => {
    const now = Date.now();
    if (now - lastTime > 250 && video) { lastTime = now; report('time'); }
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
           onplaying={started} onwaiting={() => stopped('waiting')} onpause={() => stopped('pause')}
           onended={() => stopped('ended')} onloadedmetadata={() => report('time')} ontimeupdate={tick}
           onerror={() => { failed = OUT.missing; stopped('waiting'); }}></video>
  {/if}
  {#if failed}<p class="err">{failed}</p>{/if}
</div>

<style>
  /* Every file fills the stage and is scaled (up or down) to fit at its own shape. Absolutely placed, not a grid
     item: WebKit does not resolve height: 100% inside an auto grid row, and the file then shows at its natural size. */
  .fit { position: absolute; inset: 0; background: #000; display: grid; place-items: center; }
  img, video, canvas { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; display: block; }
  .err { position: absolute; color: #a3a7b0; font: 600 20px -apple-system, sans-serif; }
</style>
