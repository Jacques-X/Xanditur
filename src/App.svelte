<script>
  import { onMount } from 'svelte';
  import Toolbar from './components/Toolbar.svelte';
  import Toasts from './components/Toasts.svelte';
  import CommandPalette from './components/CommandPalette.svelte';
  import ConfirmDialog from './components/ConfirmDialog.svelte';
  import { anyModalOpen } from './components/Modal.svelte';
  import Home from './views/Home.svelte';
  import Sekwenza from './views/Sekwenza.svelte';
  import Presenter from './views/Presenter.svelte';
  import Settings from './views/Settings.svelte';
  import { app, go, openSettings, effectiveTheme, confirm, SCREENS } from './lib/app.svelte.js';
  import { loadShows, flushShows } from './lib/shows.svelte.js';
  import { handleKey } from './lib/presenter.svelte.js';
  import { startUpdateChecks } from './lib/updates.svelte.js';
  import { getVersion, guardClose, invoke, isTauri } from './lib/tauri.js';
  import { modKey } from './lib/platform.js';
  import { CONFIRM } from './strings.js';

  let ready = $state(false);

  // Theme: follow macOS unless the user picked one.
  onMount(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)');
    app.systemDark = mq.matches;
    const on = (e) => (app.systemDark = e.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  });
  $effect(() => { document.documentElement.dataset.theme = effectiveTheme(); });

  onMount(async () => {
    await loadShows();
    ready = true;
    getVersion().then((v) => { app.version = v; }).catch(() => {});
    // Tell the app this interface drew (otherwise it falls back to the previous one next launch).
    if (isTauri) invoke('interface_ready').catch(() => {});
    guardClose(
      () => app.presenting,
      () => confirm(CONFIRM.quit_presenting, { yes: CONFIRM.quit_yes, no: CONFIRM.quit_no, danger: true }),
    );
  });
  onMount(() => startUpdateChecks()); // GitHub: now and every 3 hours (Settings → Aġġornamenti)
  onMount(() => {
    const save = () => { flushShows(); };
    window.addEventListener('blur', save);
    window.addEventListener('beforeunload', save);
    return () => { window.removeEventListener('blur', save); window.removeEventListener('beforeunload', save); };
  });

  function keydown(e) {
    const t = e.target;
    const typing = t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable;
    const mod = modKey(e);
    if (anyModalOpen()) return;
    if (mod && e.key === ',') { e.preventDefault(); openSettings(); return; }
    if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); app.palette = true; return; }
    if (mod && !e.shiftKey && !e.altKey) {
      const s = SCREENS.find((x) => x.key === e.key);
      if (s) { e.preventDefault(); go(s.id); return; }
    }
    // While presenting, the keys belong to the presentation (not while typing, e.g. in the notes).
    if (app.presenting && !typing && !mod && !e.altKey && handleKey(e.key)) e.preventDefault();
  }
</script>

<svelte:window onkeydown={keydown} />

<Toolbar />
{#if app.palette}<CommandPalette onclose={() => (app.palette = false)} />{/if}
<main class="views">
  {#if ready}
    <section class="view" hidden={app.view !== 'home'}><Home /></section>
    <section class="view" hidden={app.view !== 'sekwenza'}><Sekwenza active={app.view === 'sekwenza'} /></section>
    <section class="view" hidden={app.view !== 'presenter'}><Presenter /></section>
    <section class="view" hidden={app.view !== 'settings'}><Settings active={app.view === 'settings'} /></section>
  {/if}
</main>
<Toasts />
<ConfirmDialog />

<style>
  .views { flex: 1; min-height: 0; display: flex; flex-direction: column; background: var(--bg); }
  .view { flex: 1; min-height: 0; display: flex; flex-direction: column; }
</style>
