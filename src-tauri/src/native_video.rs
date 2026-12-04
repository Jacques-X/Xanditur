//! Both video surfaces live in the native window hierarchy. AVFoundation and AppKit calls
//! are confined to the main thread by Tauri's with_webview and window event callbacks.
use serde::{Deserialize, Serialize};
use std::ffi::{c_char, c_void, CStr, CString};
use std::path::Path;
use std::sync::OnceLock;
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};

static APP: OnceLock<AppHandle> = OnceLock::new();

extern "C" {
    fn xanditur_video_surface(
        view: *mut c_void,
        audience: bool,
        key: *const c_char,
        x: f64,
        y: f64,
        w: f64,
        h: f64,
    );
    fn xanditur_video_update(
        sequence: u32,
        key: *const c_char,
        path: *const c_char,
        play: bool,
        looping: bool,
        black: bool,
        fade: f64,
        event: extern "C" fn(*const c_char, *const c_char, f64, f64),
    );
    fn xanditur_video_close();
}

#[derive(Clone, Serialize)]
struct VideoEvent<'a> {
    key: &'a str,
    event: &'a str,
    t: f64,
    d: f64,
}

extern "C" fn report(key: *const c_char, event: *const c_char, t: f64, d: f64) {
    // The native controller supplies nul-terminated strings for this call.
    let key = unsafe { CStr::from_ptr(key) }.to_string_lossy();
    let event = unsafe { CStr::from_ptr(event) }.to_string_lossy();
    if let Some(app) = APP.get() {
        let _ = app.emit(
            "output://video",
            VideoEvent {
                key: &key,
                event: &event,
                t,
                d,
            },
        );
    }
}

#[derive(Deserialize)]
pub(crate) struct VideoClip {
    key: String,
    path: String,
    #[serde(rename = "loop")]
    looping: bool,
}

#[derive(Deserialize)]
pub(crate) struct Playback {
    seq: u32,
    clip: Option<VideoClip>,
    playing: bool,
    black: bool,
    fade: u32,
}

#[tauri::command]
pub(crate) fn video_update(window: WebviewWindow, state: Playback) -> Result<(), String> {
    if window.label() != "output" {
        return Err("Il-video jindaqq mill-output.".into());
    }
    let missing = || "Il-video ma setax jinfetaħ.".to_string();
    let mut invalid = false;
    let (key, path, looping) = match state.clip {
        Some(clip) => {
            let path = Path::new(&clip.path);
            if !path.is_absolute() || !window.asset_protocol_scope().is_allowed(path) {
                invalid = true;
                (None, None, false)
            } else {
                (
                    Some(CString::new(clip.key).map_err(|_| missing())?),
                    Some(CString::new(clip.path).map_err(|_| missing())?),
                    clip.looping,
                )
            }
        }
        None => (None, None, false),
    };
    let _ = APP.set(window.app_handle().clone());
    window
        .with_webview(move |_| unsafe {
            xanditur_video_update(
                state.seq,
                key.as_ref().map_or(std::ptr::null(), |key| key.as_ptr()),
                path.as_ref().map_or(std::ptr::null(), |path| path.as_ptr()),
                state.playing,
                looping,
                state.black,
                if state.fade == 0 { 0.0 } else { 0.2 },
                report,
            );
        })
        .map_err(|_| missing())?;
    if invalid {
        Err(missing())
    } else {
        Ok(())
    }
}

#[derive(Deserialize)]
pub(crate) struct Rect {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

#[tauri::command]
pub(crate) fn video_surface(
    window: WebviewWindow,
    rect: Rect,
    key: Option<String>,
) -> Result<(), String> {
    let audience = window.label() == "output";
    if !audience && window.label() != "main" {
        return Err("Ma nstabx il-window tal-video.".into());
    }
    let key = key.and_then(|key| CString::new(key).ok());
    window
        .with_webview(move |webview| unsafe {
            xanditur_video_surface(
                webview.inner(),
                audience,
                key.as_ref().map_or(std::ptr::null(), |key| key.as_ptr()),
                rect.x,
                rect.y,
                rect.width,
                rect.height,
            );
        })
        .map_err(|_| "Ma nstabx il-window tal-video.".into())
}

pub(crate) fn close(app: &AppHandle) {
    let _ = app.run_on_main_thread(|| unsafe { xanditur_video_close() });
}
