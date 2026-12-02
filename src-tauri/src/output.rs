//! The displays and the output window: a second window, black, fullscreen on the chosen display. The interface
//! (`views/Output.svelte`) draws into it; this module only lists the displays and opens and closes the window.
use tauri::{AppHandle, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindowBuilder};

const LABEL: &str = "output";

#[derive(serde::Serialize)]
pub(crate) struct Display {
    /// Stable enough to remember a choice: name and position.
    key: String,
    name: String,
    x: i32,
    y: i32,
    width: u32,
    height: u32,
    scale: f64,
    /// The display the presenter (main) window is on.
    main: bool,
}

/// The displays, in physical pixels, with the one the main window is on marked.
#[tauri::command]
pub(crate) fn displays_list(app: AppHandle) -> Result<Vec<Display>, String> {
    let win = app.get_webview_window("main").ok_or("Ma nstabx it-tieqa ewlenija.")?;
    let here = win.current_monitor().map_err(|e| e.to_string())?;
    let monitors = win.available_monitors().map_err(|e| e.to_string())?;
    Ok(monitors
        .iter()
        .map(|m| {
            let (p, s) = (m.position(), m.size());
            let name = m.name().cloned().unwrap_or_default();
            let main = here.as_ref().is_some_and(|h| h.position() == p && h.size() == s);
            Display { key: format!("{name}@{},{}", p.x, p.y), name, x: p.x, y: p.y, width: s.width, height: s.height, scale: m.scale_factor(), main }
        })
        .collect())
}

/// Open (or move) the output window on the display at `x`,`y` (physical pixels) of `width`×`height`. `fullscreen`
/// is false when it shares the presenter's display: then it is an ordinary window.
#[tauri::command]
pub(crate) async fn output_open(app: AppHandle, x: i32, y: i32, width: u32, height: u32, fullscreen: bool) -> Result<(), String> {
    if let Some(old) = app.get_webview_window(LABEL) {
        let _ = old.destroy();
    }
    let win = WebviewWindowBuilder::new(&app, LABEL, WebviewUrl::App("index.html".into()))
        .title("Xanditur — Output")
        .decorations(!fullscreen)
        .resizable(true)
        .visible(false)
        .background_color(tauri::window::Color(0, 0, 0, 255))
        // The page is the same as the main window's: this tells it to draw the output instead.
        .initialization_script("window.__XANDITUR_OUTPUT__ = true;")
        .build()
        .map_err(|e| e.to_string())?;
    let (w, h) = if fullscreen { (width, height) } else { (width.min(960), height.min(540)) };
    win.set_position(PhysicalPosition::new(x, y)).map_err(|e| e.to_string())?;
    win.set_size(PhysicalSize::new(w, h)).map_err(|e| e.to_string())?;
    win.show().map_err(|e| e.to_string())?;
    if fullscreen {
        win.set_fullscreen(true).map_err(|e| e.to_string())?;
    }
    // The presenter keeps the keyboard; the output forwards its keys anyway.
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.set_focus();
    }
    Ok(())
}

#[tauri::command]
pub(crate) fn output_close(app: AppHandle) -> Result<(), String> {
    if let Some(w) = app.get_webview_window(LABEL) {
        w.destroy().map_err(|e| e.to_string())?;
    }
    Ok(())
}
