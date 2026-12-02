//! The phone remote: protocol, token check, LAN check and the small server (axum + WebSocket).
//!
//! The server runs only while presenting (the app starts it with `remote_start` and stops it with `remote_stop`).
//! Security rules, all enforced in `guard` for **every** request (page, WebSocket upgrade, thumbnails):
//!   * the URL carries a random token (`?t=…`, 128 bits from the OS); without it, or with a wrong one: 403;
//!   * only peers on the local network (private, link-local or loopback addresses) are answered;
//!   * files are never served by path: the only binary route is `/thumb/<slide index>`, a small JPEG the app
//!     itself pushed with `set_thumb`;
//!   * a stopped server answers nothing, even on a kept-alive connection.
//! The desktop interface is the source of truth: it publishes its state (`publish`), the phone's commands come
//! back through the `on_command` callback (the app emits them to the interface as `remote://command`).
use axum::body::Body;
use axum::extract::ws::{Message, WebSocket};
use axum::extract::{ConnectInfo, Path, State, WebSocketUpgrade};
use axum::http::{header, Request, StatusCode};
use axum::middleware::{self, Next};
use axum::response::{Html, IntoResponse, Response};
use axum::routing::get;
use axum::Router;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::net::{IpAddr, Ipv4Addr, SocketAddr, UdpSocket};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, RwLock};

/// The phone page: plain HTML and JS, embedded in the binary.
pub const PAGE: &str = include_str!("../assets/remote.html");

const MAX_COMMAND_BYTES: usize = 1024;
const MAX_STATE_BYTES: usize = 256 * 1024;
const MAX_THUMB_BYTES: usize = 300_000;
const MAX_THUMBS: usize = 5000;
const MAX_CLIENTS: usize = 16;

// ── Protocol ──────────────────────────────────────────────────────────────────

/// What a phone may ask for: `{"cmd":"next"}`, `{"cmd":"goto","index":3}`, …
#[derive(Debug, PartialEq, Clone, Serialize, Deserialize)]
#[serde(tag = "cmd", rename_all = "lowercase")]
pub enum ClientCmd {
    Next,
    Prev,
    Goto { index: usize },
    Black,
    Play,
    Pause,
}

pub fn decode_command(text: &str) -> Result<ClientCmd, String> {
    if text.len() > MAX_COMMAND_BYTES {
        return Err("Il-kmand huwa kbir wisq.".into());
    }
    serde_json::from_str(text).map_err(|_| "Kmand mhux magħruf.".to_string())
}

pub fn encode_command(cmd: &ClientCmd) -> String {
    serde_json::to_string(cmd).unwrap_or_default()
}

/// The state the interface publishes, as the text sent to the phones: a JSON object with `"type":"state"` added.
pub fn encode_state(state: &Value) -> Result<String, String> {
    let Some(obj) = state.as_object() else {
        return Err("L-istat irid ikun oġġett JSON.".into());
    };
    let mut obj = obj.clone();
    obj.insert("type".into(), Value::String("state".into()));
    let text = serde_json::to_string(&Value::Object(obj)).map_err(|e| e.to_string())?;
    if text.len() > MAX_STATE_BYTES {
        return Err("L-istat huwa kbir wisq.".into());
    }
    Ok(text)
}

// ── Token and network checks ──────────────────────────────────────────────────

