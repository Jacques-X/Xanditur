// Delete now, offer Undo in the toast, instead of asking first. For a thing that can be put back by a function:
// `restore()` runs when the user presses Undo.
import { toast } from './app.svelte.js';
import { HOME } from '../strings.js';

export function withUndo(message, restore) {
  toast(message, 'ok', {
    label: HOME.undo,
    onClick: async () => {
      try { await restore(); } catch (e) { toast(e?.message || String(e), 'error'); }
    },
  });
}
