// Every user-visible string, in Maltese, but every technical word stays in English: file, image, page, slide, video,
// notes, timer, black screen, output, display, window, remote, link, QR code, Wi-Fi, update, version, components,
// Settings, Appearance, Options, Duplicate, Loop. Never translate one into Maltese (no fajl, ritratt, aġġornament, tieqa).
// Keep the register of Banditur: short, friendly, no filler.

// ── Plain-language errors ─────────────────────────────────────────────────────
// Turns raw technical errors into a plain Maltese sentence, keeping the original text in brackets for support.
export function friendlyError(raw) {
  const m = String(raw ?? '').trim();
  if (!m) return 'Xi ħaġa marret ħażin. Erġa\' pprova.';
  const low = m.toLowerCase();
  let nice = '';
  if (/failed to fetch|networkerror|load failed|network request failed/.test(low)) nice = 'Ma stajniex nikkonnettjaw. Iċċekkja l-internet u erġa\' pprova.';
  else if (/no such file|not found|enoent|\b404\b/.test(low)) nice = 'Ma nstabx il-file. Jista\' jkun li tbiddel jew tneħħa.';
  else if (/permission denied|operation not permitted|\b403\b/.test(low)) nice = 'M\'għandekx permess għal dan.';
  else if (/address already in use|eaddrinuse/.test(low)) nice = 'Il-port diġà qed jintuża. Erġa\' pprova.';
  else if (/\b429\b|rate limit/.test(low)) nice = 'Wisq requests f\'daqqa. Stenna ftit u erġa\' pprova.';
  else if (/\b5\d\d\b|internal server|bad gateway|timeout|timed out/.test(low)) nice = 'Is-server għandu problema jew dam wisq. Erġa\' pprova aktar tard.';
  return nice ? `${nice} (${m.split('\n')[0].slice(0, 140)})` : m;
}

// ── Navigation ────────────────────────────────────────────────────────────────
export const NAV = {
  label: 'Navigazzjoni',
  home: 'Home',
  sekwenza: 'Sekwenza',
  presenter: 'Preżentazzjoni',
  find: 'Mur fejn trid',
  close: 'Agħlaq',
};

// ── Home: the list of sequences ───────────────────────────────────────────────
export const HOME = {
  title: 'Sekwenzi',
  intro: 'Kull slide huwa file: PDF, image jew video. Waqqa\' l-files mill-Finder fi sekwenza u ippreżenta.',
  new: 'Sekwenza ġdida',
  newName: 'Sekwenza bla isem',
  empty: 'Għad m\'hemm l-ebda sekwenza.',
  emptyHint: 'Oħloq waħda u waqqa\' fiha l-files mill-Finder.',
  open: 'Iftaħ',
  duplicate: 'Duplicate',
  copyOf: name => `${name} (copy)`,
  remove: 'Neħħi',
  removed: name => `“${name}” tneħħiet.`,
  undo: 'Undo',
  restored: name => `“${name}” raġġet lura.`,
  import: 'Import…',
  importTitle: 'Agħżel folder esportat minn Xanditur',
  imported: name => `“${name}” ġiet importata.`,
  importFailed: 'L-import ma rnexxiex.',
  slides: n => (n === 1 ? '1 slide' : `${n} slides`),
  files: n => (n === 1 ? '1 file' : `${n} files`),
  saveFailed: 'Ma stajtx nsalva s-sekwenza.',
  loadFailed: 'Ma stajtx naqra s-sekwenzi.',
};

