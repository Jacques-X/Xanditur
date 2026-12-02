//! The pure rules of the in-app update (Settings → Aġġornamenti); `src-tauri/src/release_update.rs` does the I/O.
//!
//! A tag `vX.Y.Z` makes `.github/workflows/release.yml` publish `manifest.json`, `ui.zip` and `Xanditur.app.zip`.
//! The manifest holds the version, notes and, per piece (`ui`, `core`), a fingerprint, asset name, size and SHA-256
//! (`scripts/lib/release.mjs` writes it, `parse_manifest` is the other side). The app compares the fingerprints with
//! `<components>/pieces.json` and downloads only the pieces that differ. Integrity is the SHA-256 in the manifest
//! (it protects against a damaged download, not against someone who can publish releases).
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::io::Read;
use std::path::{Path, PathBuf};

pub const REPO: &str = "Jacques-X/Xanditur";
pub const LATEST_DOWNLOAD: &str = "https://github.com/Jacques-X/Xanditur/releases/latest/download";
pub const SUPPORTED_SCHEMA: u32 = 1;

pub const OFFLINE: &str = "Ma stajtx nilħaq GitHub. Iċċekkja l-internet.";
pub const NO_RELEASE: &str = "Għad m'hemm ebda verżjoni ppubblikata fuq GitHub.";
pub const BAD_MANIFEST: &str = "L-informazzjoni tal-aġġornament ma nfehmitx. Erġa' pprova aktar tard.";
pub const NEWER_SCHEMA: &str = "Dan l-aġġornament jeħtieġ verżjoni aktar ġdida ta' Xanditur. Installa l-aħħar app minn GitHub.";
pub const BAD_FILE: &str = "Il-fajl imniżżel ma fihx dak li kien mistenni. Erġa' pprova.";

// ── Types ─────────────────────────────────────────────────────────────────────

#[derive(Debug, Default, Clone, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct PieceInfo {
    pub fingerprint: String,
    pub asset: String,
    pub bytes: u64,
    pub sha256: String,
}

#[derive(Debug, Default, Clone, Deserialize)]
#[serde(default)]
pub struct Pieces {
    pub ui: PieceInfo,
    pub core: PieceInfo,
}

#[derive(Debug, Default, Clone, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Manifest {
    pub schema: u32,
    pub version: String,
    pub tag: String,
    pub core_api: u32,
    pub notes: String,
    pub pieces: Pieces,
}

/// `pieces.json`: the version and the fingerprints of what is installed on this Mac. Empty = unknown.
#[derive(Debug, Default, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Recorded {
    pub version: String,
    pub ui: String,
    pub core: String,
}

/// Which pieces an update would download.
#[derive(Debug, Default, Clone, Copy, PartialEq, Serialize)]
pub struct Changed {
    pub ui: bool,
    pub core: bool,
}

// ── Versions ──────────────────────────────────────────────────────────────────

/// "1.2.0" (optionally "v1.2.0" or "1.2.0-rc1") → (1, 2, 0). Exactly three numbers.
pub fn parse_version(s: &str) -> Option<(u32, u32, u32)> {
    let core = s.trim().trim_start_matches('v');
    let core = core.split(['-', '+']).next()?;
    let mut parts = core.split('.');
    let a = parts.next()?.parse().ok()?;
    let b = parts.next()?.parse().ok()?;
    let c = parts.next()?.parse().ok()?;
    parts.next().is_none().then_some((a, b, c))
}

/// `latest` is a real, higher version than `current`. A version that does not parse is never newer.
pub fn version_newer(latest: &str, current: &str) -> bool {
    match (parse_version(latest), parse_version(current)) {
        (Some(l), Some(c)) => l > c,
        (Some(_), None) => true,
        _ => false,
    }
}

/// The version this Mac has: the running app, or what `pieces.json` recorded when that is newer.
pub fn effective_current(app: &str, recorded: &str) -> String {
    if version_newer(recorded, app) {
        recorded.to_string()
    } else {
        app.to_string()
    }
}

/// Keep only digits and dots (the version goes to a shell script as an argument).
pub fn sanitize_version(s: &str) -> String {
    s.chars().filter(|c| c.is_ascii_digit() || *c == '.').collect()
}

// ── Manifest ──────────────────────────────────────────────────────────────────

/// A name that is safe to put in a path or a URL: letters, digits, `.`, `-`, `_` (not starting with `.`).
pub fn safe_name(s: &str) -> bool {
    !s.is_empty() && !s.starts_with('.') && s.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
}