/// 32 hex digits from 16 bytes supplied by `fill` (the OS in `generate_token`).
pub fn token_from(fill: impl FnOnce(&mut [u8; 16]) -> Result<(), String>) -> Result<String, String> {
    let mut bytes = [0u8; 16];
    fill(&mut bytes)?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

pub fn generate_token() -> Result<String, String> {
    token_from(|b| getrandom::getrandom(b).map_err(|e| e.to_string()))
}

/// The given token equals the expected one. Compares every byte (no early exit); an empty expected token never matches.
pub fn token_ok(given: &str, expected: &str) -> bool {
    if expected.is_empty() || given.len() != expected.len() {
        return false;
    }
    given.bytes().zip(expected.bytes()).fold(0u8, |acc, (a, b)| acc | (a ^ b)) == 0
}

/// `t=…` from a query string (`a=1&t=abc`). Tokens are hex, so nothing is percent-decoded.
pub fn query_token(query: Option<&str>) -> Option<&str> {
    query?.split('&').find_map(|kv| kv.strip_prefix("t="))
}

/// Is this peer on the local network: private IPv4, link-local, loopback, or the IPv6 equivalents?
pub fn is_lan_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => v4.is_private() || v4.is_link_local() || v4.is_loopback(),
        IpAddr::V6(v6) => match v6.to_ipv4_mapped() {
            Some(v4) => is_lan_ip(IpAddr::V4(v4)),
            None => v6.is_loopback() || v6.is_unique_local() || v6.is_unicast_link_local(),
        },
    }
}

/// This computer's address on the local network: the one the OS would use to reach a private address.
/// Nothing is sent (a UDP "connect" only picks the route).
pub fn lan_ip() -> Option<Ipv4Addr> {
    let socket = UdpSocket::bind("0.0.0.0:0").ok()?;
    socket.connect("192.168.255.255:9").ok()?;
    match socket.local_addr().ok()?.ip() {
        IpAddr::V4(v4) if !v4.is_unspecified() && !v4.is_loopback() => Some(v4),
        _ => None,
    }
}

pub fn remote_url(ip: &str, port: u16, token: &str) -> String {
    format!("http://{ip}:{port}/?t={token}")
}

/// The QR code of `text` as an SVG string (black on white, with a quiet zone).
pub fn qr_svg(text: &str) -> Result<String, String> {
    use qrcode::render::svg;
    let code = qrcode::QrCode::new(text.as_bytes()).map_err(|e| e.to_string())?;
    Ok(code.render::<svg::Color>().min_dimensions(220, 220).dark_color(svg::Color("#000000")).light_color(svg::Color("#ffffff")).build())
}

/// A JPEG starts with FF D8 FF.
fn is_jpeg(bytes: &[u8]) -> bool {
    bytes.len() > 3 && bytes[0] == 0xFF && bytes[1] == 0xD8 && bytes[2] == 0xFF
}

// ── Server ────────────────────────────────────────────────────────────────────

type OnCommand = Arc<dyn Fn(ClientCmd) + Send + Sync>;

struct Shared {
    token: String,
    on_command: OnCommand,
    state: RwLock<Option<String>>,
    thumbs: RwLock<HashMap<usize, Vec<u8>>>,
    tx: tokio::sync::broadcast::Sender<String>,
    stop: tokio::sync::watch::Sender<bool>,
    stopped: AtomicBool,
    clients: AtomicUsize,
}

/// A running server. Dropping it without `stop()` leaves it running: call `stop`.
pub struct RemoteHandle {
    pub port: u16,
    pub token: String,
    shared: Arc<Shared>,
    task: tokio::task::JoinHandle<()>,
}

impl RemoteHandle {
    /// Send the new state to every phone (and keep it for phones that connect later).
    pub fn publish(&self, state: &Value) -> Result<(), String> {
        let text = encode_state(state)?;
        *self.shared.state.write().unwrap_or_else(|e| e.into_inner()) = Some(text.clone());
        let _ = self.shared.tx.send(text); // nobody listening is fine
        Ok(())
    }

    /// The picture of slide `index`, a JPEG made by the app. Anything else is refused.
    pub fn set_thumb(&self, index: usize, bytes: Vec<u8>) -> Result<(), String> {
        if !is_jpeg(&bytes) || bytes.len() > MAX_THUMB_BYTES || index >= MAX_THUMBS {
            return Err("Thumbnail mhux validu.".into());
        }
        self.shared.thumbs.write().unwrap_or_else(|e| e.into_inner()).insert(index, bytes);
        Ok(())
    }

    pub fn clear_thumbs(&self) {
        self.shared.thumbs.write().unwrap_or_else(|e| e.into_inner()).clear();
    }

