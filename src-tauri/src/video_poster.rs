//! The first frame of a video, made by macOS Quick Look (`/usr/bin/qlmanage -t`), for thumbnails in the app and
//! on the phones. The webview cannot do it: a `<video>` read from the asset protocol taints a canvas, and the
//! protocol sends no CORS header, so `crossOrigin` makes the video fail to load instead.
//! The user's file is only read. The PNG is written to a fresh folder in the app cache and deleted at once.
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager};

const QLMANAGE: &str = "/usr/bin/qlmanage";
const TIMEOUT: Duration = Duration::from_secs(15);
static NEXT: AtomicU64 = AtomicU64::new(0);

/// → the PNG bytes (an ArrayBuffer in the interface), the frame at its own shape within `size` × `size` px.
#[tauri::command]
pub(crate) async fn video_poster(app: AppHandle, path: String, size: u32) -> Result<tauri::ipc::Response, String> {
    let src = PathBuf::from(&path);
    if !src.is_file() {
        return Err("Il-file ma nstabx.".into());
    }
    let base = app.path().app_cache_dir().map_err(|e| e.to_string())?.join("posters");
    let size = size.clamp(64, 2048);
    tauri::async_runtime::spawn_blocking(move || make(&base, &src, size))
        .await
        .map_err(|e| e.to_string())?
        .map(tauri::ipc::Response::new)
}

fn make(base: &Path, src: &Path, size: u32) -> Result<Vec<u8>, String> {
    // One folder per call: qlmanage names its output after the input (`<name>.png`), so two calls must not share.
    let dir = base.join(format!("p{}-{}", std::process::id(), NEXT.fetch_add(1, Ordering::Relaxed)));
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let result = run(&dir, src, size);
    let _ = std::fs::remove_dir_all(&dir);
    result
}

fn run(dir: &Path, src: &Path, size: u32) -> Result<Vec<u8>, String> {
    let mut child = Command::new(QLMANAGE)
        .arg("-t")
        .arg("-s")
        .arg(size.to_string())
        .arg("-o")
        .arg(dir)
        .arg(src) // an argument, never part of a shell string
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("Quick Look ma bediex: {e}"))?;
    let start = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) if start.elapsed() > TIMEOUT => {
                let _ = child.kill();
                let _ = child.wait();
                return Err("Quick Look dam wisq.".into());
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(30)),
            Err(e) => return Err(e.to_string()),
        }
    }
    let png = std::fs::read_dir(dir)
        .map_err(|e| e.to_string())?
        .filter_map(|e| e.ok().map(|e| e.path()))
        .find(|p| p.extension().is_some_and(|x| x.eq_ignore_ascii_case("png")))
        .ok_or("Quick Look ma għamilx frame minn dan il-video.")?;
    std::fs::read(png).map_err(|e| e.to_string())
}
