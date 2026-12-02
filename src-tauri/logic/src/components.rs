//! The components folder: `<app data>/components/` holds the installed interface (`ui/<n>/`), the staged app,
//! `installed.json` (which interface is in use) and `pieces.json` (the fingerprints of what is installed).
//! The Node side (`scripts/lib/components.mjs`) writes the same layout.
use std::path::{Path, PathBuf};

/// What `installed.json` says. Unknown or malformed entries read as "not installed".
#[derive(Debug, Default, PartialEq, Clone, serde::Serialize)]
pub struct Installed {
    pub ui: Option<String>,
}

pub fn parse_installed(text: &str) -> Installed {
    let Ok(v) = serde_json::from_str::<serde_json::Value>(text) else {
        return Installed::default();
    };
    Installed { ui: v.get("ui").and_then(|s| s.as_str()).map(str::to_owned) }
}

pub fn read_installed(base: &Path) -> Installed {
    std::fs::read_to_string(base.join("installed.json"))
        .map(|t| parse_installed(&t))
        .unwrap_or_default()
}

/// `<app data>/components` for `os` ("macos" or anything else = XDG, for a dev machine), from the environment values.
pub fn base_for_os(os: &str, identifier: &str, home: Option<PathBuf>, xdg_data_home: Option<PathBuf>) -> Option<PathBuf> {
    let data = match os {
        "macos" => home?.join("Library").join("Application Support"),
        _ => xdg_data_home.or_else(|| home.map(|h| h.join(".local").join("share")))?,
    };
    Some(data.join(identifier).join("components"))
}

/// Worked out from the identifier alone, so it is known before the app exists (the interface is chosen while
/// the app is built). `XANDITUR_COMPONENTS_DIR` overrides it.
pub fn components_base_for(identifier: &str) -> Option<PathBuf> {
    if let Ok(v) = std::env::var("XANDITUR_COMPONENTS_DIR") {
        if !v.is_empty() {
            return Some(PathBuf::from(v));
        }
    }
    let os = if cfg!(target_os = "macos") { "macos" } else { "linux" };
    let var = |k: &str| std::env::var_os(k).filter(|v| !v.is_empty()).map(PathBuf::from);
    base_for_os(os, identifier, var("HOME"), var("XDG_DATA_HOME"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn installed_json_is_read_leniently() {
        assert_eq!(parse_installed(r#"{"ui":"3"}"#), Installed { ui: Some("3".into()) });
        assert_eq!(parse_installed("{oops"), Installed::default());
        assert_eq!(parse_installed(""), Installed::default());
        assert_eq!(parse_installed(r#"{"ui":7}"#), Installed::default());
    }

    #[test]
    fn the_components_folder_per_os() {
        let id = "app.xanditur.desktop";
        let p = |s: &str| Some(PathBuf::from(s));
        assert_eq!(
            base_for_os("macos", id, p("/Users/j"), None),
            p("/Users/j/Library/Application Support/app.xanditur.desktop/components")
        );
        assert_eq!(base_for_os("linux", id, p("/home/j"), p("/x")), p("/x/app.xanditur.desktop/components"));
        assert_eq!(base_for_os("linux", id, p("/home/j"), None), p("/home/j/.local/share/app.xanditur.desktop/components"));
        assert_eq!(base_for_os("macos", id, None, None), None);
    }
}
