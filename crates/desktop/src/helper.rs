#[cfg(not(target_os = "macos"))]
fn main() {
    if let Err(e) = gesus::run() {
        eprintln!("Gesus helper: {e:#}");
        std::process::exit(1)
    }
}
#[cfg(target_os = "macos")]
fn main() {
    use cef::*;
    let args = cef::args::Args::new();
    let mut sandbox = cef::sandbox::Sandbox::new();
    sandbox.initialize(args.as_main_args());
    let loader = library_loader::LibraryLoader::new(
        &std::env::current_exe().expect("helper executable"),
        true,
    );
    assert!(loader.load());
    let _ = api_hash(sys::CEF_API_VERSION_LAST, 0);
    let code = execute_process(
        Some(args.as_main_args()),
        Some(&mut gesus::RendererApp::new()),
        std::ptr::null_mut(),
    );
    std::process::exit(code.max(0));
}
