//! The logic of Xanditur that needs no window: update rules, which interface to serve, presentation files,
//! downloads, and the phone remote (protocol, token check, server). `src-tauri/src/` wraps it in Tauri commands.
pub mod bundle;
pub mod components;
pub mod download;
pub mod release;
pub mod remote;
pub mod store;
pub mod ui_choice;
