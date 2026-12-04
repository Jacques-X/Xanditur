import { invoke, isTauri } from './tauri.js';

// Position an AppKit video surface over its Svelte slot using window coordinates in points.
export function videoSurface(node, initialKey = null) {
  if (!isTauri) return;
  let key = initialKey;
  let pending = 0;
  let previous = '';
  const send = (rect) => {
    const next = JSON.stringify([key, rect]);
    if (next === previous) return;
    previous = next;
    invoke('video_surface', { rect, key }).catch(() => {});
  };
  const hidden = { x: 0, y: 0, width: 0, height: 0 };
  const sync = () => {
    pending = 0;
    const modal = key !== null && document.querySelector('[aria-modal="true"]');
    const { x, y, width, height } = node.getBoundingClientRect();
    send(modal ? hidden : { x, y, width, height });
  };
  const schedule = () => { if (!pending) pending = requestAnimationFrame(sync); };
  const resize = new ResizeObserver(schedule);
  resize.observe(node);
  const dialogs = key === null ? null : new MutationObserver(schedule);
  dialogs?.observe(document.body, { childList: true, subtree: true });
  window.addEventListener('resize', schedule);
  window.addEventListener('scroll', schedule, true);
  schedule();
  return {
    update(next) { key = next; schedule(); },
    destroy() {
      cancelAnimationFrame(pending);
      resize.disconnect();
      dialogs?.disconnect();
      window.removeEventListener('resize', schedule);
      window.removeEventListener('scroll', schedule, true);
      send(hidden);
    },
  };
}
