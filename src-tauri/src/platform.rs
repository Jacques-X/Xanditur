//! What touches the Mac itself: "show in Finder", and the asset-protocol scope for files the user picked
//! outside `$HOME` and `/Volumes`.
use std::path::{Path, PathBuf};
use tauri::AppHandle;
use tauri::Manager;

/// Select `path` in Finder. The file is never changed.
pub(crate) fn reveal(path: &Path) -> Result<(), String> {
    if !path.exists() {
        return Err("Il-fajl ma nstabx.".into());
    }
    std::process::Command::new("/usr/bin/open")
        .arg("-R")
        .arg(path) // an argument, never part of a shell string
        .spawn()
        .map(|_| ())
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn reveal_in_finder(path: String) -> Result<(), String> {
    reveal(&PathBuf::from(path))
}

/// A folder path for the asset scope: absolute and existing.
pub(crate) fn check_folder(path: &str) -> Result<PathBuf, String> {
    let p = PathBuf::from(path);
    if !p.is_absolute() {
        return Err("Il-folder irid ikun path sħiħ.".into());
    }
    if !p.is_dir() {
        return Err("Il-folder ma nstabx.".into());
    }
    Ok(p)
}

/// Let the webview load the files of a folder the user picked (and its subfolders) through the asset protocol.
#[tauri::command]
pub(crate) fn allow_folder(app: AppHandle, path: String) -> Result<(), String> {
    let p = check_folder(&path)?;
    app.asset_protocol_scope().allow_directory(&p, true).map_err(|e| e.to_string())
}

/// Let the webview load one file the user picked (outside `$HOME` and `/Volumes`).
#[tauri::command]
pub(crate) fn allow_file(app: AppHandle, path: String) -> Result<(), String> {
    let p = PathBuf::from(&path);
    if !p.is_absolute() || !p.is_file() {
        return Err("Il-fajl ma nstabx.".into());
    }
    app.asset_protocol_scope().allow_file(&p).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_existing_absolute_folders_are_allowed() {
        assert!(check_folder("relative/dir").is_err());
        assert!(check_folder("/definitely/not/here").is_err());
        assert!(check_folder(&std::env::temp_dir().to_string_lossy()).is_ok());
    }
}
