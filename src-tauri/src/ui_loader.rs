//! Serving the interface from the components folder.
//!
//! An installed interface (`<components>/ui/<n>/`, put there by an in-app update or `npm run build:local`) is served
//! instead of the one embedded in the app. This wraps Tauri's own asset store, so the page keeps its address
//! (`tauri://localhost`): saved settings, IPC permissions, the `asset:` protocol and the CSP are unchanged. The
//! choice rules (which version, the "never reported ready" safety net) are in `xanditur_logic::ui_choice`.
use crate::components::{read_installed, CORE_API};
use std::borrow::Cow;
use std::path::PathBuf;
use std::sync::{Arc, RwLock};
use tauri::utils::assets::{AssetKey, AssetsIter, CspHash};
use tauri::{Assets, Runtime};
use xanditur_logic::ui_choice::{choose, read_state, safe_join, write_state};

/// Tauri's asset store with an optional folder in front of it.
pub(crate) struct LayeredAssets<R: Runtime> {
    inner: Box<dyn Assets<R>>,
    root: Arc<RwLock<Option<PathBuf>>>,
}

impl<R: Runtime> LayeredAssets<R> {
    pub(crate) fn new(inner: Box<dyn Assets<R>>, root: Arc<RwLock<Option<PathBuf>>>) -> Self {
        Self { inner, root }
    }
    fn root(&self) -> Option<PathBuf> {
        self.root.read().ok().and_then(|g| g.clone())
    }
}

impl<R: Runtime> Assets<R> for LayeredAssets<R> {
    fn setup(&self, app: &tauri::App<R>) {
        self.inner.setup(app);
    }

    fn get(&self, key: &AssetKey) -> Option<Cow<'_, [u8]>> {
        match self.root() {
            // An installed interface is served alone: never a mix with the embedded one.
            Some(root) => {
                let path = safe_join(&root, key.as_ref())?;
                path.is_file().then(|| std::fs::read(path).ok().map(Cow::Owned))?
            }
            None => self.inner.get(key),
        }
    }

    fn iter(&self) -> Box<AssetsIter<'_>> {
        self.inner.iter()
    }

    fn csp_hashes(&self, html_path: &AssetKey) -> Box<dyn Iterator<Item = CspHash<'_>> + '_> {
        // Installed pages must not need inline scripts (build:local checks), so no hashes.
        if self.root().is_some() {
            Box::new(std::iter::empty())
        } else {
            self.inner.csp_hashes(html_path)
        }
    }
}

/// A stand-in while the real store is moved into [`LayeredAssets`].
pub(crate) struct NoAssets;
impl<R: Runtime> Assets<R> for NoAssets {
    fn get(&self, _: &AssetKey) -> Option<Cow<'_, [u8]>> {
        None
    }
    fn iter(&self) -> Box<AssetsIter<'_>> {
        Box::new(std::iter::empty())
    }
    fn csp_hashes(&self, _: &AssetKey) -> Box<dyn Iterator<Item = CspHash<'_>> + '_> {
        Box::new(std::iter::empty())
    }
}

/// Managed state: the components folder and which interface is being served.
pub(crate) struct UiLoader {
    pub(crate) base: PathBuf,
    pub(crate) root: Arc<RwLock<Option<PathBuf>>>,
    pub(crate) active: RwLock<Option<String>>,
}

impl UiLoader {
    /// Pick the interface for this launch (or reload) and point the asset store at it.
    pub(crate) fn select(&self) -> Option<String> {
        let installed = read_installed(&self.base);
        let mut state = read_state(&self.base);
        let chosen = choose(&self.base, &installed, &mut state, CORE_API);
        write_state(&self.base, &state);
        if let Ok(mut r) = self.root.write() {
            *r = chosen.as_ref().map(|v| self.base.join("ui").join(v));
        }
        if let Ok(mut a) = self.active.write() {
            *a = chosen.clone();
        }
        chosen
    }
}

/// Called by the interface once it has drawn: this version is good.
#[tauri::command]
pub(crate) fn interface_ready(ui: tauri::State<'_, UiLoader>) {
    let mut state = read_state(&ui.base);
    if state.trying.is_some() {
        state.trying = None;
        write_state(&ui.base, &state);
    }
}

/// Switch to the newest installed interface and reload the window (after an update or `npm run build:local`).
#[tauri::command]
pub(crate) fn reload_interface(ui: tauri::State<'_, UiLoader>, window: tauri::WebviewWindow) -> Result<Option<String>, String> {
    let chosen = ui.select();
    window.eval("window.location.reload()").map_err(|e| e.to_string())?;
    Ok(chosen)
}
