// Xanditur runs on macOS only, so there is one modifier (⌘) and one file manager (Finder). Kept as functions
// so a shortcut is written once with the Mac symbol and handlers test `modKey(e)`, never `metaKey` directly.

/** Is the shortcut modifier held? ⌘ (Ctrl is accepted too, as in Banditur). */
export const modKey = (e) => !!e && !!(e.metaKey || e.ctrlKey);

/** A shortcut as it is written ("⌘K"). */
export const keys = (text) => String(text ?? '');
