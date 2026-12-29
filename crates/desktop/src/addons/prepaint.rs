//! Chromium can paint a page before the browser process receives OnLoadStart.
//! Run the small, time-bounded stylesheet installer in the primary V8 context.
//! No renderer receives the profile, credentials or any page data.
use super::*;
use std::cell::Cell;
use std::sync::atomic::{AtomicI32, Ordering};

const KEY: &str = "gesus-page-style";
const ROOMS: i32 = 1;
const LABS: i32 = 2;
const LIBRARY: i32 = 4;
const DARK: i32 = 8;
const LIGHT: i32 = 16;
const EN: i32 = 32;
const PROJECT: i32 = 64;
// The low bits encode styles. Higher bits order updates between processes.
const REVISION: i32 = 128;
static LATEST: AtomicI32 = AtomicI32::new(0);

fn options(p: &Preferences) -> i32 {
    let mut bits = 0;
    if p.booking_plus {
        if p.booking_rooms {
            bits |= ROOMS;
        }
        if p.booking_labs {
            bits |= LABS;
        }
        if p.booking_library {
            bits |= LIBRARY;
        }
    }
    if p.project_plus {
        bits |= PROJECT;
    }
    if p.theme == "dark" {
        bits |= DARK;
    }
    if p.theme == "light" {
        bits |= LIGHT;
    }
    if p.language == "en-US" {
        bits |= EN;
    }
    bits
}

// The browser process updates this value on the UI thread. A new renderer
// inherits current options even when it belongs to a long-lived tab.
pub(in crate::engine) fn update(p: &Preferences) -> Option<i32> {
    let old = LATEST.load(Ordering::Relaxed);
    let value = options(p);
    if old > 0 && old % REVISION == value {
        return None;
    }
    let new = (old / REVISION + 1) * REVISION + value;
    LATEST.store(new, Ordering::Relaxed);
    Some(new)
}

pub(in crate::engine) fn launch(cmd: &CommandLine) {
    let style = LATEST.load(Ordering::Relaxed);
    if style > 0
        && CefString::from(&cmd.switch_value(Some(&CefString::from("type")))).to_string()
            == "renderer"
    {
        cmd.append_switch_with_value(
            Some(&CefString::from(KEY)),
            Some(&CefString::from(style.to_string().as_str())),
        );
    }
}

pub(in crate::engine) fn view(private: bool) -> Option<DictionaryValue> {
    if private {
        return None;
    }
    let marker = dictionary_value_create()?;
    marker.set_int(Some(&CefString::from(KEY)), LATEST.load(Ordering::Relaxed));
    Some(marker)
}

pub(in crate::engine) fn notify(frame: &Frame, value: i32) {
    let Some(mut msg) = process_message_create(Some(&CefString::from(KEY))) else {
        return;
    };
    if let Some(args) = msg.argument_list() {
        args.set_int(0, value);
        frame.send_process_message(ProcessId::RENDERER, Some(&mut msg));
    }
}

fn initial_style() -> i32 {
    command_line_get_global()
        .and_then(|cmd| {
            CefString::from(&cmd.switch_value(Some(&CefString::from(KEY))))
                .to_string()
                .parse()
                .ok()
        })
        .unwrap_or_default()
}

thread_local! {
    static REGULAR: RefCell<BTreeSet<i32>> = const { RefCell::new(BTreeSet::new()) };
    static STYLE: Cell<i32> = Cell::new(initial_style());
}

fn site(url: &Url) -> Option<i32> {
    match (login_site(url)?, url.host_str()?, url.path()) {
        ("other", "booking.gc.sjtu.edu.cn", _) => Some(ROOMS),
        ("other", "labbooking.gc.sjtu.edu.cn", _) => Some(LABS),
        ("other", "libseat.sjtu.edu.cn", _) => Some(LIBRARY),
        ("other", "make.sjtu.edu.cn", "/") => Some(PROJECT),
        _ => None,
    }
}

fn theme(p: &Preferences, private: bool) -> Option<&'static str> {
    if private || !p.canvas_plus || !p.canvas_dashboard || p.campus_consent != Some(true) {
        return None;
    }
    Some(if !p.canvas_theme {
        "none"
    } else {
        match p.theme.as_str() {
            "light" => "light",
            "dark" => "dark",
            _ => "system",
        }
    })
}

