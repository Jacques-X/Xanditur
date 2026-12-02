<script>
  // ⌘K: one box to go anywhere: screens, common actions and sequences. Matching is in lib/palette.js.
  import Modal from './Modal.svelte';
  import Icon from './Icon.svelte';
  import { go, openSequence, openSettings, SCREENS } from '../lib/app.svelte.js';
  import { search } from '../lib/palette.js';
  import { keys } from '../lib/platform.js';
  import { shows } from '../lib/shows.svelte.js';
  import { slideCount } from '../show/playlist.js';
  import { HOME, PAL, ST } from '../strings.js';

  let { onclose } = $props();
  let q = $state('');
  let sel = $state(0);
  let list = $state();

  const run = (fn) => () => { onclose(); fn(); };

  // Built once when the box opens: the data does not change while it is open.
  const items = (() => {
    const out = [
      ...SCREENS.map((s) => ({ title: s.label, hint: PAL.screen, icon: s.icon, key: keys(`⌘${s.key}`), rank: 0, run: run(() => go(s.id)) })),
      { title: HOME.new, hint: PAL.action, icon: 'plus', keywords: 'new sequence playlist', rank: 1, run: run(() => go('home')) },
      ...ST.sections.map(([id, label]) => ({ title: `Settings: ${label}`, hint: PAL.settings, icon: 'sliders', key: id === 'output' ? keys('⌘,') : '', rank: 2, run: run(() => openSettings(id)) })),
    ];
    for (const s of shows.items.slice(0, 200)) {
      out.push({ title: s.name || HOME.newName, hint: `${PAL.sequence} · ${HOME.slides(slideCount(s.items))}`, icon: 'list', rank: 3, run: run(() => openSequence(s.id)) });
    }
    return out;
  })();

  const results = $derived(search(items, q, 12));
  $effect(() => { q; sel = 0; });

  function keydown(e) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const n = results.length;
      if (n) sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + n) % n;
      list?.querySelector(`[data-i="${sel}"]`)?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      results[sel]?.run();
    }
  }
</script>

<Modal width={620} {onclose}>
  <div class="pal">
    <label class="q">
      <Icon name="search" size={16} />
      <!-- svelte-ignore a11y_autofocus -->
      <input type="text" placeholder={PAL.placeholder} aria-label={PAL.search}
             bind:value={q} onkeydown={keydown} autofocus spellcheck="false" autocomplete="off" />
      <kbd>Esc</kbd>
    </label>
    <div class="list" role="listbox" aria-label={PAL.results} bind:this={list}>
      {#each results as r, i (i)}
        <button type="button" role="option" aria-selected={i === sel} data-i={i} class:sel={i === sel}
                onmousemove={() => (sel = i)} onclick={r.run}>
          <Icon name={r.icon || 'chevronRight'} size={16} />
          <span class="t truncate">{r.title}</span>
          <span class="h muted small truncate">{r.hint}</span>
          {#if r.key}<kbd>{r.key}</kbd>{/if}
        </button>
      {:else}
        <p class="muted small none">{PAL.none}</p>
      {/each}
    </div>
  </div>
</Modal>

<style>
  .pal { display: flex; flex-direction: column; gap: 8px; }
  .q { display: flex; align-items: center; gap: 10px; height: 42px; padding: 0 12px; border: 1px solid var(--line-strong); border-radius: 9px; background: var(--input); color: var(--muted); }
  .q input { flex: 1; border: 0; outline: none; background: none; color: var(--fg); font: inherit; font-size: 15px; }
  .list { max-height: min(420px, 60vh); overflow-y: auto; display: flex; flex-direction: column; }
  .list button {
    display: grid; grid-template-columns: 18px minmax(0, 1fr) minmax(0, auto) auto; align-items: center; gap: 10px;
    padding: 8px 10px; border: 0; border-radius: 8px; background: none; color: var(--fg); text-align: left;
  }
  .list button :global(svg) { color: var(--accent-fg); }
  .list button.sel { background: var(--accent-soft); }
  .t { font-weight: 500; }
  .h { max-width: 260px; }
  .none { padding: 12px 10px; }
</style>
