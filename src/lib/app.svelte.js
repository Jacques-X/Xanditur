// App-wide state: where the user is, settings, theme, toasts and the confirm dialog. Views read and write `app`.
import { NAV } from '../strings.js';

const ls = {
  get(k, d = null) { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
  json(k, d) { try { return JSON.parse(localStorage.getItem(k) || 'null') ?? d; } catch { return d; } },
  /** A stored list. Anything else (damaged or old data) reads as an empty list. */
  list(k) { const v = ls.json(k, []); return Array.isArray(v) ? v.filter(x => x && typeof x === 'object') : []; },
  /** A stored plain object. Anything else reads as an empty object. */
  object(k) { const v = ls.json(k, {}); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; },
};
export { ls };

export const VIEWS = ['home', 'sekwenza', 'presenter', 'settings'];
export const FADES = [0, 200];

const fade = Number(ls.get('xanditur_fade', '200'));

export const app = $state({
  view: 'home',                  // the app always opens on Home
  openId: ls.get('xanditur_open', ''),   // the sequence open in Sekwenza / being presented
  settingsSection: 'output',
  palette: false,                // the ⌘K box
  theme: ls.get('xanditur_theme', 'system'),   // system | light | dark
  systemDark: false,
  display: ls.get('xanditur_display', ''),     // '' = automatic, else a display key (show/displays.js)
  fade: FADES.includes(fade) ? fade : 200,     // crossfade in ms
  version: '',
  presenting: false,             // a presentation is running (the presenter view is live)
  busy: { presenting: false },   // what blocks an update (lib/updates.js → busyReason)
});

// ── Navigation ─────────────────────────────────────────────────────────────
export function go(view) {
  if (!VIEWS.includes(view)) return;
  app.view = view;
}
export function openSequence(id) {
  app.openId = id;
  ls.set('xanditur_open', id);
  app.view = 'sekwenza';
}
export function openSettings(section) {
  if (section) app.settingsSection = section;
  app.view = 'settings';
}

// ── Theme and settings ─────────────────────────────────────────────────────
export function effectiveTheme() {
  if (app.theme === 'system') return app.systemDark ? 'dark' : 'light';
  return app.theme;
}
export function setTheme(t) { app.theme = t; ls.set('xanditur_theme', t); }
export function setDisplay(key) { app.display = key || ''; ls.set('xanditur_display', app.display); }
export function setFade(ms) { app.fade = FADES.includes(ms) ? ms : 200; ls.set('xanditur_fade', String(app.fade)); }

// ── Toasts ─────────────────────────────────────────────────────────────────
export const toasts = $state([]);
let toastId = 0;
/** toast(msg, type = info|ok|warn|error, action?: { label, onClick }) */
export function toast(msg, type = 'info', action = null) {
  const id = ++toastId;
  toasts.push({ id, msg: String(msg), type, action });
  return id;
}
export function dismissToast(id) {
  const i = toasts.findIndex(t => t.id === id);
  if (i >= 0) toasts.splice(i, 1);
}

// ── Confirm dialog ─────────────────────────────────────────────────────────
export const confirmState = $state({ open: false, message: '', yes: 'Iva', no: 'Le', danger: false, resolve: null });
export function confirm(message, { yes = 'Iva', no = 'Le', danger = false } = {}) {
  return new Promise(resolve => {
    Object.assign(confirmState, { open: true, message, yes, no, danger, resolve });
  });
}
export function answerConfirm(v) {
  const r = confirmState.resolve;
  Object.assign(confirmState, { open: false, resolve: null });
  r?.(v);
}

export const SCREENS = [
  { id: 'home', label: NAV.home, icon: 'home', key: '1' },
  { id: 'sekwenza', label: NAV.sekwenza, icon: 'list', key: '2' },
  { id: 'presenter', label: NAV.presenter, icon: 'play', key: '3' },
];
