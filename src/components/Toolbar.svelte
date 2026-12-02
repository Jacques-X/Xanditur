<script>
  import { onMount, tick } from 'svelte';
  import Icon from './Icon.svelte';
  import { app, go, openSettings, SCREENS } from '../lib/app.svelte.js';
  import { keys } from '../lib/platform.js';
  import { NAV } from '../strings.js';
  import { upd } from '../lib/updates.svelte.js';
  import { needsAttention } from '../lib/updates.js';

  // A dot on the Settings button while an update waits on GitHub or a new app was downloaded but not installed.
  const update = $derived(needsAttention(upd.status) && !upd.running);

  // The tabs sit in the middle, so they fit when they are no wider than the bar minus twice the wider side.
  // Try icon + label, then label only, then icon only, and keep the first that fits.
  let mode = $state('full');
  let barEl = $state(), navEl = $state(), leftEl = $state(), rightEl = $state();
  const sideWidth = (el) => [...el.children].reduce((w, c) => w + c.getBoundingClientRect().width, 0) + 14 * Math.max(0, el.children.length - 1);
  async function fit() {
    if (!barEl || !navEl) return;
    for (const m of ['full', 'text', 'icon']) {
      mode = m;
      await tick();
      const room = barEl.clientWidth - 30 - 2 * (Math.max(sideWidth(leftEl), sideWidth(rightEl)) + 14);
      if (navEl.scrollWidth <= room) return;
    }
  }
  onMount(() => {
    const ro = new ResizeObserver(() => fit());
    ro.observe(barEl);
    return () => ro.disconnect();
  });
</script>

<!-- macOS: an overlay title bar, so this bar is the drag region and leaves room for the traffic lights. -->
<header class="bar" data-tauri-drag-region bind:this={barEl}>
  <div class="side-l" data-tauri-drag-region bind:this={leftEl}>
    <div class="lights" data-tauri-drag-region aria-hidden="true"></div>
    <span class="brand" data-tauri-drag-region><span class="swatch" aria-hidden="true">X</span><span class="truncate">Xanditur</span></span>
  </div>

  <nav class="tabs {mode}" aria-label={NAV.label} bind:this={navEl}>
    {#each SCREENS as t (t.id)}
      <button type="button" class="tab" aria-current={app.view === t.id ? 'page' : undefined}
              title="{t.label} ({keys('⌘' + t.key)})" aria-label={t.label} onclick={() => go(t.id)}>
        <Icon name={t.icon} size={16} cls="ti" /><span class="lbl">{t.label}</span>{#if t.id === 'presenter' && app.presenting}<span class="live" aria-hidden="true"></span>{/if}
      </button>
    {/each}
  </nav>

  <div class="side-r" bind:this={rightEl}>
    <button class="find" type="button" title="{NAV.find} ({keys('⌘K')})" aria-label="{NAV.find} ({keys('⌘K')})" onclick={() => (app.palette = true)}>
      <Icon name="search" size={14} /><kbd>{keys('⌘K')}</kbd>
    </button>
    <button class="gear" type="button" aria-label="Settings ({keys('⌘,')})" title={update ? `Settings (${keys('⌘,')}): hemm aġġornament li jistenna` : `Settings (${keys('⌘,')})`}
            aria-current={app.view === 'settings' ? 'page' : undefined} onclick={() => openSettings()}>
      <Icon name="sliders" size={17} />
      {#if update}<span class="updot" aria-hidden="true"></span>{/if}
    </button>
  </div>
</header>

<style>
  .bar {
    height: 52px; flex-shrink: 0; position: relative; z-index: 20;
    display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); align-items: center; gap: 14px; padding: 0 14px 0 16px;
    background: var(--bar); border-bottom: 1px solid var(--line);
  }
  .lights { width: 64px; align-self: stretch; }
  .brand { min-width: 0; display: flex; align-items: center; gap: 8px; height: 30px; color: var(--fg); font-weight: 600; }
  .swatch { width: 20px; height: 20px; border-radius: 5px; background: var(--accent-fill); color: var(--on-accent); font-size: 11px; font-weight: 700; display: grid; place-items: center; flex-shrink: 0; }
  .side-l { display: flex; align-items: center; gap: 14px; min-width: 0; }
  .side-r { display: flex; align-items: center; justify-content: flex-end; gap: 6px; min-width: 0; }
  .tabs { display: flex; align-items: center; background: var(--track); border-radius: 9px; padding: 3px; }
  .tab {
    position: relative; display: flex; align-items: center; gap: 6px; height: 28px; padding: 0 12px; border: 0; border-radius: 7px;
    background: transparent; color: var(--muted); white-space: nowrap;
  }
  .tab :global(svg) { flex-shrink: 0; }
  .tabs.text :global(svg.ti) { display: none; }
  .tabs.icon .lbl { display: none; }
  .tabs.text .tab { padding: 0 10px; }
  .tabs.icon .tab { padding: 0 9px; }
  .tab:hover { color: var(--fg); }
  .tab[aria-current="page"] { background: var(--card); color: var(--fg); font-weight: 600; box-shadow: var(--shadow-sm), inset 0 -2px 0 var(--accent); }
  :global(:root[data-theme="dark"]) .tab[aria-current="page"] { background: #33363E; }
  .live { width: 7px; height: 7px; border-radius: 4px; background: var(--ok); }
  .find { display: flex; align-items: center; gap: 8px; height: 28px; padding: 0 8px; border: 1px solid var(--line); border-radius: 7px; background: var(--card); color: var(--muted); }
  .find:hover { color: var(--fg); border-color: var(--line-strong); }
  .gear { position: relative; width: 32px; height: 32px; border-radius: 7px; border: 0; background: transparent; color: var(--muted); display: grid; place-items: center; }
  .updot { position: absolute; top: 5px; right: 5px; width: 8px; height: 8px; border-radius: 4px; background: var(--accent); border: 1.5px solid var(--bar, var(--card)); }
  .gear:hover, .gear[aria-current="page"] { background: var(--track); color: var(--fg); }
</style>
