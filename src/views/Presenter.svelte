<script>
  // The presenter's view (main window): the current and the next slide, slide n/N, the elapsed time and the clock,
  // the notes, a filmstrip to jump, the keys, and the phone remote. The output window shows the slide itself.
  import Icon from '../components/Icon.svelte';
  import Thumb from '../components/Thumb.svelte';
  import Modal from '../components/Modal.svelte';
  import { app, go, toast } from '../lib/app.svelte.js';
  import { pres, dispatch, askStop, toggleRemote, currentShow, reorderLive } from '../lib/presenter.svelte.js';
  import { clock } from '../show/nav.js';
  import { missing } from '../lib/shows.svelte.js';
  import { openPath, openUrl, fileSrc } from '../lib/tauri.js';
  import { NAV, PR, RM } from '../strings.js';

  const cur = $derived(pres.slides[pres.nav.index]);
  const nxt = $derived(pres.slides[pres.nav.index + 1]);
  const elapsed = $derived(clock((pres.now - pres.startedAt) / 1000));
  const time = $derived(new Date(pres.now).toLocaleTimeString('mt-MT', { hour: '2-digit', minute: '2-digit' }));
  const isVideo = $derived(cur?.kind === 'video');
  const aspect = $derived(pres.output.aspect || 16 / 9); // the output display's shape: every preview uses it
  let strip = $state();
  let fdrag = $state(null); // { from, to, item } while a filmstrip frame is dragged

  // Filmstrip: a click jumps to the slide; a drag (over 6 px) moves its file. The strip scrolls near its edges.
  function frameDown(e, i) {
    if (e.button !== 0) return;
    const x0 = e.clientX;
    let moved = false;
    const nearest = (x) => {
      let best = i; let d = Infinity;
      strip.querySelectorAll('.frame').forEach((f, k) => {
        const b = f.getBoundingClientRect(); const dist = Math.abs((b.left + b.right) / 2 - x);
        if (dist < d) { d = dist; best = k; }
      });
      return best;
    };
    const onMove = (ev) => {
      if (!moved && Math.abs(ev.clientX - x0) < 6) return;
      moved = true;
      const b = strip.getBoundingClientRect();
      if (ev.clientX < b.left + 40) strip.scrollLeft -= 18; else if (ev.clientX > b.right - 40) strip.scrollLeft += 18;
      fdrag = { from: i, to: nearest(ev.clientX), item: pres.slides[i]?.itemId };
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      const d = fdrag; fdrag = null;
      if (moved) { if (d) reorderLive(d.from, d.to); }
      else dispatch({ type: 'goto', index: i });
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  }
  const dropSide = (i) => (!fdrag || pres.slides[i]?.itemId === fdrag.item || fdrag.to !== i ? '' : fdrag.to > fdrag.from ? 'after' : 'before');
  let live = $state();
  let loadedPreview = $state();
  let remoteOpen = $state(false); // the QR dialog; closing it leaves the remote on

  // The Remote button: turn it on if needed and show the QR. Turning it off is inside the dialog.
  async function openRemote() {
    if (!pres.remote.running && !pres.remote.busy) await toggleRemote();
    remoteOpen = true;
  }
  async function stopRemote() { remoteOpen = false; if (pres.remote.running) await toggleRemote(); }

  // The muted preview yields to the audience player and follows its clock with a short delay.
  $effect(() => {
    const v = live;
    const { t, d, playing } = pres.video;
    const on = pres.nav.playing && playing;
    if (!v) return;
    const delay = d > 0 ? Math.min(0.35, d / 2) : 0.35;
    if (!on || t < delay) {
      v.pause();
      if (on && v.currentTime > 0) v.currentTime = 0; // the audience has looped
      return;
    }
    const target = t - delay;
    if (v.paused || v.currentTime > target + 0.15 || v.currentTime < target - 0.5) {
      v.currentTime = target;
    }
    if (v.paused) v.play().catch(() => {});
  });

  // Keep the current slide in view in the filmstrip.
  $effect(() => {
    const i = pres.nav.index;
    strip?.querySelector(`[data-i="${i}"]`)?.scrollIntoView({ block: 'nearest', inline: 'center' });
  });

  async function copyUrl() {
    try { await navigator.clipboard.writeText(pres.remote.url); toast(RM.copied, 'ok'); } catch { /* clipboard blocked */ }
  }
  const fmt = (s) => clock(s);
</script>

{#if !pres.running}
  <div class="empty">
    <Icon name="play" size={28} />
    <strong>{PR.none}</strong>
    <span>{PR.noneHint}</span>
    <button class="btn" type="button" onclick={() => go(app.openId ? 'sekwenza' : 'home')}>{NAV.sekwenza}</button>
  </div>
{:else}
  <div class="pv">
    <div class="top">
      <span class="count tnum"><strong>{PR.slideOf(pres.nav.index + 1, pres.nav.count)}</strong></span>
      <span class="muted small" title={currentShow()?.name}>{currentShow()?.name}</span>
      <span class="spacer"></span>
      <span class="stat"><span class="muted small">{PR.elapsed}</span><span class="tnum big">{elapsed}</span></span>
      <span class="stat"><span class="muted small">{PR.clock}</span><span class="tnum big">{time}</span></span>
      <span class="pill" title={pres.output.label}><Icon name="monitor" size={12} />{pres.output.shared ? PR.outputWindow : PR.outputOn(pres.output.label)}</span>
    </div>

    <div class="stage">
      <section class="now" aria-label={PR.now}>
        <div class="fitbox" style:--a={aspect}>
          <div class="big-thumb" class:black={pres.nav.black}>
            <!-- Not keyed: the old picture stays until the new one is ready (and it usually is: drawn ahead). -->
            <Thumb slide={cur} {aspect} eager ahead={[pres.slides[pres.nav.index + 1], pres.slides[pres.nav.index - 1], pres.slides[pres.nav.index + 2]]} missing={cur && missing[cur.path]} />
            {#key cur?.key}
              {#if isVideo && pres.video.started && !missing[cur.path]}
                <!-- svelte-ignore a11y_media_has_caption -->
                <video class="live" class:ready={loadedPreview === live} bind:this={live}
                       src={fileSrc(cur.path)} muted playsinline preload="none"
                       onloadeddata={(event) => (loadedPreview = event.currentTarget)}></video>
              {/if}
            {/key}
            {#if pres.nav.black}<span class="blk">{PR.black}</span>{/if}
          </div>
        </div>
        <div class="label"><strong>{PR.now}</strong><span class="muted truncate">{cur?.title}</span>
          {#if cur && missing[cur.path]}<span class="pill warn"><Icon name="warn" size={12} />{PR.missingSlide}</span>{/if}
        </div>
        {#if isVideo}
          <div class="vid muted small">
            <Icon name="video" size={13} /> {PR.videoOnOutput}
            {#if pres.video.d}<span class="tnum">{fmt(pres.video.t)} / {fmt(pres.video.d)}</span>{/if}
          </div>
        {/if}
      </section>

      <aside class="side">
        <section aria-label={PR.next}>
          <div class="label"><strong>{PR.next}</strong>{#if nxt}<span class="muted truncate">{nxt.title}</span>{/if}</div>
          {#if nxt}<Thumb slide={nxt} {aspect} eager ahead={[pres.slides[pres.nav.index + 2], pres.slides[pres.nav.index + 3]]} missing={missing[nxt.path]} />{:else}<div class="lastbox muted" style:aspect-ratio={aspect}>{PR.last}</div>{/if}
        </section>
        <section class="notes" aria-label={PR.notes}>
          <div class="label"><strong>{PR.notes}</strong></div>
          <div class="notes-text">{#if cur?.notes}{cur.notes}{:else}<span class="muted">{PR.noNotes}</span>{/if}</div>
        </section>
      </aside>
    </div>

    <div class="controls">
      <button class="btn" type="button" onclick={() => dispatch({ type: 'prev' })} disabled={pres.nav.index === 0}><Icon name="chevronLeft" size={14} />{PR.prev}</button>
      <button class="btn primary" type="button" onclick={() => dispatch({ type: 'next' })} disabled={pres.nav.index >= pres.nav.count - 1}>{PR.nextBtn}<Icon name="chevronRight" size={14} /></button>
      <button class="chip" type="button" aria-pressed={pres.nav.black} onclick={() => dispatch({ type: 'black' })}><Icon name="black" size={14} />{pres.nav.black ? PR.blackOn : PR.black}</button>
      {#if isVideo}
        <button class="chip" type="button" aria-pressed={pres.nav.playing} onclick={() => dispatch({ type: pres.nav.playing ? 'pause' : 'play' })}>
          <Icon name={pres.nav.playing ? 'pause' : 'play'} size={14} />{pres.nav.playing ? PR.pause : PR.play}
        </button>
      {/if}
      <span class="spacer"></span>
      <button class="chip" type="button" aria-pressed={pres.remote.running} disabled={pres.remote.busy} onclick={openRemote}>
        <Icon name="phone" size={14} />{RM.toggle}
        {#if pres.remote.running}<span class="count-dot tnum" title={RM.phones(pres.remote.clients)}>{pres.remote.clients}</span>{/if}
      </button>
      <button class="btn danger" type="button" onclick={askStop}><Icon name="stop" size={14} />{PR.stop}</button>
    </div>


    <div class="strip" bind:this={strip} style:--a={aspect} aria-label={PR.filmstrip}>
      {#each pres.slides as s, i (s.key)}
        <button type="button" class="frame" class:cur={i === pres.nav.index} class:lifted={fdrag && s.itemId === fdrag.item}
                class:before={dropSide(i) === 'before'} class:after={dropSide(i) === 'after'}
                data-i={i} aria-label="{i + 1}: {s.title}" aria-current={i === pres.nav.index ? 'true' : undefined} title={PR.reorder}
                onpointerdown={(e) => frameDown(e, i)}
                onclick={(e) => { if (e.detail === 0) dispatch({ type: 'goto', index: i }); }}>
          <Thumb slide={s} {aspect} missing={missing[s.path]} />
          <span class="fn tnum">{i + 1}</span>
        </button>
      {/each}
    </div>
    <p class="keys muted small">{PR.keys}</p>
  </div>

  {#if remoteOpen}
    <Modal title={RM.title} width={560} onclose={() => (remoteOpen = false)}>
      <div class="remote">
        {#if pres.remote.running}
          <div class="qr" aria-label="QR code">{@html pres.remote.qr}</div>
          <div class="rinfo">
            <strong class="status"><span class="live-dot" class:on={pres.remote.clients > 0}></span>{RM.phones(pres.remote.clients)}</strong>
            <span>{RM.scan}</span>
            <span class="muted small">{RM.url}</span>
            <code class="mono url">{pres.remote.url}</code>
            <button class="btn sm" type="button" onclick={copyUrl}><Icon name="copy" size={13} />{RM.copy}</button>
            <span class="muted small">{RM.only}</span>
            <span class="muted small">{RM.firewall}</span>
          </div>
        {:else if pres.remote.busy}
          <p class="muted">{RM.starting}</p>
        {/if}
        {#if pres.remote.error}<div class="notice danger" role="alert">{pres.remote.error}</div>{/if}
      </div>
      {#snippet footer()}
        {#if pres.remote.running}<button class="btn ghost danger-text" type="button" onclick={stopRemote}><Icon name="stop" size={13} />{RM.stop}</button>{/if}
        <span class="spacer"></span>
        <button class="btn primary" type="button" onclick={() => (remoteOpen = false)}>{RM.done}</button>
      {/snippet}
    </Modal>
  {/if}
{/if}

<style>
  .pv { flex: 1; min-height: 0; display: flex; flex-direction: column; gap: 12px; padding: 14px 20px 10px; }
  .top { display: flex; align-items: center; gap: 14px; }
  .count { font-size: 16px; }
  .stat { display: flex; flex-direction: column; align-items: flex-end; line-height: 1.1; }
  .big { font-size: 18px; font-weight: 650; }
  .stage { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(0, 3fr) minmax(220px, 1.3fr); gap: 16px; }
  .now, .side { min-height: 0; display: flex; flex-direction: column; gap: 8px; }
  .side { overflow: auto; }
  .side section { display: flex; flex-direction: column; gap: 6px; }
  .label { display: flex; align-items: baseline; gap: 8px; min-width: 0; }
  /* The current slide fits the space left (at the output display's shape, as large as width and height allow), never past it. */
  .fitbox { flex: 1; min-height: 0; container-type: size; display: grid; place-items: center; }
  .big-thumb { position: relative; width: min(100cqw, calc(100cqh * var(--a, 1.778))); }
  /* No crossorigin here: WKWebView paints a visible crossorigin video black. */
  .live { position: absolute; inset: 1px; width: calc(100% - 2px); height: calc(100% - 2px); object-fit: contain; background: #000; border-radius: 6px; visibility: hidden; }
  .live.ready { visibility: visible; }
  .big-thumb.black { filter: brightness(.35); }
  .blk { position: absolute; inset: 0; display: grid; place-items: center; color: #fff; font-weight: 700; font-size: 20px; letter-spacing: .05em; text-transform: uppercase; }
  .vid { display: flex; align-items: center; gap: 6px; }
  .lastbox { display: grid; place-items: center; border: 1px dashed var(--line-strong); border-radius: 6px; }
  .notes { flex: 1; min-height: 90px; }
  .notes-text { flex: 1; min-height: 0; overflow: auto; white-space: pre-wrap; background: var(--bg-sunken); border: 1px solid var(--line); border-radius: 10px; padding: 10px 12px; font-size: 14px; line-height: 1.5; -webkit-user-select: text; user-select: text; }
  .controls { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .remote { display: flex; gap: 20px; align-items: flex-start; }
  .qr { width: 200px; height: 200px; flex-shrink: 0; background: #fff; border-radius: 8px; padding: 6px; }
  .qr :global(svg) { width: 100%; height: 100%; display: block; }
  .status { display: flex; align-items: center; gap: 8px; }
  .live-dot { width: 8px; height: 8px; border-radius: 4px; background: var(--muted); }
  .live-dot.on { background: var(--ok); }
  .count-dot { min-width: 18px; height: 18px; padding: 0 5px; border-radius: 9px; background: var(--accent-fill); color: var(--on-accent); font-size: 11px; font-weight: 700; display: inline-grid; place-items: center; margin-left: 2px; }
  .danger-text { color: var(--danger-fg); }
  .rinfo { display: flex; flex-direction: column; gap: 6px; align-items: flex-start; min-width: 0; }
  .url { word-break: break-all; -webkit-user-select: text; user-select: text; }
  .strip { display: flex; gap: 8px; overflow-x: auto; padding: 4px 2px 8px; flex-shrink: 0; }
  .frame { position: relative; flex: 0 0 auto; width: calc(72px * var(--a, 1.778) + 10px); padding: 3px; border: 2px solid transparent; border-radius: 9px; background: none; color: var(--fg); }
  .frame.cur { border-color: var(--accent); background: var(--accent-soft); }
  .frame { touch-action: none; }
  .frame.lifted { opacity: .45; }
  .frame.before { box-shadow: -6px 0 0 -2px var(--accent); }
  .frame.after { box-shadow: 6px 0 0 -2px var(--accent); }
  .fn { position: absolute; left: 8px; top: 7px; font-size: 10px; font-weight: 700; color: #fff; background: rgba(0,0,0,.6); border-radius: 4px; padding: 1px 4px; }
  .keys { text-align: center; }
  .empty { margin: 60px auto; }
</style>
