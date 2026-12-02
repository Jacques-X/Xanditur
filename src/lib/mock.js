// Dev only (`npm run dev` → http://127.0.0.1:5173/?mock): stands in for the Tauri commands so every screen can be
// clicked through in a browser, with sample data. Never part of the app: main.js loads it only when `import.meta.env.DEV`.
// Open the output window with the presenter's Ippreżenta button: it opens a second tab (`?mock#output`); the two tabs
// talk through a BroadcastChannel.
import { setMock } from './tauri.js';

const LS = 'xanditur_mock_presentations';
const bc = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('xanditur-mock') : null;
const listeners = new Map();   // event → Set<handler>
const dropHandlers = new Set();

if (bc) bc.onmessage = (m) => { const { event, payload } = m.data || {}; listeners.get(event)?.forEach((h) => h(payload)); };

const read = () => { try { const v = JSON.parse(localStorage.getItem(LS) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
const write = (list) => localStorage.setItem(LS, JSON.stringify(list));

/** A small valid PDF with one text line per page (offsets are computed, so a real reader can open it). */
export function makePdf(lines) {
  const objs = [];
  const n = lines.length;
  objs.push('<< /Type /Catalog /Pages 2 0 R >>');
  objs.push(`<< /Type /Pages /Kids [${lines.map((_, i) => `${4 + i * 2} 0 R`).join(' ')}] /Count ${n} >>`);
  objs.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  lines.forEach((text, i) => {
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 960 540] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`);
    const stream = `0.5 0 0.15 rg 0 0 960 540 re f 1 1 1 rg BT /F1 56 Tf 70 270 Td (${text.replace(/[()\\]/g, '')}) Tj ET`;
    objs.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  });
  let out = '%PDF-1.4\n';
  const offsets = [];
  objs.forEach((o, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return out;
}

// A PNG drawn on a canvas (WebKit's createImageBitmap does not accept SVG, so an SVG sample never shows).
const svg = (label, hue) => {
  const c = document.createElement('canvas'); c.width = 1600; c.height = 900;
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 1600, 900);
  g.addColorStop(0, `hsl(${hue} 55% 38%)`); g.addColorStop(1, `hsl(${(hue + 40) % 360} 55% 18%)`);
  x.fillStyle = g; x.fillRect(0, 0, 1600, 900);
  x.fillStyle = '#fff'; x.font = '700 120px -apple-system, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(label, 800, 450);
  return c.toDataURL('image/png');
};

const SAMPLES = {
  '/Mock/Festa.pdf': () => `data:application/pdf;base64,${btoa(makePdf(['Festa - paġna 1', 'Festa - paġna 2', 'Festa - paġna 3']))}`,
  '/Mock/Banda.png': () => svg('Banda', 340),
  '/Mock/Marc.jpg': () => svg('Marċ', 200),
  '/Mock/Video.mp4': () => '',
  '/Mock/Nieqes.png': () => '',
};

function seed() {
  if (read().length) return;
  const now = Date.now();
  const it = (id, path, extra = {}) => ({ id, path, name: path.split('/').pop(), kind: path.endsWith('.pdf') ? 'pdf' : path.endsWith('.mp4') ? 'video' : 'image', pages: path.endsWith('.pdf') ? 3 : 0, notes: '', auto: 0, video: { autoplay: true, loop: false, atEnd: 'wait' }, ...extra });
  write([{ id: 'smock1', name: 'Festa San Ġużepp', created: now - 86400000, updated: now - 3600000, items: [
    it('i1', '/Mock/Festa.pdf', { notes: 'Merħba lil kulħadd.\nIssemma l-banda.' }),
    it('i2', '/Mock/Banda.png', { auto: 5 }),
    it('i3', '/Mock/Video.mp4', { video: { autoplay: true, loop: false, atEnd: 'next' } }),
    it('i4', '/Mock/Marc.jpg'),
    it('i5', '/Mock/Nieqes.png'),
  ] }]);
}

const QR = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><path d="M0 0h8v8H0z" fill="#fff"/><path d="M1 1h2v2H1zM5 1h2v2H5zM1 5h2v2H1zM4 4h1v1H4zM6 5h1v2H6z"/></svg>';

const handlers = {
  presentations_list: () => read(),
  presentation_save: ({ id, data }) => { const l = read().filter((p) => p.id !== id); l.push({ ...data, id }); write(l); },
  presentation_delete: ({ id }) => write(read().filter((p) => p.id !== id)),
  files_exist: ({ paths }) => paths.map((p) => !/Nieqes/.test(p)),
  allow_file: () => null,
  allow_folder: () => null,
  export_show: ({ show }) => ({ folder: `/Mock/Export/${show.name}`, copied: show.items.length, missing: [] }),
  import_show: () => ({ name: 'Importata', items: [{ path: '/Mock/Banda.png' }, { path: '/Mock/Festa.pdf', pages: 3 }] }),
  find_files: () => ({ 'nieqes.png': '/Mock/Banda.png' }),
  convert_deck: () => '/Mock/Festa.pdf',
  reveal_in_finder: ({ path }) => console.info('[mock] reveal', path),
  displays_list: () => [
    { key: 'Built-in@0,0', name: 'Built-in Retina', x: 0, y: 0, width: 1512, height: 982, scale: 2, main: true },
    { key: 'Projector@1512,0', name: 'Projector', x: 1512, y: 0, width: 1920, height: 1080, scale: 1, main: false },
  ],
  output_open: () => { window.open(`${location.pathname}?mock#output`, 'xanditur-output', 'width=960,height=540'); },
  output_close: () => { bc?.postMessage({ event: 'output://close', payload: null }); },
  remote_start: () => ({ url: 'http://192.168.1.20:5050/?t=mocktoken', ip: '192.168.1.20', port: 5050, qr: QR, hasNetwork: true }),
  remote_stop: () => null,
  remote_status: () => ({ running: true, clients: 1 }),
  remote_publish: () => null,
  remote_set_thumb: () => null,
  remote_clear_thumbs: () => null,
  update_status: () => ({ configured: true, current: '1.0.0', latest: '1.0.1', notes: 'Sekwenza: ordni aħjar.', available: true, pieces: { ui: true, core: false }, bytes: 4_000_000, pending: false, busy: false, fetchError: null, lastResult: null }),
  update_install: () => ({ restart: false, ui: true }),
  update_restart: () => null,
  update_clear_result: () => null,
  components_status: () => ({ dir: '~/Library/Application Support/app.xanditur.desktop/components', installed: { ui: '2' }, coreApi: 1, ui: '2', uiBad: [] }),
  reload_interface: () => location.reload(),
  interface_ready: () => null,
};

export function installMock() {
  seed();
  setMock({
    invoke: async (cmd, args) => {
      const h = handlers[cmd];
      if (!h) throw new Error(`[mock] ${cmd} is not implemented`);
      return h(args || {});
    },
    listen: async (event, handler) => {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(handler);
      return () => listeners.get(event)?.delete(handler);
    },
    emit: async (event, payload) => {
      bc?.postMessage({ event, payload });
      listeners.get(event)?.forEach((h) => h(payload));   // this tab too
    },
    fileSrc: (path) => (SAMPLES[path] ? SAMPLES[path]() : path),
    openDialog: async () => ['/Mock/Marc.jpg', '/Mock/Banda.png'],
    onDragDrop: (handler) => {
      dropHandlers.add(handler);
      const over = (e) => { e.preventDefault(); handler({ type: 'over', paths: [] }); };
      const drop = (e) => { e.preventDefault(); handler({ type: 'drop', paths: [...(e.dataTransfer?.files || [])].map((f) => `/Mock/${f.name}`) }); };
      window.addEventListener('dragover', over); window.addEventListener('drop', drop);
      return () => { dropHandlers.delete(handler); window.removeEventListener('dragover', over); window.removeEventListener('drop', drop); };
    },
  });
  window.mockDrop = (paths) => dropHandlers.forEach((h) => h({ type: 'drop', paths }));   // in the console: mockDrop(['/Mock/Festa.pdf'])
}
