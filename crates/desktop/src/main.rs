#![cfg_attr(
    all(not(debug_assertions), target_os = "windows"),
    windows_subsystem = "windows"
)]
fn main() {
    if std::env::args().any(|a| a == "--version") {
        println!("gesus {}", gesus_core::VERSION);
        return;
    }
    if let Err(e) = gesus::run() {
        eprintln!("Gesus: {e:#}");
        std::process::exit(1)
    }
}