// ── Sekwenza: the playlist ────────────────────────────────────────────────────
export const SK = {
  name: 'Isem is-sekwenza',
  addFiles: 'Żid files…',
  export: 'Export…',
  exportTitle: 'Agħżel fejn tpoġġi l-export',
  exporting: (done, total) => `Qed jesporta ${done}/${total}…`,
  exported: (n) => `Export lest: ${n === 1 ? '1 file' : `${n} files`} f'folder wieħed.`,
  exportMissing: (n) => (n === 1 ? '1 file nieqes ma ġiex inkluż.' : `${n} files nieqsa ma ġewx inklużi.`),
  exportFailed: 'L-export ma rnexxiex.',
  showFolder: 'Uri l-folder',
  relinkAll: 'Sib il-files…',
  relinkAllTitle: 'Agħżel il-folder fejn qegħdin il-files issa',
  relinkOne: 'Sib…',
  relinkOneTitle: 'Agħżel il-file',
  relinked: (n, total) => (n === 0 ? 'Ma nstab l-ebda file f\'dak il-folder.' : `Instabu ${n} minn ${total}.`),
  converting: (name) => `Qed nibdel “${name}” għal PDF…`,
  converted: (name) => `“${name}” sar PDF.`,
  convertFailed: (name) => `“${name}” ma setax isir PDF.`,
  convertedFrom: 'Konvertit minn',
  reconvert: 'Erġa\' kkonverti',
  addMore: 'Waqqa\' hawn aktar files, jew ikklikkja biex tagħżel',
  pickTitle: 'Agħżel files',
  pickFilter: 'PDF, Keynote, PowerPoint, images u videos',
  present: 'Ippreżenta',
  dropHere: 'Waqqa\' hawn il-files',
  dropHint: 'PDF (slide għal kull page), Keynote, PowerPoint, JPG, PNG, WEBP, GIF, MP4, MOV, M4V',
  empty: 'Is-sekwenza hija vojta.',
  emptyHint: 'Waqqa\' PDF, images jew videos mill-Finder, jew agħfas “Żid files…”.',
  skipped: n => (n === 1 ? '1 file ma jintużax (PDF, JPG, PNG, WEBP, GIF, MP4, MOV, M4V biss).' : `${n} files ma jintużawx (PDF, JPG, PNG, WEBP, GIF, MP4, MOV, M4V biss).`),
  added: n => (n === 1 ? '1 file miżjud.' : `${n} files miżjuda.`),
  missing: 'Il-file ma nstabx fil-post tiegħu.',
  missingShort: 'nieqes',
  missingCount: n => (n === 1 ? '1 file nieqes' : `${n} files nieqsa`),
  pages: n => (n === 1 ? '1 page' : `${n} pages`),
  pdfBroken: 'Ma stajtx naqra l-PDF.',
  kind: { pdf: 'PDF', image: 'Image', video: 'Video' },
  up: 'Għolli',
  down: 'Niżżel',
  grip: 'Karr biex tbiddel l-ordni (jew Alt+↑ / Alt+↓)',
  duplicate: 'Duplicate',
  remove: 'Neħħi',
  options: 'Options',
  reveal: 'Uri fil-Finder',
  notes: 'Notes',
  notesHint: 'Jidhru biss fil-preżentatur u fuq it-telefon.',
  auto: 'Avanza waħdu wara (sekondi)',
  autoOff: 'Mhux avvanzat',
  autoplay: 'Jibda waħdu',
  loop: 'Loop',
  atEnd: 'Fi tmiem il-video',
  atEndWait: 'Stenna',
  atEndNext: 'Mur għal li jmiss',
  noSlides: 'Żid mill-inqas slide wieħed biex tippreżenta.',
};