fn dashboard(url: &Url) -> bool {
    login_site(url) == Some("canvas") && matches!(url.path(), "/" | "/dashboard" | "/dashboard/")
}

pub(super) fn release_if_disabled(frame: &Frame, url: &Url, prefs: &Preferences) {
    if dashboard(url) && theme(prefs, false).is_none() {
        run(frame, "window[Symbol.for('gesus.canvas.first-view')]?.()");
    } else if site(url) == Some(PROJECT) && !prefs.project_plus {
        run(frame, "window[Symbol.for('gesus.first-view')]?.()");
    }
}

// A spare renderer can predate consent and theme changes. Keep the Canvas
// registration on its WebContents so it survives cross-origin renderer swaps.
// Keep only the current theme. No site data or other preferences enter the script.
pub(in crate::engine) struct Script {
    pub(in crate::engine) mode: &'static str,
    pub(in crate::engine) identifier: String,
}

impl Engine {
    pub(in crate::engine) fn sync_canvas_style(&mut self, id: u32) {
        let Some(tab) = self.tabs.get_mut(&id) else {
            return;
        };
        let mode = theme(&self.prefs, self.bridge.private);
        if tab.crashed || !gesus_core::allowed_url(&tab.url) {
            return;
        }
        let Some(bid) = tab.browser().map(|b| b.identifier()) else {
            return;
        };
        // Coalesce preference changes in flight. The response will check the
        // current preferences again before keeping the registration.
        if tab.prepaint.as_ref().map(|s| s.mode) == mode
            || self
                .pending
                .values()
                .any(|p| matches!(p.read, resources::Read::Prepaint(_, b, _) if b == bid))
        {
            return;
        }
        if let Some(script) = tab.prepaint.take() {
            self.execute_cdp(
                id,
                "Page.removeScriptToEvaluateOnNewDocument",
                json!({"identifier":script.identifier}),
                mpsc::channel().0,
            );
        }
        let Some(mode) = mode else { return };
        // Redirects can land on the dashboard from another origin. The
        // document-start guard excludes every other page and all subframes.
        // Chromium applies document-start scripts only with Page enabled.
        self.execute_cdp(id, "Page.enable", json!({}), mpsc::channel().0);
        let source = format!(
            r#"if (window === top && location.origin === "https://oc.sjtu.edu.cn") ({})("{}")"#,
            include_str!("first-view.js"),
            mode
        );
        self.read_cdp(
            id,
            "Page.addScriptToEvaluateOnNewDocument",
            json!({"source":source}),
            mpsc::channel().0,
            resources::Read::Prepaint(id, bid, mode),
        );
    }
}

fn paint(frame: &Frame, ctx: &V8Context) {
    let Ok(url) = Url::parse(&CefString::from(&frame.url()).to_string()) else {
        return;
    };
    let Some(site) = site(&url) else { return };
    let flags = STYLE.get();
    if flags & site == 0 {
        return;
    }
    if !frame
        .v8_context()
        .is_some_and(|mut main| ctx.is_same(Some(&mut main)) != 0)
    {
        return;
    }
    let source = if site == PROJECT {
        format!("({})()", include_str!("first-view.js"))
    } else {
        let theme = if flags & DARK != 0 {
            "dark"
        } else if flags & LIGHT != 0 {
            "light"
        } else {
            "system"
        };
        format!(
            "({})(\"{}\",{})",
            include_str!("booking/preload.js"),
            theme,
            flags & EN != 0
        )
    };
    let mut value = None;
    let mut exception = None;
    ctx.eval(
        Some(&CefString::from(source.as_str())),
        None,
        1,
        Some(&mut value),
        Some(&mut exception),
    );
}

wrap_app! {
    pub struct RendererApp;
    impl App {
        fn render_process_handler(&self) -> Option<RenderProcessHandler> {
            Some(EarlyPaint::new())
        }
    }
}

