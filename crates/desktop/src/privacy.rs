//! A private window runs in its own browser process. CEF still needs a unique
//! root for process locks and installation data, even with an empty cache path.
use anyhow::Result;
use gesus_core::Preferences;
use serde_json::Value;
use std::io::{Read, Write};
use std::process::{Command, Stdio};

pub fn launch(prefs: &Preferences, link: Option<&str>) -> Result<()> {
    let mut command = Command::new(std::env::current_exe()?);
    // Keep the current display backend, but never inherit remote debugging,
    // extension, navigation or profile command-line arguments.
    command.args(std::env::args().skip(1).filter(|arg| {
        matches!(
            arg.as_str(),
            "--ozone-platform=x11" | "--ozone-platform=wayland" | "--disable-gpu"
        )
    }));
    if link.is_some() {
        command.arg("--private-link-stdin").stdin(Stdio::piped());
    }
    let mut child = command
        .arg("--private")
        .env("GESUS_PRIVATE_LANGUAGE", &prefs.language)
        .env("GESUS_PRIVATE_FONT_SIZE", prefs.font_size.to_string())
        .env("GESUS_PRIVATE_SEARCH", &prefs.search_engine)
        .env_remove("GESUS_PROFILE")
        .env_remove("GC_BROWSER_PROFILE")
        .env_remove("GESUS_READ_ONLY_PROFILE")
        .env_remove("GC_EXTENSION_TEST_DIRECTORY")
        .env_remove("GC_PRINT_TEST_PATH")
        .spawn()?;
    let link = link.map(str::to_owned);
    std::thread::spawn(move || {
        if let (Some(mut pipe), Some(url)) = (child.stdin.take(), link) {
            let _ = pipe.write_all(url.as_bytes());
        }
        let _ = child.wait();
    });
    Ok(())
}

pub fn initial_link() -> Option<String> {
    if !std::env::args().any(|a| a == "--private")
        || !std::env::args().any(|a| a == "--private-link-stdin")
    {
        return None;
    }
    const MAX_LINK_BYTES: u64 = 2 * 1024 * 1024;
    let mut url = String::new();
    std::io::stdin()
        .take(MAX_LINK_BYTES + 1)
        .read_to_string(&mut url)
        .ok()?;
    (url.len() <= MAX_LINK_BYTES as usize && gesus_core::allowed_url(&url)).then_some(url)
}

pub fn preferences() -> Preferences {
    let mut prefs = Preferences {
        auto_update_check: false,
        canvas_auto_sync: false,
        web_reader: gesus_core::WebReader {
            mode: "off".into(),
            ..Default::default()
        },
        canvas_plus: false,
        project_plus: false,
        booking_plus: false,
        booking_rooms: false,
        booking_labs: false,
        booking_library: false,
        canvas_dashboard: false,
        canvas_theme: false,
        canvas_grades: false,
        media_tools: false,
        quick_login_sites: vec![],
        ask_download_location: true,
        bookmarks: vec![],
        widgets: vec![],
        quick_links: vec![],
        theme: "dark".into(),
        ..Preferences::default()
    };
    if let Ok(size) = std::env::var("GESUS_PRIVATE_FONT_SIZE") {
        prefs.font_size = size.parse().unwrap_or(prefs.font_size).clamp(14, 20);
    }
    if std::env::var("GESUS_PRIVATE_LANGUAGE").as_deref() == Ok("en-US") {
        prefs.language = "en-US".into();
    }
    if let Ok(engine) = std::env::var("GESUS_PRIVATE_SEARCH") {
        if gesus_core::valid_search_engine(&engine) {
            prefs.search_engine = engine;
        } else {
            prefs.search_engine.clear();
        }
    }
    prefs
}

pub fn allowed_page(url: &str) -> bool {
    matches!(url, "gc://home" | "gc://downloads") || gesus_core::allowed_url(url)
}

// Enforce the boundary before dispatch, including operations handled on the
// HTTP thread. Future APIs must explicitly opt into private browsing.
pub fn allowed_command(method: &str, params: &Value) -> bool {
    match method {
        "state"
        | "viewport"
        | "overlay"
        | "tabs.geometry"
        | "ui.popup.close"
        | "window.private"
        | "window.new"
        | "window.minimize"
        | "window.maximize"
        | "window.fullscreen"
        | "window.close"
        | "window.confirm_close"
        | "browser.navigate"
        | "browser.zoom"
        | "browser.find"
        | "browser.edit"
        | "browser.devtools"
        | "ui.site_info"
        | "ui.save_page"
        | "browser.print"
        | "browser.downloads" => true,
        "ui.popup.open" => matches!(
            params["kind"].as_str(),
            Some("menu" | "tab" | "tabs" | "find" | "downloads")
        ),
        "browser.tabs" => matches!(
            params["action"].as_str(),
            Some(
                "list"
                    | "activate"
                    | "next"
                    | "previous"
                    | "close"
                    | "close-others"
                    | "close-right"
                    | "create"
                    | "duplicate"
                    | "pin"
                    | "mute"
                    | "drop"
                    | "move"
                    | "reorder"
            )
        ),
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn private_boundary_denies_profile_features_by_default() {
        let p = preferences();
        assert!(!p.mcp_enabled && !p.restore_tabs && !p.canvas_auto_sync && !p.auto_update_check);
        assert!(p.history.is_empty() && p.bookmarks.is_empty() && p.ask_download_location);
        for method in [
            "preferences.patch",
            "preferences.save",
            "browser.history",
            "auth.open",
            "campus.query",
            "canvas.source",
            "dining.query",
            "updates.check",
            "ui.extensions.open",
            "ui.extensions.list",
            "ui.extensions.permissions",
            "ui.media",
            "browser.snapshot",
            "future.api",
        ] {
            assert!(!allowed_command(method, &Value::Null));
        }
        assert!(!allowed_command(
            "ui.popup.open",
            &json!({"kind":"account"})
        ));
        assert!(!allowed_command(
            "browser.tabs",
            &json!({"action":"detach"})
        ));
        assert!(allowed_command("browser.tabs", &json!({"action":"create"})));
        for action in ["close-others", "close-right"] {
            assert!(allowed_command("browser.tabs", &json!({"action":action})));
        }
        assert!(allowed_command("window.confirm_close", &json!({})));
        assert!(!allowed_page("chrome://extensions/"));
        assert!(!allowed_page("gc://history"));
        assert!(allowed_page("https://example.org/"));
    }
}
