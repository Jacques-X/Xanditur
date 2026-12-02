//! The components folder (`<app data>/components`): the installed interface and the update bookkeeping.
//! The pure parts (reading `installed.json`, where the folder is) are in `xanditur-logic`; the update itself is
//! `release_update.rs`, the interface choice `ui_loader.rs`. The Node side (`scripts/lib/components.mjs`) writes
//! the same layout.
use std::path::PathBuf;
use tauri::AppHandle;
pub(crate) use xanditur_logic::components::{read_installed, Installed};

/// Bumped by hand whenever a Rust command is added or changes shape, so a separately installed interface can tell
/// whether this core understands it (`ui.json` → `needsCoreApi`; `scripts/lib/components.mjs` reads this line).
pub(crate) const CORE_API: u32 = 1; // 1: first release: presentations_*, files_exist, displays_list, output_*, remote_*, update_*, allow_*, reveal_in_finder, video_poster, export_show, import_show, find_files, convert_deck (all before the first release, so still 1)

pub(crate) fn components_base(app: &AppHandle) -> Option<PathBuf> {
    xanditur_logic::components::components_base_for(&app.config().identifier)
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Status {
    dir: Option<String>,
    installed: Installed,
    core_api: u32,
    /// The installed interface being served ("5"), or None for the one inside the app.
    ui: Option<String>,
    ui_bad: Vec<String>,
}

/// For Settings: what is installed and which interface is being served.
#[tauri::command]
pub(crate) fn components_status(app: AppHandle, ui: tauri::State<'_, crate::ui_loader::UiLoader>) -> Status {
    let base = components_base(&app);
    Status {
        installed: base.as_deref().map(read_installed).unwrap_or_default(),
        dir: base.map(|b| b.to_string_lossy().into_owned()),
        core_api: CORE_API,
        ui: ui.active.read().ok().and_then(|a| a.clone()),
        ui_bad: xanditur_logic::ui_choice::read_state(&ui.base).bad,
    }
}
