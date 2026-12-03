//! The phone remote's commands. The server itself (`xanditur_logic::remote`) runs only while presenting:
//! `remote_start` binds `0.0.0.0:<free port>`, `remote_stop` ends it. The interface publishes its state and the
//! thumbnails; a phone's commands come back as the event `remote://command`.
use std::net::SocketAddr;
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, State};
use xanditur_logic::remote::{self, RemoteHandle};

#[derive(Default)]
pub(crate) struct RemoteState {
    handle: Mutex<Option<RemoteHandle>>,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct RemoteInfo {
    url: String,
    ip: String,
    port: u16,
    /// The QR code of `url`, as SVG.
    qr: String,
    /// False when no local-network address was found (the link then points at this Mac itself).
    has_network: bool,
}

#[derive(serde::Serialize)]
pub(crate) struct RemoteStatus {
    running: bool,
    clients: usize,
}

/// Start the server (a running one is stopped first). → the link and its QR code.
#[tauri::command]
pub(crate) async fn remote_start(app: AppHandle, state: State<'_, RemoteState>) -> Result<RemoteInfo, String> {
    let old = state.handle.lock().map_err(|e| e.to_string())?.take();
    if let Some(h) = old {
        h.stop().await;
    }
    let token = remote::generate_token()?;
    let emitter = app.clone();
    let on_command: Arc<dyn Fn(remote::ClientCmd) + Send + Sync> = Arc::new(move |cmd| {
        let _ = emitter.emit("remote://command", cmd);
    });
    let bind: SocketAddr = ([0, 0, 0, 0], 0).into();
    let handle = remote::start(bind, token.clone(), on_command).await?;
    let lan = remote::lan_ip();
    let ip = lan.map(|i| i.to_string()).unwrap_or_else(|| "127.0.0.1".to_string());
    let url = remote::remote_url(&ip, handle.port, &token);
    let qr = remote::qr_svg(&url)?;
    let info = RemoteInfo { url, ip, port: handle.port, qr, has_network: lan.is_some() };
    *state.handle.lock().map_err(|e| e.to_string())? = Some(handle);
    Ok(info)
}

#[tauri::command]
pub(crate) async fn remote_stop(state: State<'_, RemoteState>) -> Result<(), String> {
    let old = state.handle.lock().map_err(|e| e.to_string())?.take();
    if let Some(h) = old {
        h.stop().await;
    }
    Ok(())
}

#[tauri::command]
pub(crate) fn remote_status(state: State<'_, RemoteState>) -> Result<RemoteStatus, String> {
    let g = state.handle.lock().map_err(|e| e.to_string())?;
    Ok(RemoteStatus { running: g.is_some(), clients: g.as_ref().map(|h| h.clients()).unwrap_or(0) })
}

/// The state every phone shows (index, titles, notes…). Nothing happens when the server is not running.
#[tauri::command]
pub(crate) fn remote_publish(state: State<'_, RemoteState>, data: serde_json::Value) -> Result<(), String> {
    match state.handle.lock().map_err(|e| e.to_string())?.as_ref() {
        Some(h) => h.publish(&data),
        None => Ok(()),
    }
}

/// The picture (a JPEG made by the interface) the phones get for a slide. The JPEG is the raw request body and the
/// slide's index is the `x-index` header: a JSON array of numbers would cost far more for ~100 kB.
#[tauri::command]
pub(crate) fn remote_set_thumb(state: State<'_, RemoteState>, request: tauri::ipc::Request<'_>) -> Result<(), String> {
    let index: usize = request
        .headers()
        .get("x-index")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.parse().ok())
        .ok_or("x-index nieqes.")?;
    let tauri::ipc::InvokeBody::Raw(data) = request.body() else {
        return Err("Il-JPEG irid jasal bħala bytes.".into());
    };
    match state.handle.lock().map_err(|e| e.to_string())?.as_ref() {
        Some(h) => h.set_thumb(index, data.clone()),
        None => Ok(()),
    }
}

#[tauri::command]
pub(crate) fn remote_clear_thumbs(state: State<'_, RemoteState>) -> Result<(), String> {
    if let Some(h) = state.handle.lock().map_err(|e| e.to_string())?.as_ref() {
        h.clear_thumbs();
    }
    Ok(())
}
