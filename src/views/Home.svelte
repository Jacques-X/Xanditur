<script>
  import Icon from '../components/Icon.svelte';
  import { openSequence } from '../lib/app.svelte.js';
  import { shows, createShow, duplicateShow, deleteShow, importShow } from '../lib/shows.svelte.js';
  import { invoke, openDialog } from '../lib/tauri.js';
  import { toast } from '../lib/app.svelte.js';
  import { friendlyError } from '../strings.js';
  import { slideCount } from '../show/playlist.js';
  import { ago } from '../lib/format.js';
  import { HOME } from '../strings.js';

  async function create() {
    const s = await createShow();
    openSequence(s.id);
  }
  // Import a folder made by Export (on this Mac or another): the files are used where they are, in that folder.
  async function importFolder() {
    try {
      const dir = await openDialog({ directory: true, multiple: false, title: HOME.importTitle });
      if (!dir || Array.isArray(dir)) return;
      const raw = await invoke('import_show', { path: dir });
      const s = await importShow(raw);
      if (!s) return;
      toast(HOME.imported(s.name), 'ok');
      openSequence(s.id);
    } catch (e) { toast(`${HOME.importFailed} ${friendlyError(e?.message || e)}`, 'error'); }
  }
  async function copy(id) {
    const s = await duplicateShow(id);
    if (s) openSequence(s.id);
  }
</script>

<div class="home">
  <div class="head">
    <h1>{HOME.title}</h1>
    <span class="spacer"></span>
    <button class="btn" type="button" onclick={importFolder}><Icon name="folder" size={14} />{HOME.import}</button>
    <button class="btn primary" type="button" onclick={create}><Icon name="plus" size={14} />{HOME.new}</button>
  </div>
  <p class="muted intro">{HOME.intro}</p>

  {#if shows.items.length === 0}
    <div class="empty card">
      <Icon name="list" size={28} />
      <strong>{HOME.empty}</strong>
      <span>{HOME.emptyHint}</span>
      <button class="btn primary" type="button" onclick={create}><Icon name="plus" size={14} />{HOME.new}</button>
    </div>
  {:else}
    <ul class="list card" aria-label={HOME.title}>
      {#each shows.items as s (s.id)}
        <li>
          <button class="open" type="button" onclick={() => openSequence(s.id)}>
            <Icon name="list" size={18} />
            <span class="name truncate">{s.name || HOME.newName}</span>
            <span class="meta muted small">{HOME.files(s.items.length)} · {HOME.slides(slideCount(s.items))} · {ago(s.updated)}</span>
          </button>
          <button class="btn sm ghost" type="button" onclick={() => openSequence(s.id)}>{HOME.open}</button>
          <button class="btn sm ghost" type="button" onclick={() => copy(s.id)} title={HOME.duplicate}><Icon name="copy" size={14} />{HOME.duplicate}</button>
          <button class="btn sm ghost" type="button" onclick={() => deleteShow(s.id)} title={HOME.remove} aria-label="{HOME.remove}: {s.name}"><Icon name="trash" size={14} /></button>
        </li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .home { flex: 1; min-height: 0; overflow: auto; width: min(860px, 100%); margin: 0 auto; padding: 36px 32px 40px; display: flex; flex-direction: column; gap: 14px; }
  .head { display: flex; align-items: center; gap: 12px; }
  .intro { max-width: 60ch; }
  .list { list-style: none; margin: 0; padding: 0; overflow: hidden; }
  li { display: flex; align-items: center; gap: 4px; padding: 4px 8px 4px 4px; border-bottom: 1px solid var(--line-soft); }
  li:last-child { border-bottom: 0; }
  .open { flex: 1; min-width: 0; display: flex; align-items: center; gap: 12px; padding: 10px 12px; border: 0; background: none; border-radius: 8px; text-align: left; color: var(--fg); }
  .open:hover { background: var(--hover); }
  .open :global(svg) { color: var(--accent-fg); flex-shrink: 0; }
  .name { font-weight: 600; min-width: 0; }
  .meta { margin-left: auto; white-space: nowrap; }
  .empty { padding: 56px 24px; }
  .empty :global(svg) { color: var(--accent-fg); }
</style>