// ── Presenter ─────────────────────────────────────────────────────────────────
export const PR = {
  title: 'Preżentazzjoni',
  none: 'Ma hemm ebda preżentazzjoni għaddejja.',
  noneHint: 'Iftaħ sekwenza u agħfas “Ippreżenta”.',
  now: 'Issa',
  next: 'Li jmiss',
  last: 'Dan l-aħħar slide',
  slideOf: (n, total) => `Slide ${n} minn ${total}`,
  elapsed: 'Timer',
  clock: 'Arloġġ',
  notes: 'Notes',
  noNotes: 'Ebda notes.',
  prev: 'Qabel',
  nextBtn: 'Li jmiss',
  black: 'Black screen',
  blackOn: 'Neħħi l-black screen',
  play: 'Play',
  pause: 'Pause',
  stop: 'Waqqaf',
  stopAsk: 'Twaqqaf il-preżentazzjoni?',
  stopYes: 'Waqqaf',
  stopNo: 'Kompli',
  videoOnOutput: 'Il-video jdoqq fl-output biss.',
  blocked: 'Il-video ma bediex waħdu. Agħfas Play.',
  outputOn: name => `Output: ${name}`,
  outputWindow: 'Output f\'window (display wieħed biss)',
  outputFailed: 'Ma stajtx niftaħ l-output.',
  missingSlide: 'Fajl nieqes',
  filmstrip: 'Slides',
  reorder: 'Ikklikkja biex tmur għal dan is-slide · karr biex tbiddel l-ordni (il-file kollu)',
  keys: '→ Space PageDown: li jmiss · ← PageUp: qabel · B: black screen · Home/End · Esc: waqqaf',
  allowFailed: 'Ma stajtx nippermetti l-file.',
};

// ── Output window ─────────────────────────────────────────────────────────────
export const OUT = {
  missing: 'Il-file ma nstabx.',
  broken: 'Ma stajtx nuri dan il-file.',
};

// ── Remote (phone) ────────────────────────────────────────────────────────────
export const RM = {
  title: 'Remote',
  toggle: 'Remote (phone)',
  on: 'Remote mixgħul',
  off: 'Remote mitfi',
  scan: 'Agħmel scan tal-QR code bit-telefon. It-telefon irid ikun fuq l-istess Wi-Fi.',
  url: 'Jew iftaħ din il-link fuq it-telefon:',
  phones: n => (n === 0 ? 'Ebda telefon konness.' : n === 1 ? '1 telefon konness.' : `${n} telefons konnessi.`),
  noNetwork: 'Ma nstabx network lokali. Qabbad il-Wi-Fi u erġa\' pprova.',
  failed: 'Ma stajtx nibda r-remote.',
  copy: 'Ikkopja l-link',
  stop: 'Itfi r-remote',
  done: 'Lest',
  starting: 'Qed jibda r-remote…',
  copied: 'Il-link ġie kkupjat.',
  only: 'Jaħdem biss waqt il-preżentazzjoni, fuq in-network lokali, bil-link li fih it-token.',
  firewall: 'Jekk il-Mac jistaqsi dwar “incoming connections”, agħżel Allow.',
};

// ── Settings ──────────────────────────────────────────────────────────────────
export const ST = {
  title: 'Settings',
  sections: [['output', 'Output'], ['dehra', 'Appearance'], ['aggornamenti', 'Updates'], ['shortcuts', 'Shortcuts']],
  outputTitle: 'Output',
  display: 'Display tal-output',
  displayAuto: 'Auto (id-display li mhux il-main display)',
  displayHelp: 'L-output jiftaħ fullscreen fuq id-display magħżul. B\'display wieħed biss jiftaħ f\'window.',
  refresh: 'Refresh',
  fade: 'Crossfade bejn is-slides',
  fadeOff: 'Mingħajr (0 ms)',
  fadeOn: 'Ħafif (200 ms)',
  remotePort: 'Remote port',
  remotePortValue: 'Auto: jinbidel kull darba li tibda r-remote.',
  dehra: 'Appearance',
  theme: { system: 'Tas-sistema', light: 'Dawl', dark: 'Skur' },
  version: 'Version',
  components: 'Components',
  ui: 'Interface (screens)',
  core: 'App',
  uiBad: v => `ma ħdimtx: ${v}`,
  fromInstalled: 'installat',
  fromApp: 'mill-app',
  reload: 'Erġa\' ikkarga l-interface',
  componentsHelp: 'L-interface tinbidel mingħajr ma terġa\' tibda l-app; l-app nnifisha tinbidel meta taġġorna.',
  shortcuts: 'Shortcuts',
};

