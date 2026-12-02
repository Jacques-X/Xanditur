// Prevents a console window from appearing in release mode.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    xanditur_lib::run();
}
