<script>
  // The playlist editor: drag files in from the Finder, reorder, set options, then present.
  import { untrack } from 'svelte';
  import Icon from '../components/Icon.svelte';
  import Thumb from '../components/Thumb.svelte';
  import { app, go, toast } from '../lib/app.svelte.js';
  import { shows, showById, saveShow, makeId, missing, checkFiles } from '../lib/shows.svelte.js';
  import { startPresenting, refreshFromShow } from '../lib/presenter.svelte.js';
  import { pageCount } from '../lib/pdf.js';
  import { allowFile, invoke, onDragDrop, openDialog } from '../lib/tauri.js';
  import { ACCEPTED, addPaths, duplicate, move, remove, targetIndex, update } from '../show/playlist.js';
  import { friendlyError, SK, HOME } from '../strings.js';
  import { dirname } from '../lib/paths.js';

  let { active } = $props();

  const show = $derived(showById(app.openId));
  const gone = $derived(show ? show.items.filter((i) => missing[i.path]).length : 0);
  let openOptions = $state('');     // the item whose options are open
  let dragging = $state(false);     // files are over the window
  let rows = $state([]);            // row elements, for reordering
  let drag = $state(null);          // { from, to } while a row is dragged with the pointer

  // A sequence opening: look at its files, and learn the page count of PDFs that have none yet.
  $effect(() => {
    const s = show;
    if (!active || !s) return;
    untrack(async () => {
      await checkFiles(s);
      for (const it of s.items.filter((i) => i.kind === 'pdf' && !i.pages && !missing[i.path])) await learnPages(s, it.id, it.path);
    });
  });
  // The window comes back to the front: files may have moved meanwhile.
  $effect(() => {
    if (!active) return;
    const on = () => show && checkFiles(show);
    window.addEventListener('focus', on);
    return () => window.removeEventListener('focus', on);
  });

  async function learnPages(s, id, path) {
    try {
      const pages = await pageCount(path);
      s.items = update(s.items, id, { pages });
      saveShow(s, { now: false });
    } catch {
      toast(`${SK.pdfBroken} (${s.items.find((i) => i.id === id)?.name ?? ''})`, 'warn');
    }
  }

  async function add(paths) {
    const s = show;
    if (!s || !paths?.length) return;
    const r = addPaths(s.items, paths, () => makeId('i'));
    if (r.skipped.length) toast(SK.skipped(r.skipped.length), 'warn');
    if (!r.added.length) return;
    s.items = r.items;
    saveShow(s);
    toast(SK.added(r.added.length), 'ok');
    for (const it of r.added) await allowFile(it.path);
    await checkFiles(s);
    for (const it of r.added.filter((i) => i.kind === 'pdf' && !missing[i.path])) await learnPages(s, it.id, it.path);
  }

  async function pick() {
    try {
      const chosen = await openDialog({ multiple: true, title: SK.pickTitle, filters: [{ name: SK.pickFilter, extensions: ACCEPTED }] });
      const list = Array.isArray(chosen) ? chosen : chosen ? [chosen] : [];
      await add(list);
    } catch (e) { toast(friendlyError(e?.message || e), 'error'); }
  }

  // Files dragged in from the Finder (Tauri's native drag & drop events).
  $effect(() => {
    if (!active) return;
    return onDragDrop((p) => {
      if (p.type === 'enter' || p.type === 'over') dragging = true;
      else if (p.type === 'leave') dragging = false;
      else if (p.type === 'drop') { dragging = false; add(p.paths); }
    });
  });

  const rename = (e) => { if (show) { show.name = e.currentTarget.value; saveShow(show); } };
  const change = (id, patch) => { show.items = update(show.items, id, patch); saveShow(show); refreshFromShow(show); };
  const del = (id) => { show.items = remove(show.items, id); saveShow(show); };
  const dup = (id) => { show.items = duplicate(show.items, id, () => makeId('i')); saveShow(show); };
  const moveBy = (i, d) => { show.items = move(show.items, i, i + d); saveShow(show); };

  // Reordering with the pointer (not HTML5 drag & drop, which the native file drop would get in the way of).
  function grab(e, i) {
    if (e.button !== 0) return;
    e.preventDefault();
    drag = { from: i, to: i };
    const mids = () => show.items.map((_, k) => { const b = rows[k]?.getBoundingClientRect(); return b ? b.top + b.height / 2 : 0; });
    const onMove = (ev) => { drag = { from: i, to: targetIndex(mids(), i, ev.clientY) }; };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      const d = drag; drag = null;
      if (d && d.from !== d.to) { show.items = move(show.items, d.from, d.to); saveShow(show); }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  }
  function rowKey(e, i) {
    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && e.target === e.currentTarget) {
      e.preventDefault();
      moveBy(i, e.key === 'ArrowUp' ? -1 : 1);
    }
  }

  const kindIcon = { pdf: 'doc', image: 'image', video: 'video' };
  const asSlide = (it) => ({ kind: it.kind, path: it.path, page: 1 });
  const reveal = (path) => invoke('reveal_in_finder', { path }).catch((e) => toast(friendlyError(e?.message || e), 'error'));