    pub fn clients(&self) -> usize {
        self.shared.clients.load(Ordering::SeqCst)
    }

    /// Stop answering at once, close every WebSocket and release the port.
    pub async fn stop(self) {
        self.shared.stopped.store(true, Ordering::SeqCst);
        let _ = self.shared.stop.send(true);
        self.task.abort();
        let _ = self.task.await;
    }
}

/// Bind `bind` (the app uses `0.0.0.0:0`: any free port) and serve until `stop()`.
pub async fn start(bind: SocketAddr, token: String, on_command: OnCommand) -> Result<RemoteHandle, String> {
    if token.len() < 16 {
        return Err("Token qasir wisq.".into());
    }
    let listener = tokio::net::TcpListener::bind(bind).await.map_err(|e| e.to_string())?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    let (tx, _) = tokio::sync::broadcast::channel(32);
    let (stop, _) = tokio::sync::watch::channel(false);
    let shared = Arc::new(Shared {
        token: token.clone(),
        on_command,
        state: RwLock::new(None),
        thumbs: RwLock::new(HashMap::new()),
        tx,
        stop,
        stopped: AtomicBool::new(false),
        clients: AtomicUsize::new(0),
    });
    let app = Router::new()
        .route("/", get(page))
        .route("/ws", get(ws_handler))
        .route("/thumb/:index", get(thumb))
        .fallback(|| async { StatusCode::NOT_FOUND })
        .layer(middleware::from_fn_with_state(shared.clone(), guard))
        .with_state(shared.clone());
    let task = tokio::spawn(async move {
        let _ = axum::serve(listener, app.into_make_service_with_connect_info::<SocketAddr>()).await;
    });
    Ok(RemoteHandle { port, token, shared, task })
}

/// Every request passes here first: server running, peer on the LAN, token right. One answer for all refusals.
async fn guard(State(sh): State<Arc<Shared>>, ConnectInfo(peer): ConnectInfo<SocketAddr>, req: Request<Body>, next: Next) -> Response {
    let ok = !sh.stopped.load(Ordering::SeqCst)
        && is_lan_ip(peer.ip())
        && query_token(req.uri().query()).is_some_and(|t| token_ok(t, &sh.token));
    if !ok {
        return (StatusCode::FORBIDDEN, "Le.").into_response();
    }
    next.run(req).await
}

async fn page() -> Response {
    ([(header::CACHE_CONTROL, "no-store"), (header::REFERRER_POLICY, "no-referrer")], Html(PAGE)).into_response()
}

async fn thumb(State(sh): State<Arc<Shared>>, Path(index): Path<usize>) -> Response {
    let bytes = sh.thumbs.read().unwrap_or_else(|e| e.into_inner()).get(&index).cloned();
    match bytes {
        Some(b) => ([(header::CONTENT_TYPE, "image/jpeg"), (header::CACHE_CONTROL, "no-cache")], b).into_response(),
        None => StatusCode::NOT_FOUND.into_response(),
    }
}

async fn ws_handler(State(sh): State<Arc<Shared>>, ws: WebSocketUpgrade) -> Response {
    if sh.clients.fetch_add(1, Ordering::SeqCst) >= MAX_CLIENTS {
        sh.clients.fetch_sub(1, Ordering::SeqCst);
        return StatusCode::SERVICE_UNAVAILABLE.into_response();
    }
    ws.max_message_size(MAX_COMMAND_BYTES).on_upgrade(move |socket| client(sh, socket))
}

