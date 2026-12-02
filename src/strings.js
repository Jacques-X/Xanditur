// Every user-visible string, in Maltese with the English technical terms (PDF, video, slide, output, Wi-Fi).
// Keep the register of Banditur: short, friendly, no filler.

// ── Plain-language errors ─────────────────────────────────────────────────────
// Turns raw technical errors into a plain Maltese sentence, keeping the original text in brackets for support.
export function friendlyError(raw) {
  const m = String(raw ?? '').trim();
  if (!m) return 'Xi ħaġa marret ħażin. Erġa\' pprova.';
  const low = m.toLowerCase();
  let nice = '';
  if (/failed to fetch|networkerror|load failed|network request failed/.test(low)) nice = 'Ma stajniex nikkonnettjaw. Iċċekkja l-internet u erġa\' pprova.';
  else if (/no such file|not found|enoent|\b404\b/.test(low)) nice = 'Ma nstabx il-fajl. Jista\' jkun li tbiddel jew tneħħa.';
  else if (/permission denied|operation not permitted|\b403\b/.test(low)) nice = 'M\'għandekx permess għal dan.';
  else if (/address already in use|eaddrinuse/.test(low)) nice = 'Il-port diġà qed jintuża. Erġa\' pprova.';
  else if (/\b429\b|rate limit/.test(low)) nice = 'Wisq talbiet f\'daqqa. Stenna ftit u erġa\' pprova.';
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
  intro: 'Kull slide huwa fajl: PDF, ritratt jew video. Waqqa\' l-fajls mill-Finder fi sekwenza u ippreżenta.',
  new: 'Sekwenza ġdida',
  newName: 'Sekwenza bla isem',
  empty: 'Għad m\'hemm l-ebda sekwenza.',
  emptyHint: 'Oħloq waħda u waqqa\' fiha l-fajls mill-Finder.',
  open: 'Iftaħ',
  duplicate: 'Duplika',
  copyOf: name => `${name} (kopja)`,
  remove: 'Neħħi',
  removed: name => `“${name}” tneħħiet.`,
  undo: 'Undo',
  restored: name => `“${name}” raġġet lura.`,
  slides: n => (n === 1 ? '1 slide' : `${n} slides`),
  files: n => (n === 1 ? '1 fajl' : `${n} fajls`),
  saveFailed: 'Ma stajtx nsalva s-sekwenza.',
  loadFailed: 'Ma stajtx naqra s-sekwenzi.',
};

// ── Sekwenza: the playlist ────────────────────────────────────────────────────
export const SK = {
  name: 'Isem is-sekwenza',
  addFiles: 'Żid fajls…',
  pickTitle: 'Agħżel fajls',
  pickFilter: 'PDF, ritratti u videos',
  present: 'Ippreżenta',
  dropHere: 'Waqqa\' hawn il-fajls',
  dropHint: 'PDF (slide għal kull paġna), JPG, PNG, WEBP, GIF, MP4, MOV, M4V',
  empty: 'Is-sekwenza hija vojta.',
  emptyHint: 'Waqqa\' PDF, ritratti jew videos mill-Finder, jew agħfas “Żid fajls…”.',
  skipped: n => (n === 1 ? '1 fajl ma jintużax (PDF, JPG, PNG, WEBP, GIF, MP4, MOV, M4V biss).' : `${n} fajls ma jintużawx (PDF, JPG, PNG, WEBP, GIF, MP4, MOV, M4V biss).`),
  added: n => (n === 1 ? '1 fajl miżjud.' : `${n} fajls miżjuda.`),
  missing: 'Il-fajl ma nstabx fil-post tiegħu.',
  missingShort: 'nieqes',
  missingCount: n => (n === 1 ? '1 fajl nieqes' : `${n} fajls nieqsa`),
  pages: n => (n === 1 ? '1 paġna' : `${n} paġni`),
  pdfBroken: 'Ma stajtx naqra l-PDF.',
  kind: { pdf: 'PDF', image: 'Ritratt', video: 'Video' },
  up: 'Għolli',
  down: 'Niżżel',
  grip: 'Karr biex tbiddel l-ordni (jew Alt+↑ / Alt+↓)',
  duplicate: 'Duplika',
  remove: 'Neħħi',
  options: 'Għażliet',
  reveal: 'Uri fil-Finder',
  notes: 'Noti',
  notesHint: 'Jidhru biss fil-preżentatur u fuq it-telefon.',
  auto: 'Avanza waħdu wara (sekondi)',
  autoOff: 'Mhux avvanzat',
  autoplay: 'Jibda waħdu',
  loop: 'Iddawwar (loop)',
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
  elapsed: 'Ħin',
  clock: 'Arloġġ',
  notes: 'Noti',
  noNotes: 'Ebda noti.',
  prev: 'Qabel',
  nextBtn: 'Li jmiss',
  black: 'Iswed',
  blackOn: 'Aqleb lura',
  play: 'Play',
  pause: 'Pause',
  stop: 'Waqqaf',
  stopAsk: 'Twaqqaf il-preżentazzjoni?',
  stopYes: 'Waqqaf',
  stopNo: 'Kompli',
  videoOnOutput: 'Il-video jdoqq fl-output biss.',
  blocked: 'Il-video ma bediex waħdu. Agħfas Play.',
  outputOn: name => `Output: ${name}`,
  outputWindow: 'Output f\'tieqa (display wieħed biss)',
  outputFailed: 'Ma stajtx niftaħ l-output.',
  missingSlide: 'Fajl nieqes',
  filmstrip: 'Slides',
  keys: '→ Space PageDown: li jmiss · ← PageUp: qabel · B: iswed · Home/End · Esc: waqqaf',
  allowFailed: 'Ma stajtx nippermetti l-fajl.',
};

