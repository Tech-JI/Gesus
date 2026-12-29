mod academics;
mod appearance;
mod campus_http;
mod canvas;
mod card_sync;
mod credentials;
mod engine;
pub use engine::addons::prepaint::RendererApp;
#[cfg(target_os = "macos")]
mod mac;
mod privacy;
mod public_campus;
mod server;
mod suggest;
use anyhow::{Context, Result};
use cef::*;
use gesus_core::Preferences;
use std::sync::mpsc;

#[cfg(target_os = "linux")]
pub const USER_AGENT:&str="Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36";
#[cfg(target_os = "windows")]
pub const USER_AGENT:&str="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36";
#[cfg(target_os = "macos")]
pub const USER_AGENT:&str="Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36";
pub fn run() -> Result<()> {
    run_with_args(cef::args::Args::new(), std::ptr::null_mut())
}

fn run_with_args(args: cef::args::Args, sandbox_info: *mut u8) -> Result<()> {
    #[cfg(target_os = "macos")]
    let _library = {
        let loader = library_loader::LibraryLoader::new(&std::env::current_exe()?, false);
        anyhow::ensure!(loader.load(), "无法加载 Chromium Framework");
        loader
    };
    let _ = api_hash(sys::CEF_API_VERSION_LAST, 0);
    let ret = execute_process(
        Some(args.as_main_args()),
        Some(&mut RendererApp::new()),
        sandbox_info,
    );
    if ret >= 0 {
        std::process::exit(ret)
    }
    #[cfg(target_os = "macos")]
    mac::setup_simple_application();
    let private = std::env::args().any(|arg| arg == "--private");
    let temporary = private
        .then(|| tempfile::Builder::new().prefix("gesus-private-").tempdir())
        .transpose()?;
    let profile = match &temporary {
        Some(dir) => dir.path().canonicalize()?,
        None => server::profile_dir()?,
    };
    std::fs::create_dir_all(&profile)?;
    // CEF compares canonical paths for the profile and its Shell context.
    #[cfg(target_os = "macos")]
    let profile = profile.canonicalize()?;
    let lock = std::fs::OpenOptions::new()
        .create(true)
        .write(true)
        .truncate(false)
        .open(profile.join("browser.lock"))?;
    lock.try_lock()
        .context("此配置已经由另一个 Gesus 进程使用")?;
    let mut prefs = if private {
        privacy::preferences()
    } else {
        Preferences::load(&profile.join("preferences.json"))?
    };
    if prefs.download_directory.is_empty() {
        prefs.download_directory = directories::UserDirs::new()
            .and_then(|d| d.download_dir().map(|p| p.to_string_lossy().into_owned()))
            .unwrap_or_else(|| profile.join("Downloads").to_string_lossy().into_owned());
    }
    if prefs.release_repository.is_empty() || prefs.release_repository == "Tech-JI/Gesus" {
        prefs.release_repository = "Tech-JI/Gesus".into();
        if let Some(repository) = option_env!("GC_RELEASE_REPOSITORY") {
            if gesus_core::valid_repository(repository) {
                prefs.release_repository = repository.into();
            }
        }
    }
    let (tx, rx) = mpsc::channel();
    let bridge = server::start(tx, prefs.mcp_enabled, profile.clone(), private)?;
    let language = prefs.language.clone();
    engine::setup(bridge.clone(), prefs, rx);
    let no_sandbox = std::env::args().any(|s| s == "--no-sandbox");
    let settings = Settings {
        no_sandbox: no_sandbox as i32,
        user_agent: CefString::from(USER_AGENT),
        locale: CefString::from(language.as_str()),
        root_cache_path: CefString::from(profile.to_string_lossy().as_ref()),
        cache_path: if private {
            CefString::default()
        } else {
            CefString::from(profile.to_string_lossy().as_ref())
        },
        log_severity: if !private && std::env::var_os("GC_EXTENSION_TEST_DIRECTORY").is_some() {
            LogSeverity::INFO
        } else {
            LogSeverity::DISABLE
        },
        log_file: if !private && std::env::var_os("GC_EXTENSION_TEST_DIRECTORY").is_some() {
            CefString::from(profile.join("cef.log").to_string_lossy().as_ref())
        } else {
            CefString::default()
        },
        persist_session_cookies: i32::from(!private),
        ..Default::default()
    };
    let mut app = engine::BrowserApp::new();
    anyhow::ensure!(
        initialize(
            Some(args.as_main_args()),
            Some(&settings),
            Some(&mut app),
            sandbox_info
        ) == 1,
        "Chromium 初始化失败"
    );
    #[cfg(target_os = "macos")]
    let _delegate = mac::setup_simple_app_delegate(&language);
    run_message_loop();
    bridge
        .stop
        .store(true, std::sync::atomic::Ordering::Relaxed);
    shutdown();
    drop(lock);
    if let Some(dir) = temporary {
        dir.close()
            .context("Could not remove temporary browser files")?;
    } else {
        let _ = std::fs::remove_file(profile.join("control.json"));
    }
    Ok(())
}

#[cfg(target_os = "windows")]
#[unsafe(no_mangle)]
unsafe extern "C" fn RunWinMain(
    instance: sys::HINSTANCE,
    _command_line: *const u8,
    _command_show: i32,
    sandbox_info: *mut u8,
) -> i32 {
    match run_with_args(cef::args::Args::from(MainArgs { instance }), sandbox_info) {
        Ok(()) => 0,
        Err(e) => {
            eprintln!("Gesus: {e:#}");
            1
        }
    }
}
