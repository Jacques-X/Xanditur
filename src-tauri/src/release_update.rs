//! In-app updates from GitHub releases (Settings → Aġġornamenti). Mac only; no clone, no toolchain.
//!
//! A tag `vX.Y.Z` makes `.github/workflows/release.yml` build and publish `manifest.json`, `ui.zip` and
//! `Xanditur.app.zip` (see `scripts/release-pack.mjs`). This module reads the manifest of the latest release,
//! compares it with `<components>/pieces.json` (the fingerprints of what is installed here; `build:local` writes it
//! too), and downloads only the pieces that differ:
//!   * the interface is extracted into `<components>/ui/<n>/` and switched on through `installed.json`; it reloads
//!     without a restart;
//!   * the app core is staged in `<components>/staged-app/` together with `pieces.next.json`; `update_restart` then
//!     starts a small detached shell script that waits for this process, swaps the bundle, writes the result and
//!     reopens the app. Until then the running app is untouched, so a failed download changes nothing.
//! The rules (versions, manifest, which pieces, the helper script) are pure and tested in `xanditur_logic::release`.
//! See README → Build internals → In-app updates and DECISIONS.md (2026-12-02).
use crate::components::{components_base, CORE_API};
use serde::Serialize;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tauri::{AppHandle, Emitter};
use xanditur_logic::release::*;

/// The running app's version (Cargo.toml, kept equal to tauri.conf.json and package.json).
const APP_VERSION: &str = env!("CARGO_PKG_VERSION");

const BUSY: &str = "Aġġornament ieħor diġà għaddej.";
const UP_TO_DATE: &str = "Diġà imġedded.";
const NOT_BUNDLE: &str = "L-app mhix qed taħdem minn Xanditur.app, għalhekk ma tistax taġġorna ruħha hawn.";
const NOTHING_STAGED: &str = "M'hemm ebda app ġdida lesta biex tinbidel. Agħfas Aġġorna mill-ġdid.";
const UNZIP_FAILED: &str = "Ma stajtx niftaħ il-fajl imniżżel. Erġa' pprova.";

const STAGED: &str = "staged-app";
const PIECES: &str = "pieces.json";
const PIECES_NEXT: &str = "pieces.next.json";
const RESULT: &str = "update-result.json";

/// An install is running (one at a time).
static INSTALLING: AtomicBool = AtomicBool::new(false);

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Status {
    /// The app runs from a .app bundle, so it can replace itself (false in `tauri dev`).
    configured: bool,
    current: String,
    latest: Option<String>,
    notes: String,
    available: bool,
    pieces: Changed,
    /// Download size of the pieces to fetch.
    bytes: u64,
    /// A new app is staged and waits for a restart.
    pending: bool,
    /// An install is running now.
    busy: bool,
    fetch_error: Option<String>,
    last_result: Option<serde_json::Value>,
}

#[derive(Debug, Serialize)]
pub(crate) struct Outcome {
    /// The app core changed: `update_restart` must follow.
    restart: bool,
    /// The interface changed: reload it (when no restart follows).
    ui: bool,
}

// ── Files ─────────────────────────────────────────────────────────────────────

fn base_of(app: &AppHandle) -> Result<PathBuf, String> {
    components_base(app).ok_or_else(|| "Ma nstabx il-folder tal-komponenti.".to_string())
}

fn read_recorded(path: &Path) -> Recorded {
    std::fs::read_to_string(path).map(|t| parse_recorded(&t)).unwrap_or_default()
}

/// Write JSON beside the target, then rename (never half-written).
fn write_json_atomic(path: &Path, value: &serde_json::Value) -> Result<(), String> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let tmp = path.with_extension("json.tmp");
    let text = serde_json::to_string_pretty(value).map_err(|e| e.to_string())?;
    std::fs::write(&tmp, format!("{text}\n")).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, path).map_err(|e| e.to_string())
}

fn write_recorded(path: &Path, rec: &Recorded) -> Result<(), String> {
    write_json_atomic(path, &serde_json::to_value(rec).map_err(|e| e.to_string())?)
}

/// A staged app is there: `staged-app/Xanditur.app/Contents/MacOS`.
fn staged_ok(base: &Path) -> bool {
    base.join(STAGED).join("Xanditur.app").join("Contents").join("MacOS").is_dir()
}

fn read_last_result(base: &Path) -> Option<serde_json::Value> {
    serde_json::from_str(&std::fs::read_to_string(base.join(RESULT)).ok()?).ok()
}