</script>

{#if !show}
  <div class="empty"><strong>{SK.empty}</strong><button class="btn" type="button" onclick={() => go('home')}>{HOME.title}</button></div>
{:else}
  <div class="ed">
    <div class="bar">
      <input class="input name" type="text" value={show.name} placeholder={HOME.newName} aria-label={SK.name} oninput={rename} />
      <span class="muted small">{HOME.files(show.items.length)}</span>
      {#if gone}<span class="pill warn"><Icon name="warn" size={12} />{SK.missingCount(gone)}</span>{/if}
      <span class="spacer"></span>
      <button class="btn" type="button" onclick={pick}><Icon name="plus" size={14} />{SK.addFiles}</button>
      <button class="btn primary" type="button" disabled={!show.items.length || app.presenting} onclick={() => startPresenting(show)}><Icon name="play" size={14} />{SK.present}</button>
    </div>

    {#if show.items.length === 0}
      <div class="empty card drop">
        <Icon name="folder" size={30} />
        <strong>{SK.empty}</strong>
        <span>{SK.emptyHint}</span>
        <span class="muted small">{SK.dropHint}</span>
      </div>
    {:else}
      <ol class="items" aria-label={SK.name}>
        {#each show.items as it, i (it.id)}
          {@const miss = !!missing[it.path]}
          <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
          <li class="row" class:miss class:over={drag && drag.to === i && drag.from !== i} class:lifted={drag?.from === i}
              bind:this={rows[i]} tabindex="0" onkeydown={(e) => rowKey(e, i)}>
            <div class="main">
              <button class="grip" type="button" title={SK.grip} aria-label={SK.grip} onpointerdown={(e) => grab(e, i)}><Icon name="grip" size={16} /></button>
              <span class="num tnum muted">{i + 1}</span>
              <div class="pic"><Thumb slide={asSlide(it)} bare missing={miss} /></div>
              <div class="info">
                <span class="nm truncate" title={it.path}>{it.name}</span>
                <span class="sub muted small truncate">
                  <Icon name={kindIcon[it.kind]} size={12} /> {SK.kind[it.kind]}{#if it.kind === 'pdf' && it.pages} · {SK.pages(it.pages)}{/if} · {dirname(it.path)}
                </span>
                {#if miss}<span class="pill warn"><Icon name="warn" size={12} />{SK.missing}</span>{/if}
              </div>
              <div class="acts">
                <button class="btn sm ghost" type="button" aria-expanded={openOptions === it.id} onclick={() => (openOptions = openOptions === it.id ? '' : it.id)}><Icon name="sliders" size={14} />{SK.options}</button>
                <button class="btn sm ghost icon" type="button" title={SK.duplicate} aria-label={SK.duplicate} onclick={() => dup(it.id)}><Icon name="copy" size={14} /></button>
                <button class="btn sm ghost icon" type="button" title={SK.reveal} aria-label={SK.reveal} onclick={() => reveal(it.path)}><Icon name="folder" size={14} /></button>
                <button class="btn sm ghost icon" type="button" title={SK.remove} aria-label={SK.remove} onclick={() => del(it.id)}><Icon name="trash" size={14} /></button>
              </div>
            </div>
            {#if openOptions === it.id}
              <div class="opts">
                <label class="field">
                  <span class="label">{SK.notes}</span>
                  <textarea class="textarea" rows="3" value={it.notes} oninput={(e) => change(it.id, { notes: e.currentTarget.value })}></textarea>
                  <span class="help">{SK.notesHint}</span>
                </label>
                {#if it.kind === 'video'}
                  <div class="field">
                    <label class="check"><input type="checkbox" checked={it.video.autoplay} onchange={(e) => change(it.id, { video: { autoplay: e.currentTarget.checked } })} />{SK.autoplay}</label>
                    <label class="check"><input type="checkbox" checked={it.video.loop} onchange={(e) => change(it.id, { video: { loop: e.currentTarget.checked } })} />{SK.loop}</label>
                    <label class="field-row"><span class="label">{SK.atEnd}</span>
                      <select class="select" value={it.video.atEnd} disabled={it.video.loop} onchange={(e) => change(it.id, { video: { atEnd: e.currentTarget.value } })}>
                        <option value="wait">{SK.atEndWait}</option>
                        <option value="next">{SK.atEndNext}</option>
                      </select>
                    </label>
                  </div>
                {:else}
                  <label class="field">
                    <span class="label">{SK.auto}</span>
                    <input class="input narrow" type="number" min="0" max="3600" step="1" value={it.auto} onchange={(e) => change(it.id, { auto: e.currentTarget.value })} />
                    <span class="help">{it.auto ? '' : SK.autoOff}</span>
                  </label>
                {/if}
              </div>
            {/if}
          </li>
        {/each}
        <li class="add-more">
          <button class="more" type="button" onclick={pick}><Icon name="plus" size={14} />{SK.addMore}</button>
        </li>
      </ol>
    {/if}
  </div>

  {#if dragging}
    <div class="dropzone" aria-hidden="true"><div class="dz card"><Icon name="folder" size={26} /><strong>{SK.dropHere}</strong><span class="muted">{SK.dropHint}</span></div></div>
  {/if}
{/if}

<style>
  .ed { flex: 1; min-height: 0; display: flex; flex-direction: column; width: min(980px, 100%); margin: 0 auto; padding: 22px 28px 0; gap: 14px; }
  .bar { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
  .name { flex: 1 1 260px; max-width: 420px; font-size: 16px; font-weight: 600; height: 38px; }
  .items { list-style: none; margin: 0; padding: 0 0 32px; overflow: auto; min-height: 0; flex: 1; display: flex; flex-direction: column; gap: 8px; }
  .row { border: 1px solid var(--line); border-radius: 12px; background: var(--card); outline-offset: 2px; }
  .row.over { box-shadow: 0 -3px 0 0 var(--accent); }
  .row.lifted { opacity: .55; }
  .row.miss { border-color: var(--warn); background: color-mix(in srgb, var(--warn-bg) 55%, var(--card)); }
  .main { display: flex; align-items: center; gap: 12px; padding: 6px 10px 6px 6px; min-height: 64px; }
  .grip { border: 0; background: none; color: var(--muted); padding: 6px 2px; cursor: grab; touch-action: none; border-radius: 6px; }
  .grip:hover { color: var(--fg); background: var(--hover); }
  .num { width: 22px; text-align: right; font-size: 12px; }
  .pic { position: relative; width: 96px; height: 54px; flex-shrink: 0; }
  .info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; align-items: flex-start; }
  .nm { font-weight: 600; max-width: 100%; }
  .sub { display: flex; align-items: center; gap: 4px; max-width: 100%; }
  .acts { display: flex; align-items: center; gap: 2px; flex-shrink: 0; }
  /* The icon actions stay out of the way until the row is pointed at or focused; Options and missing rows always show. */
  .acts .icon { opacity: 0; transition: opacity .12s; }
  .row:hover .acts .icon, .row:focus-within .acts .icon, .row.miss .acts .icon { opacity: 1; }
  .add-more { list-style: none; }
  .more { width: 100%; display: flex; align-items: center; justify-content: center; gap: 8px; padding: 14px; border: 1.5px dashed var(--line-strong); border-radius: 12px; background: none; color: var(--muted); font: inherit; cursor: pointer; }
  .more:hover { color: var(--fg); border-color: var(--accent); background: var(--accent-soft); }
  .opts { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; padding: 4px 16px 14px 48px; border-top: 1px solid var(--line-soft); margin-top: 2px; padding-top: 12px; }
  .opts .field-row { gap: 10px; }
  .narrow { width: 110px; }
  .drop { margin-top: 8px; padding: 56px 24px; border-style: dashed; border-width: 2px; border-color: var(--line-strong); }
  .drop :global(svg) { color: var(--accent-fg); }
  .dropzone { position: fixed; inset: 52px 0 0; z-index: 40; display: grid; place-items: center; background: color-mix(in srgb, var(--bg) 70%, transparent); border: 2px dashed var(--accent); pointer-events: none; }
  .dz { display: flex; flex-direction: column; gap: 8px; align-items: center; padding: 22px 30px; }
  .dz :global(svg) { color: var(--accent-fg); }
  .empty { margin: 40px auto; }
</style>