fn valid_piece(p: &PieceInfo) -> bool {
    safe_name(&p.asset)
        && p.bytes > 0
        && p.sha256.len() == 64
        && p.sha256.chars().all(|c| c.is_ascii_hexdigit())
        && !p.fingerprint.is_empty()
}

pub fn parse_manifest(text: &str) -> Result<Manifest, String> {
    let m: Manifest = serde_json::from_str(text).map_err(|_| BAD_MANIFEST.to_string())?;
    if m.schema > SUPPORTED_SCHEMA {
        return Err(NEWER_SCHEMA.to_string());
    }
    if m.schema == 0 || parse_version(&m.version).is_none() || !safe_name(&m.tag) || ![&m.pieces.ui, &m.pieces.core].into_iter().all(valid_piece) {
        return Err(BAD_MANIFEST.to_string());
    }
    Ok(m)
}

pub fn parse_recorded(text: &str) -> Recorded {
    serde_json::from_str(text).unwrap_or_default()
}

/// Pieces whose manifest fingerprint differs from the recorded one (never recorded = different).
pub fn changed_pieces(m: &Manifest, rec: &Recorded) -> Changed {
    Changed { ui: m.pieces.ui.fingerprint != rec.ui, core: m.pieces.core.fingerprint != rec.core }
}

/// What to fetch from the release `m`, or None when nothing is due: only a newer release brings anything.
pub fn wanted_pieces(m: &Manifest, rec: &Recorded, current: &str) -> Option<Changed> {
    version_newer(&m.version, current).then(|| changed_pieces(m, rec))
}

pub fn download_bytes(m: &Manifest, c: &Changed) -> u64 {
    (if c.ui { m.pieces.ui.bytes } else { 0 }) + (if c.core { m.pieces.core.bytes } else { 0 })
}

/// The next folder number: above every numbered folder and above the recorded one.
pub fn next_slot(names: &[String], recorded: Option<u64>) -> u64 {
    names.iter().filter_map(|n| n.parse::<u64>().ok()).chain(recorded).max().unwrap_or(0) + 1
}

/// Folder names to delete: everything but the current and the previous version (also stray `.partial`).
pub fn prune_names(names: &[String], current: &str, previous: Option<&str>) -> Vec<String> {
    names.iter().filter(|n| n.as_str() != current && Some(n.as_str()) != previous).cloned().collect()
}

/// A new app is waiting: staged and recorded, and newer than what runs.
pub fn is_pending(next: &Recorded, staged_ok: bool, current: &str) -> bool {
    staged_ok && version_newer(&next.version, current)
}

/// `/Applications/Xanditur.app/Contents/MacOS/xanditur` → `/Applications/Xanditur.app`.
pub fn bundle_from_exe(exe: &Path) -> Option<PathBuf> {
    exe.ancestors().find(|p| p.extension().and_then(|e| e.to_str()) == Some("app")).map(|p| p.to_path_buf())
}

/// Can this exe replace itself? Only when it runs from a `.app` (not `tauri dev`).
pub fn installed_location(exe: &Path) -> bool {
    bundle_from_exe(exe).is_some()
}

pub fn manifest_url() -> String {
    format!("{LATEST_DOWNLOAD}/manifest.json")
}

/// `https://github.com/<repo>/releases/download/<tag>/<asset>`
pub fn asset_url(repo: &str, tag: &str, asset: &str) -> String {
    format!("https://github.com/{repo}/releases/download/{tag}/{asset}")
}

// ── Checksums ─────────────────────────────────────────────────────────────────