fn dir_names(dir: &Path) -> Vec<String> {
    std::fs::read_dir(dir).into_iter().flatten().flatten().filter_map(|e| e.file_name().to_str().map(str::to_owned)).collect()
}

/// `installed.json` as an object (anything else reads as empty), so other keys are kept.
fn read_installed_value(base: &Path) -> serde_json::Map<String, serde_json::Value> {
    std::fs::read_to_string(base.join("installed.json"))
        .ok()
        .and_then(|t| serde_json::from_str::<serde_json::Value>(&t).ok())
        .and_then(|v| v.as_object().cloned())
        .unwrap_or_default()
}

/// Unpack a zip with ditto (keeps permissions and the symlinks of a .app). `dest` is emptied first.
fn extract(zip: &Path, dest: &Path) -> Result<(), String> {
    let _ = std::fs::remove_dir_all(dest);
    std::fs::create_dir_all(dest).map_err(|e| e.to_string())?;
    let ok = Command::new("/usr/bin/ditto")
        .args(["-x", "-k"])
        .arg(zip)
        .arg(dest)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .map(|s| s.success())
        .unwrap_or(false);
    if !ok {
        let _ = std::fs::remove_dir_all(dest);
        return Err(UNZIP_FAILED.to_string());
    }
    Ok(())
}

/// Install the interface zip as `<base>/ui/<n>/` and switch `installed.json` to it (last). Older versions are
/// pruned except the previous one, as in scripts/lib/components.mjs.
fn install_ui(base: &Path, zip: &Path, core_api: u32) -> Result<(), String> {
    let parent = base.join("ui");
    std::fs::create_dir_all(&parent).map_err(|e| e.to_string())?;
    let mut installed = read_installed_value(base);
    let previous = installed.get("ui").and_then(|v| v.as_str()).map(str::to_owned);
    let n = next_slot(&dir_names(&parent), previous.as_deref().and_then(|p| p.parse().ok()));
    let target = parent.join(n.to_string());
    let partial = parent.join(format!("{n}.partial"));

    extract(zip, &partial)?;
    if !partial.join("index.html").is_file() {
        let _ = std::fs::remove_dir_all(&partial);
        return Err(BAD_FILE.to_string());
    }
    let meta = serde_json::json!({ "version": n.to_string(), "needsCoreApi": core_api });
    std::fs::write(partial.join("ui.json"), format!("{meta}\n")).map_err(|e| e.to_string())?;
    let _ = std::fs::remove_dir_all(&target);
    std::fs::rename(&partial, &target).map_err(|e| e.to_string())?;

    installed.insert("ui".to_string(), serde_json::json!(n.to_string()));
    write_json_atomic(&base.join("installed.json"), &serde_json::Value::Object(installed))?;

    let current = n.to_string();
    for name in prune_names(&dir_names(&parent), &current, previous.as_deref()) {
        let _ = std::fs::remove_dir_all(parent.join(name));
    }
    Ok(())
}

/// Unpack the app zip into `staged-app/`, replacing an older stage.
fn stage_app(base: &Path, zip: &Path) -> Result<(), String> {
    let partial = base.join(format!("{STAGED}.partial"));
    extract(zip, &partial)?;
    if !partial.join("Xanditur.app").join("Contents").join("MacOS").is_dir() {
        let _ = std::fs::remove_dir_all(&partial);
        return Err(BAD_FILE.to_string());
    }
    let staged = base.join(STAGED);
    let _ = std::fs::remove_dir_all(&staged);
    std::fs::rename(&partial, &staged).map_err(|e| e.to_string())
}

// ── The manifest ──────────────────────────────────────────────────────────────

fn fetch_manifest() -> Result<Manifest, String> {
    let agent = ureq::AgentBuilder::new().timeout(Duration::from_secs(30)).build();
    let resp = match agent.get(&manifest_url()).set("User-Agent", "Xanditur").call() {
        Ok(r) => r,
        Err(ureq::Error::Status(404, _)) => return Err(NO_RELEASE.to_string()),
        Err(ureq::Error::Status(code, _)) => return Err(format!("GitHub wieġeb {code}.")),
        Err(_) => return Err(OFFLINE.to_string()),
    };
    let mut body = String::new();
    resp.into_reader().take(1 << 20).read_to_string(&mut body).map_err(|_| OFFLINE.to_string())?;
    parse_manifest(&body)
}

// ── Status ────────────────────────────────────────────────────────────────────

