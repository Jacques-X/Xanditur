<script>
  import { untrack } from 'svelte';
  import Icon from '../components/Icon.svelte';
  import { app, setTheme, setDisplay, setFade, FADES } from '../lib/app.svelte.js';
  import { invoke } from '../lib/tauri.js';
  import { keys } from '../lib/platform.js';
  import { displayLabel, pickDisplay } from '../show/displays.js';
  import { upd, checkUpdates, startUpdate, busyNow } from '../lib/updates.svelte.js';
  import { buttonState, stateLines, updateState, sizeText, piecesText } from '../lib/updates.js';
  import { SHORTCUTS, ST, UPD } from '../strings.js';

  let { active } = $props();

  // ── Output: the displays this Mac has ──
  let displays = $state([]);
  async function refreshDisplays() {
    try { const list = await invoke('displays_list'); displays = Array.isArray(list) ? list : []; } catch { displays = []; }
  }
  $effect(() => { if (active && app.settingsSection === 'output') untrack(refreshDisplays); });
  const autoPick = $derived(pickDisplay(displays, ''));

  // ── Updates ──
  let comps = $state(null);
  $effect(() => {
    if (!active || app.settingsSection !== 'aggornamenti') return;
    untrack(async () => { try { comps = await invoke('components_status'); } catch { comps = null; } });
  });
  $effect(() => { if (active && app.settingsSection === 'aggornamenti') untrack(checkUpdates); });
  const upBtn = $derived(buttonState(upd.status, { running: upd.running, checking: upd.checking, busy: busyNow() }));
  const upLines = $derived(upd.running ? [upd.progress || UPD.updating] : stateLines(upd.status));
  const upState = $derived(updateState(upd.status, { running: upd.running }));
  const upTone = $derived({ offline: 'warn', unconfigured: 'warn', available: 'info', pending: 'info', current: 'ok' }[upState] || 'info');
  const upSize = $derived(sizeText(upd.status?.bytes));
  let reloading = $state(false);
  async function reloadUi() {
    reloading = true;
    try { await invoke('reload_interface'); } catch { reloading = false; }
  }
</script>