async fn client(sh: Arc<Shared>, mut socket: WebSocket) {
    let mut rx = sh.tx.subscribe();
    let mut stop = sh.stop.subscribe();
    let first = sh.state.read().unwrap_or_else(|e| e.into_inner()).clone();
    if let Some(text) = first {
        let _ = socket.send(Message::Text(text)).await;
    }
    loop {
        tokio::select! {
            _ = stop.changed() => break,
            incoming = socket.recv() => match incoming {
                Some(Ok(Message::Text(t))) => {
                    if let Ok(cmd) = decode_command(&t) {
                        (sh.on_command)(cmd);
                    }
                }
                Some(Ok(Message::Close(_))) | None | Some(Err(_)) => break,
                Some(Ok(_)) => {}
            },
            outgoing = rx.recv() => match outgoing {
                Ok(text) => {
                    if socket.send(Message::Text(text)).await.is_err() {
                        break;
                    }
                }
                Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => continue,
                Err(_) => break,
            },
        }
    }
    sh.clients.fetch_sub(1, Ordering::SeqCst);
}

#[cfg(test)]
mod tests {
    use super::*;
    use futures_util::{SinkExt, StreamExt};
    use serde_json::json;
    use std::sync::Mutex;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    #[test]
    fn commands_are_decoded_strictly() {
        assert_eq!(decode_command(r#"{"cmd":"next"}"#), Ok(ClientCmd::Next));
        assert_eq!(decode_command(r#"{"cmd":"prev"}"#), Ok(ClientCmd::Prev));
        assert_eq!(decode_command(r#"{"cmd":"goto","index":4}"#), Ok(ClientCmd::Goto { index: 4 }));
        assert_eq!(decode_command(r#"{"cmd":"black"}"#), Ok(ClientCmd::Black));
        assert_eq!(decode_command(r#"{"cmd":"play"}"#), Ok(ClientCmd::Play));
        assert_eq!(decode_command(r#"{"cmd":"pause"}"#), Ok(ClientCmd::Pause));
        assert!(decode_command(r#"{"cmd":"goto"}"#).is_err(), "goto needs an index");
        assert!(decode_command(r#"{"cmd":"goto","index":-1}"#).is_err());
        assert!(decode_command(r#"{"cmd":"rm"}"#).is_err());
        assert!(decode_command("next").is_err());
        assert!(decode_command("").is_err());
        assert!(decode_command(&format!(r#"{{"cmd":"next","pad":"{}"}}"#, "x".repeat(2000))).is_err(), "too long");
        for c in [ClientCmd::Next, ClientCmd::Prev, ClientCmd::Goto { index: 9 }, ClientCmd::Black, ClientCmd::Play, ClientCmd::Pause] {
            assert_eq!(decode_command(&encode_command(&c)), Ok(c.clone()), "round trip");
        }
    }

    #[test]
    fn the_state_gets_its_type_and_must_be_an_object() {
        let t = encode_state(&json!({"index": 2, "count": 5})).unwrap();
        let v: Value = serde_json::from_str(&t).unwrap();
        assert_eq!(v["type"], "state");
        assert_eq!(v["index"], 2);
        assert!(encode_state(&json!([1])).is_err());
        assert!(encode_state(&json!("x")).is_err());
        assert!(encode_state(&json!({"pad": "x".repeat(MAX_STATE_BYTES)})).is_err());
        assert_eq!(serde_json::from_str::<Value>(&encode_state(&json!({"type":"evil"})).unwrap()).unwrap()["type"], "state");
    }

    #[test]
    fn tokens_are_32_hex_digits_and_compared_exactly() {
        let t = token_from(|b| { b.copy_from_slice(&[0xAB; 16]); Ok(()) }).unwrap();
        assert_eq!(t, "ab".repeat(16));
        assert!(token_from(|_| Err("no randomness".into())).is_err());
        let a = generate_token().unwrap();
        let b = generate_token().unwrap();
        assert_eq!(a.len(), 32);
        assert!(a.chars().all(|c| c.is_ascii_hexdigit()));
        assert_ne!(a, b);
        assert!(token_ok(&a, &a));
        assert!(!token_ok(&a, &b));
        assert!(!token_ok("", ""), "no empty token");
        assert!(!token_ok(&a[..31], &a));
        assert!(!token_ok(&format!("{a}0"), &a));
    }

    #[test]
    fn the_token_is_read_from_the_query() {
        assert_eq!(query_token(Some("t=abc")), Some("abc"));
        assert_eq!(query_token(Some("x=1&t=abc&y=2")), Some("abc"));
        assert_eq!(query_token(Some("xt=abc")), None);
        assert_eq!(query_token(Some("")), None);
        assert_eq!(query_token(None), None);
    }

    #[test]
    fn only_local_network_peers_are_answered() {
        let ip = |s: &str| s.parse::<IpAddr>().unwrap();
        for ok in ["192.168.1.20", "10.0.0.5", "172.16.3.4", "172.31.255.1", "169.254.1.1", "127.0.0.1", "::1", "fd12:3456::1", "fe80::1", "::ffff:192.168.0.9"] {
            assert!(is_lan_ip(ip(ok)), "{ok}");
        }
        for no in ["8.8.8.8", "172.32.0.1", "100.64.0.1", "1.1.1.1", "2001:db8::1", "::ffff:8.8.8.8", "203.0.113.9"] {
            assert!(!is_lan_ip(ip(no)), "{no}");
        }
    }

    #[test]
    fn the_url_and_the_qr_code() {
        assert_eq!(remote_url("192.168.1.5", 5050, "abc"), "http://192.168.1.5:5050/?t=abc");
        let svg = qr_svg("http://192.168.1.5:5050/?t=abc").unwrap();
        assert!(svg.contains("<svg") && svg.contains("</svg>"));
        let _ = lan_ip(); // may be None on a machine without a network; it must not panic
    }

    #[test]
    fn the_phone_page_is_self_contained() {
        assert!(PAGE.contains("<!doctype html>") || PAGE.contains("<!DOCTYPE html>"));
        assert!(!PAGE.contains("http://") && !PAGE.contains("https://"), "no outside address in the page");
        assert!(PAGE.contains("/ws") && PAGE.contains("/thumb/"));
    }

    // ── The server, on loopback ──

    async fn http_get(addr: SocketAddr, path: &str) -> (u16, Vec<u8>) {
        let mut s = tokio::net::TcpStream::connect(addr).await.unwrap();
        s.write_all(format!("GET {path} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n").as_bytes()).await.unwrap();
        let mut raw = Vec::new();
        s.read_to_end(&mut raw).await.unwrap();
        let split = raw.windows(4).position(|w| w == b"\r\n\r\n").unwrap();
        let head = String::from_utf8_lossy(&raw[..split]).to_string();
        let status: u16 = head.split_whitespace().nth(1).unwrap().parse().unwrap();
        (status, raw[split + 4..].to_vec())
    }

    async fn serve() -> (RemoteHandle, SocketAddr, Arc<Mutex<Vec<ClientCmd>>>) {
        let got = Arc::new(Mutex::new(Vec::new()));
        let sink = got.clone();
        let h = start("127.0.0.1:0".parse().unwrap(), "0123456789abcdef0123456789abcdef".into(), Arc::new(move |c| sink.lock().unwrap().push(c))).await.unwrap();
        let addr: SocketAddr = format!("127.0.0.1:{}", h.port).parse().unwrap();
        (h, addr, got)
    }

    const TOKEN: &str = "0123456789abcdef0123456789abcdef";

    #[tokio::test]
    async fn every_route_needs_the_token() {
        let (h, addr, _) = serve().await;
        for path in ["/", "/ws", "/thumb/0", "/nothing", "/?t=wrong", "/?t=", "/thumb/0?t=bad"] {
            assert_eq!(http_get(addr, path).await.0, 403, "{path}");
        }
        let (status, body) = http_get(addr, &format!("/?t={TOKEN}")).await;
        assert_eq!(status, 200);
        assert!(String::from_utf8_lossy(&body).contains("Xanditur"));
        assert_eq!(http_get(addr, &format!("/nothing?t={TOKEN}")).await.0, 404, "no file routes");
        assert_eq!(http_get(addr, &format!("/../etc/passwd?t={TOKEN}")).await.0, 404);
        h.stop().await;
    }

    #[tokio::test]
    async fn thumbnails_are_served_by_index_only_and_only_jpegs() {
        let (h, addr, _) = serve().await;
        assert!(h.set_thumb(0, b"not a picture".to_vec()).is_err());
        assert!(h.set_thumb(MAX_THUMBS, vec![0xFF, 0xD8, 0xFF, 0xE0]).is_err());
        assert!(h.set_thumb(0, vec![0xFF; MAX_THUMB_BYTES + 1]).is_err());
        h.set_thumb(2, vec![0xFF, 0xD8, 0xFF, 0xE0, 1, 2, 3]).unwrap();
        assert_eq!(http_get(addr, &format!("/thumb/2?t={TOKEN}")).await, (200, vec![0xFF, 0xD8, 0xFF, 0xE0, 1, 2, 3]));
        assert_eq!(http_get(addr, &format!("/thumb/3?t={TOKEN}")).await.0, 404);
        assert_eq!(http_get(addr, &format!("/thumb/abc?t={TOKEN}")).await.0, 400, "an index is a number, never a path");
        h.clear_thumbs();
        assert_eq!(http_get(addr, &format!("/thumb/2?t={TOKEN}")).await.0, 404);
        h.stop().await;
    }

    #[tokio::test]
    async fn a_phone_gets_the_state_and_its_commands_arrive() {
        let (h, addr, got) = serve().await;
        assert!(tokio_tungstenite::connect_async(format!("ws://{addr}/ws")).await.is_err(), "no token");
        assert!(tokio_tungstenite::connect_async(format!("ws://{addr}/ws?t=wrong")).await.is_err(), "wrong token");

        h.publish(&json!({"index": 1, "count": 4})).unwrap();
        let (mut ws, _) = tokio_tungstenite::connect_async(format!("ws://{addr}/ws?t={TOKEN}")).await.unwrap();
        // A phone that connects late is told the current state at once.
        let first = ws.next().await.unwrap().unwrap().into_text().unwrap();
        assert_eq!(serde_json::from_str::<Value>(&first).unwrap()["index"], 1);
        // Later states are broadcast.
        h.publish(&json!({"index": 2, "count": 4})).unwrap();
        let second = ws.next().await.unwrap().unwrap().into_text().unwrap();
        assert_eq!(serde_json::from_str::<Value>(&second).unwrap()["index"], 2);
        // Commands go to the app; nonsense is ignored.
        ws.send(tokio_tungstenite::tungstenite::Message::Text(r#"{"cmd":"next"}"#.into())).await.unwrap();
        ws.send(tokio_tungstenite::tungstenite::Message::Text(r#"{"cmd":"format-disk"}"#.into())).await.unwrap();
        ws.send(tokio_tungstenite::tungstenite::Message::Text(r#"{"cmd":"goto","index":3}"#.into())).await.unwrap();
        for _ in 0..50 {
            if got.lock().unwrap().len() >= 2 {
                break;
            }
            tokio::time::sleep(std::time::Duration::from_millis(20)).await;
        }
        assert_eq!(*got.lock().unwrap(), vec![ClientCmd::Next, ClientCmd::Goto { index: 3 }]);
        assert_eq!(h.clients(), 1);
        h.stop().await;
    }

    #[tokio::test]
    async fn a_stopped_server_closes_phones_and_frees_the_port() {
        let (h, addr, _) = serve().await;
        let (mut ws, _) = tokio_tungstenite::connect_async(format!("ws://{addr}/ws?t={TOKEN}")).await.unwrap();
        h.stop().await;
        // The socket ends (close frame or error), never hangs.
        let end = tokio::time::timeout(std::time::Duration::from_secs(3), async { while let Some(Ok(_)) = ws.next().await {} }).await;
        assert!(end.is_ok(), "the phone's socket was closed");
        assert!(tokio::net::TcpStream::connect(addr).await.is_err(), "the port is released");
    }

    #[tokio::test]
    async fn a_short_token_is_refused() {
        assert!(start("127.0.0.1:0".parse().unwrap(), "abc".into(), Arc::new(|_| {})).await.is_err());
    }
}