fn status_blocking(base: &Path, configured: bool) -> Status {
    let mut s = Status {
        configured,
        current: APP_VERSION.to_string(),
        busy: INSTALLING.load(Ordering::SeqCst),
        last_result: read_last_result(base),
        ..Default::default()
    };
    if !configured {
        return s;
    }
    let rec = read_recorded(&base.join(PIECES));
    let next = read_recorded(&base.join(PIECES_NEXT));
    s.current = effective_current(APP_VERSION, &rec.version);
    s.pending = is_pending(&next, staged_ok(base), APP_VERSION);
    match fetch_manifest() {
        Ok(m) => {
            s.latest = Some(m.version.clone());
            s.notes = m.notes.clone();
            // With a new app staged, what is left to do is the restart.
            if !s.pending {
                if let Some(ch) = wanted_pieces(&m, &rec, &s.current) {
                    s.available = true;
                    s.pieces = ch;
                    s.bytes = download_bytes(&m, &ch);
                }
            }
        }
        Err(e) => s.fetch_error = Some(e),
    }
    s
}

#[tauri::command]
pub(crate) async fn update_status(app: AppHandle) -> Result<Status, String> {
    let base = base_of(&app)?;
    let configured = std::env::current_exe().map(|e| installed_location(&e)).unwrap_or(false);
    tauri::async_runtime::spawn_blocking(move || status_blocking(&base, configured)).await.map_err(|e| e.to_string())
}

// ── Install ───────────────────────────────────────────────────────────────────

struct InstallGuard;

impl InstallGuard {
    fn take() -> Result<InstallGuard, String> {
        if INSTALLING.swap(true, Ordering::SeqCst) {
            Err(BUSY.to_string())
        } else {
            Ok(InstallGuard)
        }
    }
}

impl Drop for InstallGuard {
    fn drop(&mut self) {
        INSTALLING.store(false, Ordering::SeqCst);
    }
}

fn emit_progress(app: &AppHandle, piece: &str, pct: f64) {
    app.emit("update://progress", serde_json::json!({ "piece": piece, "pct": pct })).ok();
}

/// Download one asset into `downloads/` and check its size and checksum.
fn fetch_piece(app: &AppHandle, m: &Manifest, piece: &str, info: &PieceInfo, downloads: &Path) -> Result<PathBuf, String> {
    let url = asset_url(REPO, &m.tag, &info.asset);
    let part = downloads.join(format!("{}.part", info.asset));
    let mut last = -1.0;
    emit_progress(app, piece, 0.0);
    xanditur_logic::download::download(&url, &part, info.bytes, &mut |frac| {
        let pct = (frac * 100.0).round();
        if pct != last {
            last = pct;
            emit_progress(app, piece, pct);
        }
    })?;
    verify_file(&part, info.bytes, &info.sha256)?;
    Ok(part)
}

fn install_blocking(app: &AppHandle, base: &Path) -> Result<Outcome, String> {
    let _guard = InstallGuard::take()?;
    let rec = read_recorded(&base.join(PIECES));
    let next = read_recorded(&base.join(PIECES_NEXT));
    if is_pending(&next, staged_ok(base), APP_VERSION) {
        return Ok(Outcome { restart: true, ui: false });
    }
    let m = fetch_manifest()?;
    let current = effective_current(APP_VERSION, &rec.version);
    let ch = wanted_pieces(&m, &rec, &current).ok_or_else(|| UP_TO_DATE.to_string())?;

    let downloads = base.join("downloads");
    let _ = std::fs::remove_dir_all(&downloads);
    std::fs::create_dir_all(&downloads).map_err(|e| e.to_string())?;
    let result = (|| -> Result<(), String> {
        if ch.ui {
            let zip = fetch_piece(app, &m, "ui", &m.pieces.ui, &downloads)?;
            install_ui(base, &zip, m.core_api)?;
        }
        if ch.core {
            let zip = fetch_piece(app, &m, "core", &m.pieces.core, &downloads)?;
            stage_app(base, &zip)?;
        }
        Ok(())
    })();
    let _ = std::fs::remove_dir_all(&downloads);
    result?;

    let new_rec = Recorded { version: m.version.clone(), ui: m.pieces.ui.fingerprint.clone(), core: m.pieces.core.fingerprint.clone() };
    if ch.core {
        // Recorded for real only when the helper has swapped the app in.
        write_recorded(&base.join(PIECES_NEXT), &new_rec)?;
    } else {
        write_recorded(&base.join(PIECES), &new_rec)?;
        let _ = std::fs::remove_file(base.join(PIECES_NEXT));
        let _ = std::fs::remove_dir_all(base.join(STAGED));
    }
    Ok(Outcome { restart: ch.core, ui: ch.ui })
}