<div class="settings">
  <nav class="side" aria-label={ST.title}>
    <h1>{ST.title}</h1>
    {#each ST.sections as [id, label]}
      <button type="button" class="sec" aria-current={app.settingsSection === id ? 'page' : undefined} onclick={() => (app.settingsSection = id)}>{label}</button>
    {/each}
  </nav>

  <section class="content scroll">
    {#if app.settingsSection === 'output'}
      <div class="h"><h2>{ST.outputTitle}</h2></div>
      <div class="card form">
        <div class="field">
          <label class="label" for="disp">{ST.display}</label>
          <div class="field-row">
            <select id="disp" class="select grow" value={app.display} onchange={(e) => setDisplay(e.currentTarget.value)}>
              <option value="">{ST.displayAuto}{autoPick ? ` — ${displayLabel(autoPick)}` : ''}</option>
              {#each displays as d, i (d.key)}<option value={d.key}>{displayLabel(d, i)}</option>{/each}
            </select>
            <button class="btn" type="button" onclick={refreshDisplays}><Icon name="refresh" size={14} />{ST.refresh}</button>
          </div>
          <p class="help">{ST.displayHelp}</p>
        </div>
        <div class="field">
          <span class="label" id="fade-l">{ST.fade}</span>
          <div class="seg" role="group" aria-labelledby="fade-l">
            {#each FADES as ms}<button type="button" aria-pressed={app.fade === ms} onclick={() => setFade(ms)}>{ms === 0 ? ST.fadeOff : ST.fadeOn}</button>{/each}
          </div>
        </div>
        <div class="field">
          <span class="label">{ST.remotePort}</span>
          <span class="muted">{ST.remotePortValue}</span>
        </div>
      </div>

    {:else if app.settingsSection === 'dehra'}
      <div class="h"><h2>{ST.dehra}</h2></div>
      <div class="card form">
        <div class="themes" role="radiogroup" aria-label={ST.dehra}>
          {#each [['system', ST.theme.system], ['light', ST.theme.light], ['dark', ST.theme.dark]] as [id, label]}
            <button type="button" class="theme" role="radio" aria-checked={app.theme === id} onclick={() => setTheme(id)}>
              <span class="sw {id}"></span><span>{label}</span>
            </button>
          {/each}
        </div>
      </div>

    {:else if app.settingsSection === 'aggornamenti'}
      <div class="h"><h2>{UPD.title}</h2><span class="spacer"></span>
        <button class="btn" type="button" disabled={upd.checking || upd.running} onclick={checkUpdates}><Icon name="refresh" size={14} />{upd.checking ? UPD.checking : UPD.check}</button>
        <button class="btn primary" type="button" disabled={upBtn.disabled} onclick={startUpdate}>{upBtn.label}</button>
      </div>
      <div class="card form">
        {#if upd.status?.configured}
          <p><strong>{UPD.versions(upd.status.current, upd.status.latest)}</strong></p>
        {/if}
        <div class="notice {upTone}" role="status">
          <span>{#if upd.running}{upd.progress || UPD.updating}{:else}{#each upLines as line}{line}{' '}{/each}{/if}</span>
        </div>
        {#if upd.running}<div class="progress indeterminate" aria-hidden="true"><span></span></div>{/if}
        {#if upBtn.reason}<p class="help">{upBtn.reason}</p>{/if}
        {#if upState === 'available'}
          <p class="muted small">{piecesText(upd.status.pieces)}{upSize ? ` · ${UPD.size(upSize)}` : ''}</p>
        {/if}
        {#if upd.status?.configured && upd.status.notes && (upState === 'available' || upState === 'pending')}
          <div>
            <p class="muted small">{UPD.notes}</p>
            <p class="notes">{upd.status.notes}</p>
          </div>
        {/if}
        {#if upd.error}
          <div class="notice danger" role="alert">
            <div>
              <strong>{UPD.failed_title}</strong>
              <div>{upd.error.msg}</div>
              <p class="help">{UPD.log_hint}</p>
            </div>
          </div>
        {/if}
      </div>

      <div class="h"><h2>{ST.components}</h2></div>
      <div class="card form">
        <p>Xanditur <span class="mono">{app.version ? `v${app.version}` : ''}</span></p>
        {#if comps}
          <table class="pieces">
            <tbody>
              <tr><td>{ST.ui}</td><td class:bad={comps.uiBad?.length}>{comps.uiBad?.length ? ST.uiBad(comps.uiBad.join(', ')) : comps.ui ? `${ST.fromInstalled} (${comps.ui})` : ST.fromApp}</td></tr>
              <tr><td>{ST.core}</td><td>{app.version ? `v${app.version}` : '—'}</td></tr>
            </tbody>
          </table>
          <p class="help">{ST.componentsHelp} <span class="mono">{comps.dir}</span></p>
          <div class="actions"><button class="btn" type="button" disabled={reloading} onclick={reloadUi}>{ST.reload}</button></div>
        {/if}
      </div>

    {:else}
      <div class="h"><h2>{ST.shortcuts}</h2></div>
      <div class="card keys">
        {#each SHORTCUTS as [k, d]}
          <div class="krow"><kbd>{keys(k)}</kbd><span>{d}</span></div>
        {/each}
      </div>
    {/if}
  </section>
</div>

<style>
  .settings { flex: 1; min-height: 0; display: flex; justify-content: center; gap: 40px; padding: 28px 40px 0; }
  .side { width: 200px; flex-shrink: 0; display: flex; flex-direction: column; gap: 2px; }
  .side h1 { margin: 0 0 14px 10px; }
  .sec { text-align: left; padding: 7px 10px; border-radius: 7px; border: 0; background: transparent; color: var(--fg-2); }
  .sec:hover { background: var(--hover); }
  .sec[aria-current="page"] { background: var(--accent-soft-2); color: var(--fg); font-weight: 600; }
  .content { width: 760px; min-width: 0; display: flex; flex-direction: column; gap: 16px; padding: 44px 2px 32px; }
  .h { display: flex; align-items: center; gap: 10px; }
  .form { padding: 18px; display: flex; flex-direction: column; gap: 14px; }
  .grow { flex: 1; }
  .pieces { width: 100%; border-collapse: collapse; margin: 4px 0 10px; }
  .pieces td { padding: 8px 8px 8px 0; border-bottom: 1px solid var(--line-soft); font-weight: 600; }
  .pieces td:first-child { color: var(--muted); font-weight: 500; width: 40%; }
  .pieces td.bad { color: var(--danger-fg); }
  .actions { display: flex; gap: 10px; align-items: center; }
  .notes { margin: 2px 0 0; white-space: pre-wrap; line-height: 1.5; }
  .themes { display: flex; gap: 12px; }
  .theme { width: 160px; display: flex; flex-direction: column; gap: 8px; padding: 8px; border-radius: 12px; border: 1px solid var(--line); background: var(--card); color: var(--fg); text-align: left; }
  .theme[aria-checked="true"] { border: 2px solid var(--accent); background: var(--accent-soft); font-weight: 600; }
  .sw { height: 64px; border-radius: 7px; border: 1px solid var(--line); }
  .sw.light { background: #F1F2F4; }
  .sw.dark { background: #16171B; }
  .sw.system { background: linear-gradient(90deg, #F1F2F4 50%, #16171B 50%); }
  .keys { padding: 8px 16px; }
  .krow { display: grid; grid-template-columns: 190px 1fr; gap: 12px; align-items: center; padding: 7px 0; border-bottom: 1px solid var(--line-soft); }
  .krow:last-child { border-bottom: 0; }
  .krow kbd { justify-self: start; }
</style>
