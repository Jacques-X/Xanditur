// Thin wrappers around the Tauri APIs. Outside Tauri (a plain browser, e.g. `npm run dev` +
// http://127.0.0.1:5173/?mock) the calls go to the dev mock in lib/mock.js instead, so every screen can be
// opened and checked in a browser.

import { invoke as tInvoke, convertFileSrc } from '@tauri-apps/api/core';
import { listen as tListen, emit as tEmit } from '@tauri-apps/api/event';
import { open as tOpen } from '@tauri-apps/plugin-dialog';
import { openPath as tOpenPath, openUrl as tOpenUrl } from '@tauri-apps/plugin-opener';
import { getVersion as tGetVersion } from '@tauri-apps/api/app';
import { getCurrentWindow } from '@tauri-apps/api/window';

export const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

let mock = null;
/** Installed by lib/mock.js in dev builds only. */
export function setMock(m) { mock = m; }
export const isMock = () => !!mock;

export async function invoke(cmd, args, options) {
  if (isTauri) return tInvoke(cmd, args, options);
  if (mock) return mock.invoke(cmd, args);
  throw new Error(`"${cmd}" jaħdem biss fl-app ta' Xanditur.`);
}

/** listen(event, handler) → Promise<unlisten>. The handler gets the payload. */
export async function listen(event, handler) {
  if (isTauri) return tListen(event, (e) => handler(e.payload));
  if (mock) return mock.listen(event, handler);
  return () => {};
}

/** emit(event, payload): to every window (the presenter and the output window talk through this). */
export async function emit(event, payload) {
  if (isTauri) return tEmit(event, payload);
  if (mock) return mock.emit(event, payload);
}

/**
 * Let the webview read one file before the interface shows it through the asset protocol (`fileSrc`). On a Mac
 * `$HOME` and `/Volumes` are already allowed; a file elsewhere needs this. Never throws: a failure only means
 * the preview may not load.
 */
export async function allowFile(path) {
  if (!path || typeof path !== 'string') return;
  try { await invoke('allow_file', { path }); } catch { /* already allowed or gone */ }
}

/** Same for a folder (and what is inside it). */
export async function allowFolder(path) {
  if (!path || typeof path !== 'string') return;
  try { await invoke('allow_folder', { path }); } catch { /* already allowed */ }
}

export const fileSrc = (path) => (isTauri ? convertFileSrc(path) : (mock?.fileSrc?.(path) ?? path));

export async function openDialog(opts) {
  if (isTauri) return tOpen(opts);
  return mock?.openDialog?.(opts) ?? null;
}
export async function openPath(path) {
  if (isTauri) return tOpenPath(path);
  console.info('[mock] openPath', path);
}
export async function openUrl(url) {
  if (isTauri) return tOpenUrl(url);
  window.open(url, '_blank', 'noopener');
}
export async function getVersion() {
  if (isTauri) return tGetVersion();
  return mock ? '1.0.0' : '0.0.0';
}

/** Native file drag & drop over this window: handler({ type: 'enter' | 'over' | 'drop' | 'leave', paths }). */
export function onDragDrop(handler) {
  if (!isTauri) return mock?.onDragDrop?.(handler) ?? (() => {});
  let un = () => {};
  let dead = false;
  try {
    getCurrentWindow().onDragDropEvent((e) => handler(e.payload)).then((u) => { if (dead) u(); else un = u; }).catch(() => {});
  } catch { /* not available */ }
  return () => { dead = true; un(); };
}

/** Ask before the window closes while `busy()` is true. */
export function guardClose(busy, ask) {
  if (!isTauri) return;
  try {
    const win = getCurrentWindow();
    win.onCloseRequested(async (ev) => {
      if (!busy()) return;
      ev.preventDefault();
      if (await ask()) await win.destroy();
    }).catch(() => {});
  } catch { /* not available */ }
}