/// Download and install the pieces that changed. Progress arrives as `update://progress` `{ piece, pct }`.
/// → `{ restart, ui }`: when `restart`, the new app is staged and `update_restart` must follow.
#[tauri::command]
pub(crate) async fn update_install(app: AppHandle) -> Result<Outcome, String> {
    let base = base_of(&app)?;
    tauri::async_runtime::spawn_blocking(move || install_blocking(&app, &base)).await.map_err(|e| e.to_string())?
}

// ── Restart ───────────────────────────────────────────────────────────────────

fn spawn_helper(base: &Path, staged: &Path, target: &Path, pid: u32, version: &str) -> Result<(), String> {
    let script = base.join("update-helper.sh");
    std::fs::write(&script, HELPER).map_err(|e| e.to_string())?;
    let mut cmd = Command::new("/bin/sh");
    cmd.arg(&script)
        .arg(pid.to_string())
        .arg(staged)
        .arg(target)
        .arg(base)
        .arg(version)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    {
        use std::os::unix::process::CommandExt;
        cmd.process_group(0); // its own group: it outlives this app
    }
    cmd.spawn().map(|_| ()).map_err(|e| e.to_string())
}

/// Swap in the staged app: start the helper, then quit. The helper reopens the app.
#[tauri::command]
pub(crate) async fn update_restart(app: AppHandle) -> Result<(), String> {
    let base = base_of(&app)?;
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || -> Result<(), String> {
        let target = bundle_from_exe(&exe).ok_or_else(|| NOT_BUNDLE.to_string())?;
        if !staged_ok(&base) {
            return Err(NOTHING_STAGED.to_string());
        }
        let staged = base.join(STAGED).join("Xanditur.app");
        let next = read_recorded(&base.join(PIECES_NEXT));
        let version = sanitize_version(&next.version);
        let _ = std::fs::remove_file(base.join(RESULT));
        spawn_helper(&base, &staged, &target, std::process::id(), &version)?;
        // Let the answer reach the interface, then quit so the helper can go on.
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(600));
            app.exit(0);
        });
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// The interface has shown the last result; forget it.
#[tauri::command]
pub(crate) async fn update_clear_result(app: AppHandle) -> Result<(), String> {
    let base = base_of(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let _ = std::fs::remove_file(base.join(RESULT));
    })
    .await
    .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(name: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!("xanditur-update-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&p);
        std::fs::create_dir_all(&p).unwrap();
        p
    }

    #[test]
    fn the_status_is_camel_case_for_the_interface() {
        let v = serde_json::to_value(Status::default()).unwrap();
        assert_eq!(v["configured"], false);
        for key in ["current", "latest", "notes", "available", "pieces", "bytes", "pending", "busy", "fetchError", "lastResult"] {
            assert!(v.get(key).is_some(), "{key}");
        }
        assert_eq!(v["pieces"]["core"], false);
        let o = serde_json::to_value(Outcome { restart: true, ui: false }).unwrap();
        assert_eq!(o["restart"], true);
    }

    #[test]
    fn nothing_happens_when_the_app_cannot_replace_itself() {
        let base = scratch("unconfigured");
        let s = status_blocking(&base, false);
        assert!(!s.configured && !s.available && s.latest.is_none());
        assert_eq!(s.current, APP_VERSION);
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn installed_json_keeps_other_keys() {
        let base = scratch("installed");
        std::fs::write(base.join("installed.json"), r#"{"ui":"2","other":true}"#).unwrap();
        let mut m = read_installed_value(&base);
        m.insert("ui".into(), serde_json::json!("3"));
        write_json_atomic(&base.join("installed.json"), &serde_json::Value::Object(m)).unwrap();
        let got: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(base.join("installed.json")).unwrap()).unwrap();
        assert_eq!(got["ui"], "3");
        assert_eq!(got["other"], true);
        assert!(!base.join("installed.json.tmp").exists());
        assert_eq!(crate::components::read_installed(&base).ui.as_deref(), Some("3"));
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn the_core_api_is_a_number_the_node_side_can_read() {
        assert!(CORE_API >= 1);
        let src = include_str!("components.rs");
        assert!(src.contains(&format!("CORE_API: u32 = {CORE_API};")));
    }
}