/// SHA-256 of a file as lower-case hex, read in chunks.
pub fn sha256_file(path: &Path) -> Result<String, String> {
    let mut file = std::fs::File::open(path).map_err(|e| e.to_string())?;
    let mut hasher = Sha256::new();
    let mut buf = vec![0u8; 1 << 20];
    loop {
        let n = file.read(&mut buf).map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(hasher.finalize().iter().map(|b| format!("{b:02x}")).collect())
}

/// The file has the exact size (when `bytes` > 0) and checksum (when `sha256` is not empty).
pub fn verify_file(path: &Path, bytes: u64, sha256: &str) -> Result<(), String> {
    let len = std::fs::metadata(path).map_err(|e| e.to_string())?.len();
    if bytes > 0 && len != bytes {
        return Err(BAD_FILE.to_string());
    }
    if !sha256.is_empty() && !sha256_file(path)?.eq_ignore_ascii_case(sha256) {
        return Err(BAD_FILE.to_string());
    }
    Ok(())
}

// ── The restart helper ────────────────────────────────────────────────────────

/// Written to `<components>/update-helper.sh` and run detached. Static text: every path and value arrives as
/// an argument (pid, new app, app, components folder, version), never inside the script.
/// `XANDITUR_OPEN` replaces `open` in the tests only.
pub const HELPER: &str = r#"#!/bin/sh
pid="$1"; new="$2"; app="$3"; base="$4"; version="$5"
opener="${XANDITUR_OPEN:-/usr/bin/open}"
log="$base/update.log"
now() { date -u +%Y-%m-%dT%H:%M:%SZ; }
say() { printf '%s %s\n' "$(now)" "$1" >> "$log"; }
result() {
  tmp="$base/update-result.json.tmp"
  if [ "$1" = ok ]; then
    printf '{"ok":true,"version":"%s","at":"%s"}\n' "$version" "$(now)" > "$tmp"
  else
    printf '{"ok":false,"error":"%s","at":"%s"}\n' "$2" "$(now)" > "$tmp"
  fi
  mv -f "$tmp" "$base/update-result.json"
}
say "helper started for $version"
i=0
while kill -0 "$pid" 2>/dev/null && [ "$i" -lt 120 ]; do sleep 0.5; i=$((i+1)); done
if kill -0 "$pid" 2>/dev/null; then
  say "the app did not quit in time; nothing was changed"
  result err "Xanditur ma ngħalaqx fil-ħin. L-app ma nbidlitx."
  "$opener" "$app"
  exit 0
fi
rm -rf "$app.old"
if mv "$app" "$app.old" 2>>"$log"; then
  if mv "$new" "$app" 2>>"$log"; then
    /usr/bin/xattr -dr com.apple.quarantine "$app" 2>/dev/null
    mv -f "$base/pieces.next.json" "$base/pieces.json" 2>>"$log"
    rm -rf "$app.old" "$base/staged-app"
    say "updated to $version"
    result ok
  else
    say "could not move the new app into place; putting the old one back"
    rm -rf "$app"
    mv "$app.old" "$app" 2>>"$log"
    result err "Ma stajtx inpoġġi l-app il-ġdida. L-app l-qadima ġiet restawrata."
  fi
else
  say "could not move the old app away"
  result err "Ma stajtx inneħħi l-app il-qadima (permessi?). Ma nbidel xejn."
fi
"$opener" "$app"
"#;

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::Command;

    fn scratch(name: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!("xanditur-release-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&p);
        std::fs::create_dir_all(&p).unwrap();
        p
    }

    fn sha(c: char) -> String {
        c.to_string().repeat(64)
    }

    fn manifest_json(version: &str) -> String {
        format!(
            r#"{{"schema":1,"version":"{version}","tag":"v{version}","coreApi":1,"notes":"Sekwenza",
            "pieces":{{
              "ui":{{"fingerprint":"fu","asset":"ui.zip","bytes":100,"sha256":"{a}"}},
              "core":{{"fingerprint":"fc","asset":"Xanditur.app.zip","bytes":2000,"sha256":"{b}"}}}}}}"#,
            a = sha('a'),
            b = sha('b')
        )
    }

    fn read_result(base: &Path) -> serde_json::Value {
        serde_json::from_str(&std::fs::read_to_string(base.join("update-result.json")).unwrap()).unwrap()
    }

    #[test]
    fn versions_compare_by_number_not_by_text() {
        assert_eq!(parse_version("1.0.0"), Some((1, 0, 0)));
        assert_eq!(parse_version("v1.10.1"), Some((1, 10, 1)));
        assert_eq!(parse_version("1.0.0-rc1"), Some((1, 0, 0)));
        assert_eq!(parse_version("1.0"), None);
        assert_eq!(parse_version("1.0.0.1"), None);
        assert_eq!(parse_version("x.y.z"), None);
        assert!(version_newer("1.10.0", "1.9.9"), "10 is more than 9");
        assert!(version_newer("1.0.1", "1.0.0"));
        assert!(!version_newer("1.0.0", "1.0.0"));
        assert!(!version_newer("0.9.9", "1.0.0"));
        assert!(!version_newer("junk", "1.0.0"));
        assert!(version_newer("1.0.0", "junk"));
        assert_eq!(effective_current("1.0.0", ""), "1.0.0");
        assert_eq!(effective_current("1.0.0", "1.0.1"), "1.0.1");
        assert_eq!(effective_current("1.0.1", "1.0.0"), "1.0.1");
    }

    #[test]
    fn the_version_given_to_the_helper_is_digits_and_dots() {
        assert_eq!(sanitize_version("1.0.0"), "1.0.0");
        assert_eq!(sanitize_version("1.0.0\"; rm -rf /"), "1.0.0");
        assert_eq!(sanitize_version("$(x)"), "");
    }

    #[test]
    fn a_good_manifest_parses() {
        let m = parse_manifest(&manifest_json("1.0.1")).unwrap();
        assert_eq!(m.version, "1.0.1");
        assert_eq!(m.tag, "v1.0.1");
        assert_eq!(m.core_api, 1);
        assert_eq!(m.notes, "Sekwenza");
        assert_eq!(m.pieces.core.bytes, 2000);
    }

    #[test]
    fn a_bad_manifest_is_refused() {
        assert_eq!(parse_manifest("{oops").unwrap_err(), BAD_MANIFEST);
        assert_eq!(parse_manifest("{}").unwrap_err(), BAD_MANIFEST);
        let newer = manifest_json("1.0.1").replace("\"schema\":1", "\"schema\":2");
        assert_eq!(parse_manifest(&newer).unwrap_err(), NEWER_SCHEMA);
        assert!(parse_manifest(&manifest_json("1.0.1").replace(&sha('a'), "nothex")).is_err());
        assert!(parse_manifest(&manifest_json("1.0.1").replace("ui.zip", "../ui.zip")).is_err());
        assert!(parse_manifest(&manifest_json("1.0.1").replace("\"tag\":\"v1.0.1\"", "\"tag\":\"a/b\"")).is_err());
        assert!(parse_manifest(&manifest_json("1.0.1").replace("\"version\":\"1.0.1\"", "\"version\":\"two\"")).is_err());
    }

    #[test]
    fn only_pieces_with_another_fingerprint_are_downloaded() {
        let m = parse_manifest(&manifest_json("1.0.1")).unwrap();
        let same = Recorded { version: "1.0.0".into(), ui: "fu".into(), core: "fc".into() };
        assert_eq!(changed_pieces(&m, &same), Changed { ui: false, core: false });
        let ui_only = Recorded { ui: "old".into(), ..same.clone() };
        let c = changed_pieces(&m, &ui_only);
        assert_eq!(c, Changed { ui: true, core: false });
        assert_eq!(download_bytes(&m, &c), 100);
        let all = changed_pieces(&m, &Recorded::default());
        assert_eq!(all, Changed { ui: true, core: true }, "nothing recorded");
        assert_eq!(download_bytes(&m, &all), 2100);
    }

    #[test]
    fn only_a_newer_release_brings_anything() {
        let m = parse_manifest(&manifest_json("1.0.1")).unwrap();
        let none = Recorded::default();
        assert_eq!(wanted_pieces(&m, &none, "1.0.1"), None, "same version");
        assert_eq!(wanted_pieces(&m, &none, "1.0.2"), None, "an older release brings nothing");
        assert_eq!(wanted_pieces(&m, &none, "1.0.0"), Some(Changed { ui: true, core: true }));
    }

    #[test]
    fn the_record_is_read_leniently() {
        assert_eq!(parse_recorded(""), Recorded::default());
        assert_eq!(parse_recorded("{oops"), Recorded::default());
        let r = parse_recorded(r#"{"version":"1.0.0","ui":"a","core":"b","extra":1}"#);
        assert_eq!(r, Recorded { version: "1.0.0".into(), ui: "a".into(), core: "b".into() });
        assert_eq!(parse_recorded(r#"{"version":"1.0.0"}"#).ui, "");
    }

    #[test]
    fn folder_numbers_and_pruning_keep_the_current_and_the_previous() {
        let names: Vec<String> = ["1", "2", "3", "4.partial", "notes"].iter().map(|s| s.to_string()).collect();
        assert_eq!(next_slot(&names, Some(3)), 4);
        assert_eq!(next_slot(&names, Some(9)), 10);
        assert_eq!(next_slot(&[], None), 1);
        assert_eq!(prune_names(&names, "4", Some("3")), vec!["1".to_string(), "2".to_string(), "4.partial".to_string(), "notes".to_string()]);
    }

    #[test]
    fn a_staged_app_is_pending_only_when_newer_and_there() {
        let next = Recorded { version: "1.0.1".into(), ..Default::default() };
        assert!(is_pending(&next, true, "1.0.0"));
        assert!(!is_pending(&next, false, "1.0.0"), "nothing staged");
        assert!(!is_pending(&next, true, "1.0.1"), "already running it");
        assert!(!is_pending(&Recorded::default(), true, "1.0.0"));
    }

    #[test]
    fn the_app_can_update_itself_only_from_a_bundle() {
        let exe = Path::new("/Applications/Xanditur.app/Contents/MacOS/xanditur");
        assert_eq!(bundle_from_exe(exe), Some(PathBuf::from("/Applications/Xanditur.app")));
        assert!(installed_location(exe));
        let dev = Path::new("/Users/x/Xanditur/src-tauri/target/debug/xanditur");
        assert_eq!(bundle_from_exe(dev), None);
        assert!(!installed_location(dev));
    }

    #[test]
    fn urls_point_at_the_public_repo() {
        assert_eq!(manifest_url(), "https://github.com/Jacques-X/Xanditur/releases/latest/download/manifest.json");
        assert_eq!(asset_url(REPO, "v1.0.1", "ui.zip"), "https://github.com/Jacques-X/Xanditur/releases/download/v1.0.1/ui.zip");
    }

    #[test]
    fn a_download_is_checked_by_size_and_checksum() {
        let dir = scratch("verify");
        let f = dir.join("a.bin");
        std::fs::write(&f, b"abc").unwrap();
        let abc = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
        assert_eq!(sha256_file(&f).unwrap(), abc);
        assert!(verify_file(&f, 3, abc).is_ok());
        assert!(verify_file(&f, 3, &abc.to_uppercase()).is_ok());
        assert!(verify_file(&f, 4, abc).is_err(), "wrong size");
        assert!(verify_file(&f, 3, &sha('0')).is_err(), "wrong checksum");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn the_helper_swaps_the_app_and_reports() {
        let base = scratch("helper-ok");
        let apps = scratch("helper-ok-apps");
        let (app, new) = (apps.join("Xanditur.app"), base.join("staged-app").join("Xanditur.app"));
        std::fs::create_dir_all(app.join("Contents")).unwrap();
        std::fs::write(app.join("Contents").join("v"), "old").unwrap();
        std::fs::create_dir_all(new.join("Contents")).unwrap();
        std::fs::write(new.join("Contents").join("v"), "new").unwrap();
        std::fs::write(base.join("pieces.next.json"), r#"{"version":"1.0.1"}"#).unwrap();
        let script = base.join("update-helper.sh");
        std::fs::write(&script, HELPER).unwrap();
        // A pid that is not running: the helper does not wait.
        let status = Command::new("/bin/sh")
            .arg(&script)
            .arg("999999")
            .arg(&new)
            .arg(&app)
            .arg(&base)
            .arg("1.0.1")
            .env("XANDITUR_OPEN", "true")
            .status()
            .unwrap();
        assert!(status.success());
        assert_eq!(std::fs::read_to_string(app.join("Contents").join("v")).unwrap(), "new");
        assert!(!apps.join("Xanditur.app.old").exists());
        assert!(!base.join("staged-app").exists());
        assert!(!base.join("pieces.next.json").exists());
        assert_eq!(parse_recorded(&std::fs::read_to_string(base.join("pieces.json")).unwrap()).version, "1.0.1");
        let result = read_result(&base);
        assert_eq!(result["ok"], true);
        assert_eq!(result["version"], "1.0.1");
        let _ = std::fs::remove_dir_all(&base);
        let _ = std::fs::remove_dir_all(&apps);
    }

    #[test]
    fn the_helper_puts_the_old_app_back_when_the_new_one_is_missing() {
        let base = scratch("helper-bad");
        let apps = scratch("helper-bad-apps");
        let app = apps.join("Xanditur.app");
        std::fs::create_dir_all(&app).unwrap();
        std::fs::write(app.join("v"), "old").unwrap();
        let script = base.join("update-helper.sh");
        std::fs::write(&script, HELPER).unwrap();
        let status = Command::new("/bin/sh")
            .arg(&script)
            .arg("999999")
            .arg(base.join("staged-app").join("Xanditur.app")) // does not exist
            .arg(&app)
            .arg(&base)
            .arg("1.0.1")
            .env("XANDITUR_OPEN", "true")
            .status()
            .unwrap();
        assert!(status.success());
        assert_eq!(std::fs::read_to_string(app.join("v")).unwrap(), "old", "the old app is back");
        assert!(!apps.join("Xanditur.app.old").exists());
        let result = read_result(&base);
        assert_eq!(result["ok"], false);
        assert!(result["error"].as_str().unwrap().len() > 5);
        let _ = std::fs::remove_dir_all(&base);
        let _ = std::fs::remove_dir_all(&apps);
    }

    #[test]
    fn the_helper_text_is_static() {
        // Paths and values are arguments: nothing is formatted into the script.
        assert!(!HELPER.contains("{}") && !HELPER.contains("{0}"));
        assert!(HELPER.starts_with("#!/bin/sh"));
    }
}