// ── Output window ─────────────────────────────────────────────────────────────
export const OUT = {
  missing: 'Il-fajl ma nstabx.',
  broken: 'Ma stajtx nuri dan il-fajl.',
};

// ── Remote (phone) ────────────────────────────────────────────────────────────
export const RM = {
  title: 'Ixxandir',
  toggle: 'Ixxandir (remote tat-telefon)',
  on: 'Ixxandir mixgħul',
  off: 'Ixxandir mitfi',
  scan: 'Skennja l-QR code bit-telefon. It-telefon irid ikun fuq l-istess Wi-Fi.',
  url: 'Jew iftaħ din il-link fuq it-telefon:',
  phones: n => (n === 0 ? 'Ebda telefon konness.' : n === 1 ? '1 telefon konness.' : `${n} telefons konnessi.`),
  noNetwork: 'Ma nstabx network lokali. Qabbad il-Wi-Fi u erġa\' pprova.',
  failed: 'Ma stajtx nibda x-xandir.',
  copy: 'Ikkopja l-link',
  copied: 'Il-link ġie kkupjat.',
  only: 'Jaħdem biss waqt il-preżentazzjoni, fuq in-network lokali, bil-link li fih it-token.',
  firewall: 'Jekk il-Mac jistaqsi dwar “incoming connections”, agħżel Permetti.',
};

// ── Settings ──────────────────────────────────────────────────────────────────
export const ST = {
  title: 'Settings',
  sections: [['output', 'Output'], ['dehra', 'Dehra'], ['aggornamenti', 'Aġġornamenti'], ['shortcuts', 'Shortcuts']],
  outputTitle: 'Output',
  display: 'Display tal-output',
  displayAuto: 'Awtomatiku (id-display li mhux dak ewlieni)',
  displayHelp: 'L-output jimtela l-iskrin kollu tad-display magħżul. B\'display wieħed biss jiftaħ f\'tieqa.',
  refresh: 'Aġġorna l-lista',
  fade: 'Crossfade bejn is-slides',
  fadeOff: 'Mingħajr (0 ms)',
  fadeOn: 'Ħafif (200 ms)',
  remotePort: 'Port tar-remote',
  remotePortValue: 'Awtomatiku: jinbidel kull darba li tibda x-xandir.',
  dehra: 'Dehra',
  theme: { system: 'Tas-sistema', light: 'Dawl', dark: 'Skur' },
  version: 'Verżjoni',
  components: 'Komponenti',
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
  title:        'Aġġornamenti',
  check:        'Iċċekkja issa',
  checking:     'Qed niċċekkja…',
  update:       'Aġġorna',
  updating:     'Qed jaġġorna…',
  restart_now:  'Erġa’ ibda biex tispiċċa',
  not_set_up:   'L-aġġornament awtomatiku jaħdem biss mill-app installata (Xanditur.app), mhux minn “tauri dev”.',
  up_to_date:   'Imġedded: għandek l-aħħar verżjoni.',
  available:    v => `Verżjoni ${v} hija lesta biex tinżel.`,
  pending:      'L-aġġornament tniżżel. Erġa’ ibda l-app biex jispiċċa.',
  offline:      'Ma stajtx nilħaq GitHub. Iċċekkja l-internet.',
  versions:     (cur, latest) => (latest && latest !== cur ? `Verżjoni ${cur} → ${latest}` : `Verżjoni ${cur}`),
  notes:        'X’inbidel',
  size:         bytes => `Download: ${bytes}`,
  piece:        { ui: 'interface', core: 'app' },
  downloading:  (piece, pct) => `Qed jinżel: ${piece}${Number.isFinite(pct) ? ` ${Math.round(pct)}%` : ''}…`,
  installing:   'Qed jinstalla…',
  busy_work:    'Stenna li tintemm il-preżentazzjoni li għaddejja.',
  busy_update:  'Aġġornament ieħor diġà għaddej.',
  confirm_core: 'Xanditur se jingħalaq għal ftit sekondi u jerġa’ jinfetaħ waħdu bil-verżjoni l-ġdida. Tagħfasx xejn sakemm jerġa’ jinfetaħ.',
  confirm_yes:  'Aġġorna u erġa’ ibda',
  confirm_no:   'Mhux issa',
  done_ok:      v => `Xanditur ġie aġġornat${v ? ` għal ${v}` : ''}.`,
  done_ok_ui:   v => `Xanditur ġie aġġornat${v ? ` għal ${v}` : ''}. L-interface l-ġdida qed tinġarr.`,
  done_bad:     msg => `L-aġġornament falla: ${msg}`,
  failed_title: 'L-aħħar aġġornament falla',
  log_hint:     'Il-log: update.log fil-folder tal-komponenti (Settings → Aġġornamenti → Komponenti).',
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
  ['B', 'Skrin iswed'],
  ['Home  End', 'L-ewwel / l-aħħar slide'],
  ['P', 'Play / Pause tal-video'],
  ['Esc', 'Waqqaf il-preżentazzjoni · agħlaq dijalogu'],
];