wrap_render_process_handler! {
    struct EarlyPaint;
    impl RenderProcessHandler {
        fn on_browser_created(
            &self,
            browser: Option<&mut Browser>,
            info: Option<&mut DictionaryValue>,
        ) {
            let (Some(browser), Some(info)) = (browser, info) else {
                return;
            };
            let flags = info.int(Some(&CefString::from(KEY)));
            if flags > 0 {
                REGULAR.with_borrow_mut(|ids| ids.insert(browser.identifier()));
                STYLE.set(STYLE.get().max(flags));
            }
        }
        fn on_browser_destroyed(&self, browser: Option<&mut Browser>) {
            if let Some(browser) = browser {
                REGULAR.with_borrow_mut(|ids| ids.remove(&browser.identifier()));
            }
        }
        fn on_process_message_received(
            &self,
            _browser: Option<&mut Browser>,
            _frame: Option<&mut Frame>,
            source: ProcessId,
            message: Option<&mut ProcessMessage>,
        ) -> i32 {
            let Some(msg) = message else { return 0 };
            if source != ProcessId::BROWSER || CefString::from(&msg.name()).to_string() != KEY {
                return 0;
            }
            if let Some(args) = msg.argument_list() {
                STYLE.set(STYLE.get().max(args.int(0)));
            }
            1
        }
        fn on_context_created(
            &self,
            browser: Option<&mut Browser>,
            frame: Option<&mut Frame>,
            context: Option<&mut V8Context>,
        ) {
            if let (Some(browser), Some(frame), Some(ctx)) = (browser, frame, context) {
                if frame.is_main() != 0
                    && REGULAR.with_borrow(|ids| ids.contains(&browser.identifier()))
                {
                    paint(frame, ctx);
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_enabled_booking_and_project_pages_in_regular_tabs() {
        assert!(view(true).is_none());
        let mut prefs = Preferences {
            booking_plus: true,
            booking_rooms: true,
            booking_labs: false,
            booking_library: true,
            ..Default::default()
        };
        prefs.project_plus = true;
        assert_ne!(options(&prefs) & PROJECT, 0);
        prefs.project_plus = false;
        assert_eq!(options(&prefs) & PROJECT, 0);
        let sites = ROOMS | LABS | LIBRARY;
        assert_eq!(options(&prefs) & sites, ROOMS | LIBRARY);
        prefs.booking_plus = false;
        assert_eq!(options(&prefs) & sites, 0);
    }

    #[test]
    fn dashboard_prepaint_requires_explicit_consent_and_a_regular_tab() {
        let mut p = Preferences {
            canvas_plus: true,
            canvas_dashboard: true,
            canvas_theme: true,
            theme: "dark".into(),
            campus_consent: None,
            ..Default::default()
        };
        assert_eq!(theme(&p, false), None);
        p.campus_consent = Some(true);
        assert_eq!(theme(&p, false), Some("dark"));
        assert_eq!(theme(&p, true), None);
        p.canvas_theme = false;
        assert_eq!(theme(&p, false), Some("none"));
        p.canvas_dashboard = false;
        assert_eq!(theme(&p, false), None);
        p.canvas_dashboard = true;
        p.canvas_plus = false;
        assert_eq!(theme(&p, false), None);
    }

    #[test]
    fn early_styles_are_limited_to_exact_dashboard_routes() {
        assert_eq!(
            site(&Url::parse("https://make.sjtu.edu.cn/").unwrap()),
            Some(PROJECT)
        );
        assert_eq!(
            site(&Url::parse("https://make.sjtu.edu.cn/user/authorize").unwrap()),
            None
        );
        for (url, expected) in [
            ("https://oc.sjtu.edu.cn/", true),
            ("https://oc.sjtu.edu.cn/dashboard/", true),
            ("https://oc.sjtu.edu.cn/login", false),
            ("https://oc.sjtu.edu.cn/courses/42", false),
            ("https://oc.sjtu.edu.cn:1234/", false),
            ("https://oc.sjtu.edu.cn.example/", false),
            ("http://oc.sjtu.edu.cn/", false),
        ] {
            assert_eq!(dashboard(&Url::parse(url).unwrap()), expected);
        }
    }
}
