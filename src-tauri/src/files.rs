//! Export / import of a sequence, finding moved files, and turning Keynote / PowerPoint files into PDFs.
//! The pure parts are `xanditur_logic::bundle`; this file does the Tauri side (commands, progress events) and
//! runs the converters. A user's files are only read: exports and converted PDFs are new files.
use serde_json::Value;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager};
use xanditur_logic::bundle;

/// Copy the sequence and every file it names into a new folder under `dest`. Emits `export://progress`
/// `{ done, total, name }`. → `{ folder, copied, missing }`.
#[tauri::command]
pub(crate) async fn export_show(app: AppHandle, dest: String, show: Value) -> Result<bundle::Exported, String> {
    let parent = PathBuf::from(dest);
    tauri::async_runtime::spawn_blocking(move || {
        bundle::export(&parent, &show, |done, total, name| {
            let _ = app.emit("export://progress", serde_json::json!({ "done": done, "total": total, "name": name }));
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Read an exported sequence (its folder, or its `sequence.json`) → the sequence with full paths.
#[tauri::command]
pub(crate) async fn import_show(path: String) -> Result<Value, String> {
    let p = PathBuf::from(path);
    tauri::async_runtime::spawn_blocking(move || bundle::import(&p)).await.map_err(|e| e.to_string())?
}

/// Look under `folder` for files with these names (case ignored) → `{ lowercased name: full path }`.
#[tauri::command]
pub(crate) async fn find_files(folder: String, names: Vec<String>) -> Result<std::collections::HashMap<String, String>, String> {
    let root = PathBuf::from(folder);
    if !root.is_dir() {
        return Err("Il-folder ma nstabx.".into());
    }
    tauri::async_runtime::spawn_blocking(move || bundle::find_by_name(&root, &names, 8, 200_000)).await.map_err(|e| e.to_string())
}

// ── Keynote / PowerPoint → PDF ───────────────────────────────────────────────

const KEYNOTE: &str = "/Applications/Keynote.app";
const POWERPOINT: &str = "/Applications/Microsoft PowerPoint.app";
const SOFFICE: &str = "/Applications/LibreOffice.app/Contents/MacOS/soffice";
const TIMEOUT: Duration = Duration::from_secs(300);

// The scripts take the paths as arguments (`on run argv`): a path is never part of the script text.
const KEYNOTE_SCRIPT: &str = r#"on run argv
  set inPath to item 1 of argv
  set outPath to item 2 of argv
  set wasRunning to application "Keynote" is running
  tell application "Keynote"
    set d to open (POSIX file inPath)
    export d to (POSIX file outPath) as PDF
    close d saving no
    if not wasRunning then quit
  end tell
end run"#;

const POWERPOINT_SCRIPT: &str = r#"on run argv
  set inPath to item 1 of argv
  set outPath to item 2 of argv
  set wasRunning to application "Microsoft PowerPoint" is running
  tell application "Microsoft PowerPoint"
    open (POSIX file inPath)
    set p to active presentation
    save p in (POSIX file outPath) as save as PDF
    close p saving no
    if not wasRunning then quit
  end tell
end run"#;

/// Run a program, killing it after `TIMEOUT`. → Ok when it ended with status 0.
fn run(mut cmd: Command) -> Result<(), String> {
    let mut child = cmd
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| e.to_string())?;
    let start = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(status)) => {
                if status.success() {
                    return Ok(());
                }
                let mut err = String::new();
                if let Some(mut s) = child.stderr.take() {
                    use std::io::Read;
                    let _ = s.read_to_string(&mut err);
                }
                return Err(err.lines().last().unwrap_or("").trim().to_string());
            }
            Ok(None) if start.elapsed() > TIMEOUT => {
                let _ = child.kill();
                let _ = child.wait();
                return Err("dam wisq".into());
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(100)),
            Err(e) => return Err(e.to_string()),
        }
    }
}

fn osascript(script: &str, input: &Path, output: &Path) -> Result<(), String> {
    let mut c = Command::new("/usr/bin/osascript");
    c.arg("-e").arg(script).arg(input).arg(output);
    run(c)
}

fn libreoffice(input: &Path, output: &Path, work: &Path) -> Result<(), String> {
    // soffice names its output after the input, in --outdir: convert into a private folder, then move.
    let tmp = work.join(format!("lo-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&tmp);
    std::fs::create_dir_all(&tmp).map_err(|e| e.to_string())?;
    let mut c = Command::new(SOFFICE);
    c.arg("--headless").arg("--convert-to").arg("pdf").arg("--outdir").arg(&tmp).arg(input);
    let r = run(c).and_then(|_| {
        let made = std::fs::read_dir(&tmp)
            .map_err(|e| e.to_string())?
            .flatten()
            .map(|e| e.path())
            .find(|p| p.extension().is_some_and(|x| x.eq_ignore_ascii_case("pdf")))
            .ok_or("ma ħariġx PDF")?;
        std::fs::rename(made, output).map_err(|e| e.to_string())
    });
    let _ = std::fs::remove_dir_all(&tmp);
    r
}

fn convert(input: &Path, out_dir: &Path) -> Result<PathBuf, String> {
    let meta = std::fs::metadata(input).map_err(|_| "Il-file ma nstabx.".to_string())?;
    let mtime = meta.modified().ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map(|d| d.as_secs()).unwrap_or(0);
    std::fs::create_dir_all(out_dir).map_err(|e| e.to_string())?;
    let out = out_dir.join(bundle::converted_name(input, meta.len(), mtime));
    if std::fs::metadata(&out).map(|m| m.len() > 0).unwrap_or(false) {
        return Ok(out); // this version of the file was converted before
    }
    let partial = out.with_extension("partial.pdf");
    let _ = std::fs::remove_file(&partial);
    let ext = input.extension().and_then(|e| e.to_str()).unwrap_or("").to_lowercase();

    // Keynote opens .key and also .pptx / .ppt; PowerPoint the PowerPoint files; LibreOffice all of them.
    let mut tried: Vec<String> = Vec::new();
    let mut attempts: Vec<(&str, Box<dyn Fn() -> Result<(), String>>)> = Vec::new();
    if Path::new(KEYNOTE).exists() {
        attempts.push(("Keynote", Box::new(|| osascript(KEYNOTE_SCRIPT, input, &partial))));
    }
    if Path::new(SOFFICE).exists() {
        attempts.push(("LibreOffice", Box::new(|| libreoffice(input, &partial, out_dir))));
    }
    if (ext == "pptx" || ext == "ppt") && Path::new(POWERPOINT).exists() {
        attempts.push(("PowerPoint", Box::new(|| osascript(POWERPOINT_SCRIPT, input, &partial))));
    }
    if attempts.is_empty() {
        return Err(if ext == "key" {
            "Biex tuża file .key trid Keynote fuq dan il-Mac (jew LibreOffice).".into()
        } else {
            "Biex tuża dan il-file trid Keynote, PowerPoint jew LibreOffice fuq dan il-Mac.".into()
        });
    }
    for (name, attempt) in attempts {
        match attempt() {
            Ok(()) if std::fs::metadata(&partial).map(|m| m.len() > 0).unwrap_or(false) => {
                std::fs::rename(&partial, &out).map_err(|e| e.to_string())?;
                return Ok(out);
            }
            Ok(()) => tried.push(format!("{name}: ma ħariġx PDF")),
            Err(e) => tried.push(if e.is_empty() { name.to_string() } else { format!("{name}: {e}") }),
        }
        let _ = std::fs::remove_file(&partial);
    }
    Err(format!("Ma stajtx nikkonverti l-file għal PDF ({}).", tried.join("; ")))
}

/// A Keynote / PowerPoint / OpenDocument file → the path of its PDF in `<app data>/converted/` (made now, or
/// earlier for the same version of the file). The deck itself is only read.
#[tauri::command]
pub(crate) async fn convert_deck(app: AppHandle, path: String) -> Result<String, String> {
    let input = PathBuf::from(&path);
    if !bundle::is_deck(&input) {
        return Err("Dan il-file mhux Keynote jew PowerPoint.".into());
    }
    let out_dir = app.path().app_data_dir().map_err(|e| e.to_string())?.join("converted");
    tauri::async_runtime::spawn_blocking(move || convert(&input, &out_dir).map(|p| p.to_string_lossy().into_owned()))
        .await
        .map_err(|e| e.to_string())?
}