// ── Updates ───────────────────────────────────────────────────────────────────
export const UPD = {
  title:        'Updates',
  check:        'Iċċekkja issa',
  checking:     'Qed niċċekkja…',
  update:       'Update',
  updating:     'Qed jaġġorna…',
  restart_now:  'Erġa’ ibda biex tispiċċa',
  not_set_up:   'L-update awtomatiku jaħdem biss mill-app installata (Xanditur.app), mhux minn “tauri dev”.',
  up_to_date:   'Imġedded: għandek l-aħħar version.',
  available:    v => `Version ${v} hija lesta biex tinżel.`,
  pending:      'L-update tniżżel. Erġa’ ibda l-app biex jispiċċa.',
  offline:      'Ma stajtx nilħaq GitHub. Iċċekkja l-internet.',
  versions:     (cur, latest) => (latest && latest !== cur ? `Version ${cur} → ${latest}` : `Version ${cur}`),
  notes:        'X’inbidel',
  size:         bytes => `Download: ${bytes}`,
  piece:        { ui: 'interface', core: 'app' },
  downloading:  (piece, pct) => `Qed jinżel: ${piece}${Number.isFinite(pct) ? ` ${Math.round(pct)}%` : ''}…`,
  installing:   'Qed jinstalla…',
  busy_work:    'Stenna li tintemm il-preżentazzjoni li għaddejja.',
  busy_update:  'Update ieħor diġà għaddej.',
  confirm_core: 'Xanditur se jingħalaq għal ftit sekondi u jerġa’ jinfetaħ waħdu bil-version l-ġdida. Tagħfasx xejn sakemm jerġa’ jinfetaħ.',
  confirm_yes:  'Update u erġa’ ibda',
  confirm_no:   'Mhux issa',
  done_ok:      v => `Xanditur ġie aġġornat${v ? ` għal ${v}` : ''}.`,
  done_ok_ui:   v => `Xanditur ġie aġġornat${v ? ` għal ${v}` : ''}. L-interface l-ġdida qed tinġarr.`,
  done_bad:     msg => `L-update falla: ${msg}`,
  failed_title: 'L-aħħar update falla',
  log_hint:     'Il-log: update.log fil-folder tal-components (Settings → Updates → Components).',
  restarting:   'Qed jagħlaq biex jerġa’ jinfetaħ…',
  see:          'Ara',
};

// ── Command palette (⌘K) ──────────────────────────────────────────────────────
export const PAL = {
  placeholder: 'Mur fejn trid jew fittex… (screens, sekwenzi)',
  results: 'Riżultati',
  search: 'Fittex',
  none: 'Ma nstab xejn.',
  screen: 'Screen',
  sequence: 'Sekwenza',
  action: 'Azzjoni',
  settings: 'Settings',
};

// ── Dialogs ───────────────────────────────────────────────────────────────────
export const CONFIRM = {
  quit_presenting: 'Għad hemm preżentazzjoni għaddejja. Tagħlaq xorta?',
  quit_yes: 'Agħlaq xorta',
  quit_no: 'Ibqa hawn',
  yes: 'Iva',
  no: 'Le',
};

export const SHORTCUTS = [
  ['⌘1', 'Home'],
  ['⌘2', 'Sekwenza'],
  ['⌘3', 'Preżentazzjoni'],
  ['⌘K', 'Mur fejn trid: screens u sekwenzi'],
  ['⌘,', 'Settings'],
  ['→  Space  PageDown', 'Slide li jmiss (preżentazzjoni)'],
  ['←  PageUp', 'Slide ta\' qabel'],
  ['B', 'Black screen'],
  ['Home  End', 'L-ewwel / l-aħħar slide'],
  ['P', 'Play / Pause tal-video'],
  ['Esc', 'Waqqaf il-preżentazzjoni · agħlaq dialog'],
];
