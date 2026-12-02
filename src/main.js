// Xanditur desktop app: entry point. The UI is Svelte 5; the Tauri commands it calls live in src-tauri/src (lib.rs).
// The same page serves two windows: the main one (App.svelte) and the output window (Output.svelte), which the app
// opens with `window.__XANDITUR_OUTPUT__` set (or `#output` in the browser mock).

import './styles/tokens.css';
import './styles/base.css';
import { mount } from 'svelte';

async function start() {
  // Dev only: open http://127.0.0.1:5173/?mock in a browser to click through every screen with sample data.
  if (import.meta.env.DEV && new URLSearchParams(location.search).has('mock')) {
    const { installMock } = await import('./lib/mock.js');
    installMock();
  }
  const output = globalThis.__XANDITUR_OUTPUT__ === true || location.hash === '#output';
  const target = document.getElementById('app');
  if (output) {
    const { default: Output } = await import('./views/Output.svelte');
    mount(Output, { target });
  } else {
    const { default: App } = await import('./App.svelte');
    mount(App, { target });
  }
}

start();
