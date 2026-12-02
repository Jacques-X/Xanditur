// Which display shows the output window. `list` comes from the app (`displays_list`): [{ key, name, x, y, width,
// height, scale, main }], `main` = the display the presenter window is on. Pure; tested in displays.test.mjs.

/** The stored choice: '' (automatic) or a display's `key`. */
export function pickDisplay(list, choice = '') {
  if (!Array.isArray(list) || !list.length) return null;
  if (choice) {
    const chosen = list.find((d) => d.key === choice);
    if (chosen) return chosen;
  }
  return list.find((d) => !d.main) ?? list.find((d) => d.main) ?? list[0];
}

/** Will the output share the presenter's display? Then the app opens a window instead of full screen. */
export const sharesDisplay = (list, display) => !!display && (list || []).length < 2 || !!display?.main;

/** A short name for menus: "Studio Display · 2560×1440". */
export function displayLabel(d, i = 0) {
  if (!d) return '';
  const name = d.name || `Display ${i + 1}`;
  return `${name} · ${d.width}×${d.height}${d.main ? ' · ewlieni' : ''}`;
}
