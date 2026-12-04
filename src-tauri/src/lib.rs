mod components;
mod files;
#[cfg(target_os = "macos")]
mod native_video;
mod output;
mod platform;
mod presentations;
mod release_update;
mod remote;
mod ui_loader;
mod video_poster;

use tauri::Manager;

// ── App entry point ───────────────────────────────────────────────────────────

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // The interface served to the window: an installed one from the components
    // folder when there is a usable one, else the one embedded in the app.
    let mut context = tauri::generate_context!();
    let ui_root = std::sync::Arc::new(std::sync::RwLock::new(None));
    let embedded = context.set_assets(Box::new(ui_loader::NoAssets));
    context.set_assets(Box::new(ui_loader::LayeredAssets::new(embedded, ui_root.clone())));
    let ui_loader = ui_loader::UiLoader {
        base: xanditur_logic::components::components_base_for(&context.config().identifier).unwrap_or_default(),
        root: ui_root,
        active: std::sync::RwLock::new(None),
    };
    ui_loader.select();

    tauri::Builder::default()
        .manage(ui_loader)
        .manage(remote::RemoteState::default())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .on_window_event(|window, event| {
            #[cfg(target_os = "macos")]
            if window.label() == "output" && matches!(event, tauri::WindowEvent::Destroyed) {
                native_video::close(window.app_handle());
            }
            // Closing the presenter closes the output window too (otherwise the app would stay open behind it).
            if window.label() == "main" {
                if let tauri::WindowEvent::CloseRequested { .. } = event {
                    if let Some(out) = window.app_handle().get_webview_window("output") {
                        let _ = out.destroy();
                    }
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            presentations::presentations_list,
            presentations::presentation_save,
            presentations::presentation_delete,
            presentations::files_exist,
            platform::allow_folder,
            platform::allow_file,
            platform::reveal_in_finder,
            output::displays_list,
            output::output_open,
            output::output_close,
            #[cfg(target_os = "macos")]
            native_video::video_update,
            #[cfg(target_os = "macos")]
            native_video::video_surface,
            remote::remote_start,
            remote::remote_stop,
            remote::remote_status,
            remote::remote_publish,
            remote::remote_set_thumb,
            remote::remote_clear_thumbs,
            components::components_status,
            release_update::update_status,
            release_update::update_install,
            release_update::update_restart,
            release_update::update_clear_result,
            ui_loader::interface_ready,
            ui_loader::reload_interface,
            video_poster::video_poster,
            files::export_show,
            files::import_show,
            files::find_files,
            files::convert_deck,
        ])
        .run(context)
        .expect("Żball fil-bidu ta' Xanditur");
}
