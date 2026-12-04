<script>
  // The output window: black, fullscreen on the chosen display, the slide letterboxed, a crossfade of 0 or 200 ms.
  // It only draws what the presenter window sends (`output://state`) and reports the video (`output://video`)
  // and the keys back; clickers and keyboards work here too. Video (and its sound) plays here only.
  import { onMount } from 'svelte';
  import { fade } from 'svelte/transition';
  import { emit, invoke, isTauri, listen } from '../lib/tauri.js';
  import { keyAction } from '../show/nav.js';
  import { OUT } from '../strings.js';
  import { videoSurface } from '../lib/video-surface.js';
  import Layer from './output/Layer.svelte';

  let state = $state({ seq: 0, fade: 200, black: true, playing: false, slide: null });
  let seen = 0;
  let videoFailed = $state(false);

  onMount(() => {
    const subscriptions = [
      listen('output://state', (s) => {
        if (!s || s.seq < seen) return;
        seen = s.seq;
        if (s.slide?.key !== state.slide?.key) videoFailed = false;
        state = s;
      }),
      listen('output://video', (e) => {
        if (e.event === 'error' && e.key === state.slide?.key) videoFailed = true;
      }),
    ];
    let dead = false;
    Promise.all(subscriptions).then(() => { if (!dead) emit('output://ready', {}); });
    return () => {
      dead = true;
      subscriptions.forEach((ready) => ready.then((unlisten) => unlisten()));
    };
  });

  $effect(() => {
    if (!isTauri || state.seq === 0) return;
    const { seq, fade, black, playing, slide } = state;
    const clip = slide?.kind === 'video' ? { key: slide.key, path: slide.path, loop: slide.loop } : null;
    invoke('video_update', { state: { seq, clip, fade, black, playing } }).catch(() => {
      if (clip?.key === state.slide?.key) videoFailed = true;
    });
  });

  const keydown = (e) => {
    if (keyAction(e.key)) { e.preventDefault(); emit('output://key', { key: e.key }); }
  };
  const onVideo = (key, event, t, d) => {
    if (key === state.slide?.key) emit('output://video', { key, event, t, d });
  };
</script>

<svelte:window onkeydown={keydown} />
<svelte:head><title>Xanditur — Output</title></svelte:head>

<div class="out">
 <div class="stage" use:videoSurface>
  {#key state.slide?.key}
    {#if state.slide}
      <div class="layer" in:fade={{ duration: state.fade }} out:fade={{ duration: state.fade }}>
        <Layer slide={state.slide} playing={state.playing} {onVideo} />
      </div>
    {/if}
  {/key}
  {#if videoFailed}<p class="err">{OUT.missing}</p>{/if}
  <div class="black" class:on={state.black} style="transition-duration: {state.fade}ms"></div>
 </div>
</div>

<style>
  :global(html), :global(body), :global(#app) { background: #000; cursor: none; overflow: hidden; }
  .out { position: fixed; inset: 0; background: #000; }
  /* The 16:9 stage, as large as the window allows; the rest is black. Every file is fitted inside it, never stretched. */
  .stage { position: absolute; inset: 0; margin: auto; width: min(100vw, calc(100vh * 16 / 9)); height: min(100vh, calc(100vw * 9 / 16)); overflow: hidden; }
  .layer { position: absolute; inset: 0; }
  .err { position: absolute; inset: 0; display: grid; place-items: center; margin: 0; color: #a3a7b0; font: 600 20px -apple-system, sans-serif; }
  .black { position: absolute; inset: 0; background: #000; opacity: 0; transition-property: opacity; pointer-events: none; }
  .black.on { opacity: 1; }
</style>
