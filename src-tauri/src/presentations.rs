//! Presentations as JSON files in `<app data>/presentations/` (`xanditur_logic::store` does the work). Only that
//! folder is written to: the files a presentation names are never copied, moved or changed.
use serde_json::Value;
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

fn dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().app_data_dir().map(|d| d.join("presentations")).map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) async fn presentations_list(app: AppHandle) -> Result<Vec<Value>, String> {
    let d = dir(&app)?;
    tauri::async_runtime::spawn_blocking(move || xanditur_logic::store::list(&d)).await.map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) async fn presentation_save(app: AppHandle, id: String, data: Value) -> Result<(), String> {
    let d = dir(&app)?;
    tauri::async_runtime::spawn_blocking(move || xanditur_logic::store::save(&d, &id, &data)).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub(crate) async fn presentation_delete(app: AppHandle, id: String) -> Result<(), String> {
    let d = dir(&app)?;
    tauri::async_runtime::spawn_blocking(move || xanditur_logic::store::delete(&d, &id)).await.map_err(|e| e.to_string())?
}

/// For each path: is the file there now?
#[tauri::command]
pub(crate) async fn files_exist(paths: Vec<String>) -> Result<Vec<bool>, String> {
    tauri::async_runtime::spawn_blocking(move || xanditur_logic::store::files_exist(&paths)).await.map_err(|e| e.to_string())
}
