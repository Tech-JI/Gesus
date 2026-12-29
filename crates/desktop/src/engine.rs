use crate::canvas::{self, CanvasAdapter, LoginPage};
use crate::credentials::{campus_domain, CampusCookie, CredentialVault};
use crate::server::{Bridge, Command};
use cef::*;
use gesus_core::{campus_login, tab_address, CampusLogin, Link, Preferences};
use serde_json::{json, Value as Json};
use std::{
    cell::RefCell,
    collections::{BTreeMap, BTreeSet},
    sync::mpsc,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
#[path = "addons/mod.rs"]
pub(crate) mod addons;
#[path = "campus_session.rs"]
mod campus_session;
#[path = "dashboard_cache.rs"]
mod dashboard_cache;
#[cfg(target_os = "macos")]
#[path = "mac_content.rs"]
mod mac_content;
#[path = "student_sync.rs"]
mod student_sync;
#[cfg(target_os = "macos")]
use mac_content::ContentLayer;
#[cfg(not(target_os = "macos"))]
type ContentLayer = OverlayController;
#[path = "crx.rs"]
mod crx;
#[path = "extension_permissions.rs"]
mod extension_permissions;
#[path = "native_tools.rs"]
mod native_tools;
#[path = "navigation.rs"]
mod navigation;
#[path = "resources.rs"]
mod resources;
#[path = "tab_history.rs"]
mod tab_history;
#[path = "windows.rs"]
mod windows;
use windows::{CreateWindow, RepairBounds, WindowState};
#[path = "browser_ui.rs"]
mod ui;
thread_local! {
    static ENGINE: RefCell<Option<Engine>> = const { RefCell::new(None) };
}

// The renderer and the native layout delegate share one viewport per window.
type Viewport = std::rc::Rc<RefCell<Rect>>;
type Reply = mpsc::Sender<Json>;
struct Tab {
    id: u32,
    window_id: u32,
    url: String,
    title: String,
    view: Option<BrowserView>,
    overlay: Option<ContentLayer>,
    observer: Option<Registration>,
    prepaint: Option<addons::prepaint::Script>,
    loading: bool,
    crashed: bool,
    back: bool,
    forward: bool,
    revision: u64,
    pinned: bool,
    muted: bool,
    favicon: String,
    local_zoom: f64,
    atlas_flow: addons::AtlasFlow,
    trail: tab_history::History,
    download_opener: Option<(u32, Instant)>,
}

fn tab_text(value: &CefString) -> String {
    let mut text = value.to_string();
    // Chromium sometimes uses the URL without the scheme as a fallback title.
    if text.contains("otp_hint")
        || text.contains("answer_id=")
        || text.starts_with("wj.sjtu.edu.cn/")
    {
        if let Some(index) = text.find(['?', '#']) {
            text.truncate(index);
        }
    } else {
        text.truncate(tab_address(&text).len());
    }
    text
}

impl Tab {
    fn browser(&self) -> Option<Browser> {
        self.view.as_ref()?.browser()
    }

    fn reopen_url(&self) -> &str {
        if campus_login(&self.url) == Some(CampusLogin::Atlas) {
            "https://atlas.gcers.org/"
        } else if campus_login(&self.url) == Some(CampusLogin::Callback) {
            "https://oc.sjtu.edu.cn/"
        } else {
            &self.url
        }
    }

    fn summary(&self) -> Json {
        let level = if self.url.starts_with("gc://") {
            self.local_zoom
        } else {
            self.browser()
                .and_then(|b| b.host())
                .map(|h| h.zoom_level())
                .unwrap_or(0.0)
        };
        json!({"id":self.id,"url":self.url,"title":self.title,"loading":self.loading,"crashed":self.crashed && !self.url.starts_with("gc://"),"back":self.can_step(false),"forward":self.can_step(true),"revision":self.revision,"pinned":self.pinned,"muted":self.muted,"favicon":self.favicon,"zoom":(1.2_f64.powf(level)*100.0).round()})
    }
}
struct AuxiliaryView {
    window_id: u32,
    view: BrowserView,
    overlay: ContentLayer,
    page: LoginPage,
}
struct Pending {
    browser: i32,
    reply: Reply,
    deadline: Instant,
    read: resources::Read,
    _observer: Option<Registration>,
    crx_folder: Option<(i32, tempfile::TempDir)>,
}
struct DownloadControl {
    browser: Option<i32>,
    callback: Option<DownloadItemCallback>,
    cancel_requested: bool,
}
struct DownloadSource {
    window_id: u32,
    view: BrowserView,
    overlay: ContentLayer,
}
struct Engine {
    bridge: Bridge,
    prefs: Preferences,
    prefs_revision: u64,
    saved_prefs_revision: u64,
    history_edits: ui::HistoryEdits,
    photo: crate::appearance::Photo,
    rx: mpsc::Receiver<Command>,
    focused_window: u32,
    current_window: u32,
    next_window: u32,
    other_windows: BTreeMap<u32, WindowState>,
    closing_windows: BTreeSet<u32>,
    shell_restarts: BTreeMap<i32, Instant>,
    pending_closes: BTreeMap<u32, windows::PendingClose>,
    drag_session: String,
    auth_window: u32,
    window: Option<Window>,
    shell: Option<BrowserView>,
    ui_context: Option<RequestContext>,
    private_context: Option<RequestContext>,
    extensions_view: Option<BrowserView>,
    native_windows: BTreeMap<i32, Browser>,
    tabs: BTreeMap<u32, Tab>,
    tab_order: Vec<u32>,
    closed_tabs: Vec<String>,
    active: u32,
    next_tab: u32,
    restoring: bool,
    bounds: Viewport,
    tab_bar: Rect,
    address_bar: Rect,
    tab_rects: Vec<(u32, Rect)>,
    pending: BTreeMap<i32, Pending>,
    next_call: i32,
    downloads: Vec<Json>,
    download_callbacks: BTreeMap<String, DownloadControl>,
    download_session: String,
    crx_reviews: crx::Reviews,
    download_sources: BTreeMap<i32, DownloadSource>,
    download_paths: BTreeMap<String, std::path::PathBuf>,
    download_saved_at: Instant,
    popup: Option<ui::Popup>,
    find_result: Json,
    events: Vec<Json>,
    closing: bool,
    overlay: bool,
    campus: Json,
    campus_revision: u64,
    canvas: CanvasAdapter,
    vault: CredentialVault,
    planner: crate::academics::planner::Session,
    dashboard_cache: dashboard_cache::DashboardCache,
    services: student_sync::Services,
    capture: Option<mpsc::Receiver<Vec<CampusCookie>>>,
    capture_at: Instant,
    capture_dirty: bool,
    capture_generation: u64,
    canvas_generation: u64,
    auxiliary: Vec<AuxiliaryView>,
    auth_open: bool,
    fresh_login: Option<Vec<CampusCookie>>,
    login_requested: Option<u32>,
    auth_bounds: Rect,
}
fn with_engine(f: impl FnOnce(&mut Engine)) {
    ENGINE.with(|s| {
        if let Ok(mut e) = s.try_borrow_mut() {
            if let Some(e) = e.as_mut() {
                f(e)
            }
        }
    });
}
fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}
fn strarg<'a>(v: &'a Json, k: &str) -> &'a str {
    v[k].as_str().unwrap_or("")
}
// External tools use an explicit allowlist. New internal methods must opt in.
fn mcp_permitted(p: &Preferences, method: &str, params: &Json) -> bool {
    use gesus_core::McpBrowserAccess::{Control, Tabs};
    match method {
        "browser.tabs" => match strarg(params, "action") {
            "" | "list" => true,
            "create" | "activate" | "close" | "restore" | "reorder" | "detach" | "move" | "pin"
            | "mute" | "duplicate" => p.mcp_browser_access == Control,
            _ => false,
        },
        "browser.navigate" | "browser.act" => p.mcp_browser_access == Control,
        "browser.snapshot" | "browser.wait" | "browser.source" | "browser.resources"
        | "browser.resource" | "browser.screenshot" => p.mcp_browser_access != Tabs,
        "browser.files" => p.mcp_browser_access != Tabs && strarg(params, "action") == "downloads",
        "campus.services" | "campus.query" | "campus.refresh" => p.mcp_campus_access,
        _ => false,
    }
}
// SetBounds and Show can trigger synchronous layout.
fn update_layer(layer: &ContentLayer, visible: bool, bounds: &Rect) -> bool {
    if layer.is_valid() == 0 {
        return false;
    }
    let mut changed = false;
    if visible {
        let old = layer.bounds();
        if (old.x, old.y, old.width, old.height)
            != (bounds.x, bounds.y, bounds.width, bounds.height)
        {
            layer.set_bounds(Some(bounds));
            changed = true;
        }
    }
    if (layer.is_visible() != 0) != visible {
        layer.set_visible(i32::from(visible));
        changed = true;
    }
    changed
}

impl Engine {
    fn can_focus(&self) -> bool {
        #[cfg(target_os = "macos")]
        {
            crate::mac::is_active()
                && self.window.as_ref().is_some_and(|w| w.is_active() != 0)
                && !self.closing_windows.contains(&self.current_window)
        }
        #[cfg(not(target_os = "macos"))]
        {
            true
        }
    }

    fn state(&self, known: &Json) -> Json {
        // The caller may reuse the exact snapshot sent to this shell. A plain
        // state request always receives all preferences, including history.
        let previous = known["prefs_revision"].as_u64();
        let patch = previous
            .filter(|_| known["history_patch"] == true)
            .and_then(|rev| self.prefs_revision.checked_sub(rev))
            .and_then(|count| self.history_edits.patch(&self.prefs.history, count));
        let prefs =
            (previous != Some(self.prefs_revision) && patch.is_none()).then_some(&self.prefs);
        let campus = (known["campus_revision"].as_u64() != Some(self.campus_revision))
            .then_some(&self.campus);
        let mcp_path = std::env::current_exe()
            .ok()
            .map(|p| p.with_file_name(format!("gesus-mcp{}", std::env::consts::EXE_SUFFIX)))
            .filter(|p| !self.bridge.private && p.is_file());
        let profile_dir = (!self.bridge.private).then_some(&self.bridge.profile);
        let mut state = json!({"services":self.services_snapshot(),"photo_id":self.photo.id,"private":self.bridge.private,"mcp_path":mcp_path,"profile_dir":profile_dir,"window_id":self.current_window,"windows":self.window_summary(),"drag_session":self.drag_session,"recently_closed":self.closed_tabs.iter().rev().cloned().collect::<Vec<_>>(),"version":gesus_core::VERSION,"prefs":prefs,"prefs_revision":self.prefs_revision,"tabs":self.tab_order.iter().filter_map(|id|self.tabs.get(id)).map(Tab::summary).collect::<Vec<_>>(),"active":self.active,"downloads":self.downloads,"events":self.events,"native":true,"campus":campus,"campus_revision":self.campus_revision,"canvas":self.canvas.meta(),"auth":self.auth_meta(),"find":self.find_result,"fullscreen":self.window.as_ref().is_some_and(|w|w.is_fullscreen()!=0)});
        if let Some(patch) = patch {
            state["history_patch"] = patch;
        }
        state
    }

    fn update_paint_settings(&self) {
        if !self.bridge.private {
            if let Some(value) = addons::prepaint::update(&self.prefs) {
                for frame in self
                    .tabs
                    .values()
                    .filter_map(Tab::browser)
                    .filter_map(|b| b.main_frame())
                {
                    addons::prepaint::notify(&frame, value);
                }
            }
        }
    }

    fn preferences_changed(&mut self, previous: &Preferences) {
        self.update_paint_settings();
        if previous.media_tools != self.prefs.media_tools
            || previous.canvas_plus != self.prefs.canvas_plus
            || previous.project_plus != self.prefs.project_plus
            || previous.booking_plus != self.prefs.booking_plus
            || previous.canvas_dashboard != self.prefs.canvas_dashboard
            || previous.canvas_grades != self.prefs.canvas_grades
            || previous.quick_login != self.prefs.quick_login
            || previous.quick_login_sites != self.prefs.quick_login_sites
        {
            self.dismiss_addon_panels();
        }
        #[cfg(target_os = "macos")]
        if self.prefs.language != previous.language {
            crate::mac::install_menu(&self.prefs.language);
        }
        if self.prefs.font_size != previous.font_size
            || self.prefs.theme != previous.theme
            || self.prefs.accent_color != previous.accent_color
        {
            self.apply_web_appearance();
        }
        if self.prefs.theme != previous.theme
            || self.prefs.accent_color != previous.accent_color
            || self.prefs.appearance_style != previous.appearance_style
        {
            for frame in self
                .auxiliary
                .iter()
                .filter_map(|v| v.view.browser()?.main_frame())
            {
                navigation::layout_login(&frame, &self.prefs);
            }
        }
        self.update_addons(previous);
        if student_sync::enabled_widgets(&self.prefs) != student_sync::enabled_widgets(previous) {
            self.poll_services(student_sync::Refresh::Preferences);
        }
        self.bridge
            .enabled
            .store(self.prefs.mcp_enabled, std::sync::atomic::Ordering::Relaxed);
    }

    fn web_context(&self) -> Option<RequestContext> {
        if self.bridge.private {
            self.private_context.clone()
        } else {
            request_context_get_global_context()
        }
    }

    fn apply_web_appearance(&self) {
        let Some(context) = self.web_context() else {
            return;
        };
        let mode = match self.prefs.theme.as_str() {
            "light" => ColorVariant::LIGHT,
            "dark" => ColorVariant::DARK,
            _ => ColorVariant::SYSTEM,
        };
        if context.chrome_color_scheme_mode() != mode {
            context.set_chrome_color_scheme(mode, 0);
        }
        if !self.bridge.private {
            let color = u32::from_str_radix(self.prefs.accent_color.trim_start_matches('#'), 16)
                .unwrap_or(0x275ec5)
                | 0xff000000;
            if context.chrome_color_scheme_color() != color {
                context.set_chrome_color_scheme(ColorVariant::TONAL_SPOT, color);
            }
        }
        let Some(mut value) = value_create() else {
            return;
        };
        for key in [
            "credentials_enable_service",
            "profile.password_manager_enabled",
        ] {
            let key = CefString::from(key);
            if context.can_set_preference(Some(&key)) != 0 {
                value.set_bool(0);
                context.set_preference(
                    Some(&key),
                    Some(&mut value),
                    Some(&mut CefString::from("")),
                );
            }
        }
        let size = i32::from(self.prefs.font_size);
        for (key, pixels) in [
            ("webkit.webprefs.default_font_size", size),
            ("webkit.webprefs.default_fixed_font_size", size - 3),
        ] {
            value.set_int(pixels);
            let mut error = CefString::from("");
            if context.set_preference(
                Some(&CefString::from(key)),
                Some(&mut value),
                Some(&mut error),
            ) == 0
            {
                eprintln!("Cannot set {key}: {error}");
            }
        }
    }

    fn restore_session(&mut self) {
        // The initial home tab is created before the shell reads saved settings.
        // Suppress writes until every saved web view has been recreated.
        let mut active = self.active;
        if self.prefs.restore_tabs {
            let saved = self.prefs.saved_tabs.clone();
            let flags = self.prefs.saved_tab_flags.clone();
            for (url, flag) in saved.iter().zip(flags) {
                if let Ok(id) = self.create_tab(url) {
                    if let Some(tab) = self.tabs.get_mut(&id) {
                        tab.pinned = flag.pinned;
                        tab.muted = flag.muted;
                        if flag.muted {
                            if let Some(host) = tab.browser().and_then(|browser| browser.host()) {
                                host.set_audio_muted(1);
                            }
                        }
                        if flag.active {
                            active = id;
                        }
                    }
                }
            }
            self.tab_order.sort_by_key(|id| !self.tabs[id].pinned);
        }
        self.restoring = false;
        self.active = active;
        self.visibility();
    }

    fn save_profile(&mut self) -> Result<(), String> {
        self.prefs_revision += 1;
        self.history_edits = Default::default();
        if self.restoring || self.bridge.private {
            return Ok(());
        }
        // Preserve tab-strip order, including multiple visits to the same URL.
        let order = self
            .tab_order
            .iter()
            .chain(self.other_windows.values().flat_map(|w| w.tab_order.iter()));
        (self.prefs.saved_tabs, self.prefs.saved_tab_flags) = order
            .filter_map(|id| self.tabs.get(id))
            .filter(|t| {
                self.prefs.restore_tabs
                    && gesus_core::allowed_url(&t.url)
                    && campus_login(&t.url).is_none()
            })
            .take(50)
            .map(|t| {
                (
                    t.url.clone(),
                    gesus_core::TabFlags {
                        pinned: t.pinned,
                        muted: t.muted,
                        active: t.id == self.active,
                    },
                )
            })
            .unzip();
        self.write_profile()
    }

    fn write_profile(&mut self) -> Result<(), String> {
        let visits = self.prefs.history.len();
        let result = self
            .prefs
            .save(&self.bridge.profile.join("preferences.json"))
            .map_err(|err| err.to_string());
        if visits != self.prefs.history.len() {
            // Validation can filter a record. No earlier suffix is reusable.
            self.prefs_revision += 1;
            self.history_edits = Default::default();
        }
        result?;
        self.saved_prefs_revision = self.prefs_revision;
        Ok(())
    }

    // A tab-strip change has no on-disk representation when restore is off.
    // Still flush visits and title updates since the last successful save,
    // and clear any old restore list left by an earlier configuration.
    fn persist_tabs(&mut self) {
        if self.restoring || self.bridge.private {
            return;
        }
        if self.prefs.restore_tabs || !self.prefs.saved_tabs.is_empty() {
            self.persist();
        } else if self.saved_prefs_revision != self.prefs_revision {
            // Visits already have their own revision, shared by every window.
            if let Err(e) = self.write_profile() {
                eprintln!("Failed to save preferences: {e}");
            }
        }
    }

    fn persist(&mut self) {
        if let Err(e) = self.save_profile() {
            eprintln!("Failed to save preferences: {e}");
        }
    }

    fn visibility(&self) {
        if self.closing || self.closing_windows.contains(&self.current_window) {
            return;
        }
        let bounds = self.bounds.borrow().clone();
        let show_content = !self.overlay
            && !(self.auth_open && self.auth_window == self.current_window)
            && bounds.width > 0
            && bounds.height > 0;
        if let Some(view) = &self.extensions_view {
            let visible = show_content
                && self.tabs.get(&self.active).is_some_and(|tab| {
                    tab.window_id == self.current_window
                        && !tab.crashed
                        && gesus_core::is_extensions_url(&tab.url)
                });
            if visible {
                native_tools::fit_manager(&View::from(view), &bounds);
            }
            if (view.is_visible() != 0) != visible {
                view.set_visible(visible as i32);
            }
        }
        let mut changed = false;
        for tab in self
            .tabs
            .values()
            .filter(|t| t.window_id == self.current_window)
        {
            if let Some(controller) = &tab.overlay {
                let visible = show_content
                    && tab.id == self.active
                    && !tab.crashed
                    && !tab.url.starts_with("gc://");
                changed |= update_layer(controller, visible, &bounds);
            }
        }
        for (i, item) in self.auxiliary.iter().enumerate() {
            if item.window_id == self.current_window {
                let visible = self.auth_open
                    && item.page == LoginPage::Waiting
                    && i + 1 == self.auxiliary.len()
                    && self.auth_bounds.width > 0
                    && self.auth_bounds.height > 0;
                changed |= update_layer(&item.overlay, visible, &self.auth_bounds);
            }
        }
        // Repositioning a CEF widget can raise it above the menu.
        if changed && !cfg!(target_os = "macos") {
            if let Some(popup) = &self.popup {
                if popup.overlay.is_valid() != 0 {
                    popup.overlay.set_visible(0);
                    popup.overlay.set_visible(1);
                }
            }
        }
    }

    fn attach_content(&self, view: &BrowserView) -> Result<ContentLayer, String> {
        let window = self.window.as_ref().ok_or("窗口尚未初始化")?;
        #[cfg(target_os = "macos")]
        {
            let layer = ContentLayer::attach(window, view, &self.bounds.borrow())?;
            if let Some(popup) = &self.popup {
                popup.overlay.raise(window);
            }
            Ok(layer)
        }
        #[cfg(not(target_os = "macos"))]
        {
            let controller = window
                .add_overlay_view(Some(&mut View::from(view)), DockingMode::CUSTOM, 1)
                .ok_or("网页区域创建失败")?;
            controller.set_bounds(Some(&self.bounds.borrow()));
            Ok(controller)
        }
    }

    fn normalize_page(&self, url: &str) -> anyhow::Result<String> {
        let url = gesus_core::normalize_url(url, &self.prefs.search_engine)?;
        anyhow::ensure!(
            !self.bridge.private || crate::privacy::allowed_page(&url),
            "Private windows only open web pages and current downloads."
        );
        Ok(url)
    }

    // The extension manager has a single BrowserView.
    fn activate_manager(&mut self, except: Option<u32>) -> Option<u32> {
        let (id, owner) = self
            .tabs
            .values()
            .find(|t| Some(t.id) != except && gesus_core::is_extensions_url(&t.url))
            .map(|t| (t.id, t.window_id))?;
        let switch_window = owner != self.current_window && self.can_focus();
        if !self.select_window(owner) {
            return None;
        }
        self.active = id;
        self.visibility();
        if switch_window {
            if let Some(w) = &self.window {
                w.show();
                w.activate();
            }
        }
        Some(id)
    }

    fn create_tab(&mut self, url: &str) -> Result<u32, String> {
        self.open_tab(url, false)
    }

    fn open_tab(&mut self, url: &str, background: bool) -> Result<u32, String> {
        let url = self.normalize_page(url).map_err(|e| e.to_string())?;
        if gesus_core::is_extensions_url(&url) {
            if background {
                if let Some(tab) = self
                    .tabs
                    .values()
                    .find(|t| gesus_core::is_extensions_url(&t.url))
                {
                    return Ok(tab.id);
                }
            }
            if let Some(id) = self.activate_manager(None) {
                return Ok(id);
            }
        }
        let id = self.next_tab;
        self.next_tab += 1;
        let address = tab_address(&url);
        self.tabs.insert(
            id,
            Tab {
                id,
                window_id: self.current_window,
                url: address.into(),
                title: if url.starts_with("gc://") {
                    local_title(&url).into()
                } else {
                    address.into()
                },
                view: None,
                overlay: None,
                observer: None,
                prepaint: None,
                loading: false,
                crashed: false,
                back: false,
                forward: false,
                revision: 0,
                pinned: false,
                muted: false,
                favicon: String::new(),
                local_zoom: 0.0,
                atlas_flow: Default::default(),
                trail: tab_history::History::default(),
                download_opener: None,
            },
        );
        self.tab_order.push(id);
        let previous = self.active;
        if !background || !self.tab_order.contains(&previous) {
            self.active = id;
        }
        if !url.starts_with("gc://") {
            if let Err(error) = self.load(id, &url) {
                self.tabs.remove(&id);
                self.tab_order.retain(|&t| t != id);
                self.active = previous;
                self.visibility();
                return Err(error);
            }
        }
        self.visibility();
        self.persist_tabs();
        Ok(id)
    }

    fn remove_tab(&mut self, id: u32) {
        self.remove_tabs(&BTreeSet::from([id]));
    }

    fn remove_tabs(&mut self, targets: &BTreeSet<u32>) {
        let mut removed = Vec::new();
        let mut kept = 0;
        let mut next = None;
        self.tab_order.retain(|id| {
            if targets.contains(id) {
                if *id == self.active {
                    next = Some(kept);
                }
                removed.push(*id);
                false
            } else {
                kept += 1;
                true
            }
        });
        if removed.is_empty() {
            return;
        }
        for id in removed {
            let Some(tab) = self.tabs.remove(&id) else {
                continue;
            };
            if !self.bridge.private && campus_login(&tab.url).is_none() {
                self.closed_tabs.push(tab.url.clone());
            }
            if self.closed_tabs.len() > 30 {
                self.closed_tabs.remove(0);
            }
            self.close_tab_content(tab);
        }
        if self.tab_order.is_empty() {
            let mut task = WindowAction::new("window.close".into(), self.current_window);
            post_task(ThreadId::UI, Some(&mut task));
        } else if let Some(next) = next {
            self.active = self.tab_order[next.min(self.tab_order.len() - 1)];
        }
        self.visibility();
        self.persist_tabs();
    }

    fn has_download(&self, source: i32) -> bool {
        self.download_callbacks
            .values()
            .any(|c| c.browser == Some(source))
    }

    fn close_tab_content(&mut self, tab: Tab) {
        if let Some(view) = tab.view {
            if gesus_core::is_extensions_url(&tab.url) {
                view.set_visible(0);
            } else {
                self.close_web_view(tab.window_id, view, tab.overlay);
            }
        }
    }

    // Closing a tab and replacing its view with the extensions manager both
    // retire the document. CEF needs the originating BrowserView for callbacks,
    // so keep just a hidden blank view until its last transfer settles.
    fn close_web_view(&mut self, window_id: u32, view: BrowserView, layer: Option<ContentLayer>) {
        let Some(overlay) = layer else {
            return self.release_view(view, None);
        };
        if let Some(browser) = view.browser() {
            let source = browser.identifier();
            if self.has_download(source) && overlay.is_valid() != 0 {
                if let Some(frame) = browser.main_frame() {
                    self.cancel_browser_calls(source);
                    overlay.set_visible(0);
                    frame.load_url(Some(&CefString::from("about:blank")));
                    self.download_sources.insert(
                        source,
                        DownloadSource {
                            window_id,
                            view,
                            overlay,
                        },
                    );
                    return;
                }
            }
        }
        self.release_view(view, Some(overlay));
    }

    fn transfer_downloads(&mut self, target: u32) {
        let owner = self.current_window;
        let sources: Vec<_> = self
            .tabs
            .values()
            .filter(|t| {
                t.window_id == owner
                    && t.overlay.is_some()
                    && t.browser()
                        .is_some_and(|b| self.has_download(b.identifier()))
            })
            .map(|t| t.id)
            .collect();
        for id in sources {
            if let Some(tab) = self.tabs.remove(&id) {
                self.tab_order.retain(|&i| i != id);
                self.close_tab_content(tab);
            }
        }
        let views: Vec<_> = self
            .download_sources
            .iter()
            .filter(|(_, t)| t.window_id == owner)
            .map(|(&id, _)| id)
            .collect();
        if views.is_empty() || !self.select_window(target) {
            return;
        }
        for id in views {
            let Some(mut source) = self.download_sources.remove(&id) else {
                continue;
            };
            if source.overlay.is_valid() != 0 {
                source.overlay.destroy();
            }
            if let Ok(layer) = self.attach_content(&source.view) {
                layer.set_visible(0);
                source.window_id = target;
                source.overlay = layer;
                self.download_sources.insert(id, source);
            } else {
                self.release_view(source.view, None);
            }
        }
        self.select_window(owner);
    }

    fn release_view(&mut self, view: BrowserView, overlay: Option<ContentLayer>) {
        let browser = view.browser();
        if let Some(browser) = &browser {
            self.cancel_browser_calls(browser.identifier());
        }
        if let Some(controller) = overlay {
            if controller.is_valid() != 0 {
                controller.set_visible(0);
                controller.destroy();
            }
        }
        if view.is_attached() != 0 {
            if let Some(window) = &self.window {
                window.remove_child_view(Some(&mut View::from(&view)));
            }
        }
        if let Some(browser) = browser {
            let mut task = CloseTab::new(browser);
            post_task(ThreadId::UI, Some(&mut task));
        }
    }

    fn load(&mut self, id: u32, url: &str) -> Result<(), String> {
        let Some(tab) = self.tabs.get_mut(&id) else {
            return Err("标签页不存在".into());
        };
        tab.download_opener = None;
        if gesus_core::is_extensions_url(url) {
            if self.activate_manager(Some(id)).is_some() {
                return Ok(());
            }
            let view = self.extensions_view.clone().ok_or("扩展视图尚未初始化")?;
            let old = self.tabs.get_mut(&id).unwrap();
            old.observer = None;
            old.prepaint = None;
            old.crashed = false;
            let owner = old.window_id;
            let overlay = old.overlay.take();
            let previous = old.view.replace(view.clone());
            old.url = url.into();
            old.title = "扩展程序".into();
            old.revision += 1;
            if let Some(previous) = previous {
                if previous.browser().map(|b| b.identifier())
                    != view.browser().map(|b| b.identifier())
                {
                    self.close_web_view(owner, previous, overlay);
                }
            }
            if let Some(frame) = view.browser().and_then(|b| b.main_frame()) {
                if CefString::from(&frame.url()).to_string() != url {
                    frame.load_url(Some(&CefString::from(url)));
                }
            }
            self.visibility();
            return Ok(());
        }
        let permanent = self
            .extensions_view
            .as_ref()
            .and_then(|v| v.browser())
            .map(|b| b.identifier());
        let tab = self.tabs.get_mut(&id).unwrap();
        if tab
            .browser()
            .is_some_and(|b| Some(b.identifier()) == permanent)
        {
            tab.observer = None;
            tab.prepaint = None;
            tab.crashed = false;
            if let Some(view) = tab.view.take() {
                view.set_visible(0);
            }
        }
        tab.url = tab_address(url).into();
        tab.revision += 1;
        tab.favicon.clear();
        if url.starts_with("gc://") {
            tab.title = local_title(url).into();
            tab.loading = false;
            self.visibility();
            return Ok(());
        }
        if !gesus_core::allowed_url(url) {
            return Err("只允许 HTTP 与 HTTPS 网页".into());
        }
        tab.loading = true;
        tab.title.clear();
        if let Some(frame) = tab.browser().and_then(|b| b.main_frame()) {
            self.sync_canvas_style(id);
            frame.load_url(Some(&CefString::from(url)));
        } else {
            let mut client = BrowserClient::new();
            let mut delegate = ContentDelegate::new();
            let context = if self.bridge.private {
                Some(
                    self.private_context
                        .as_mut()
                        .ok_or("Private context unavailable")?,
                )
            } else {
                None
            };
            let view = browser_view_create(
                Some(&mut client),
                Some(&CefString::from(url)),
                Some(&BrowserSettings::default()),
                addons::prepaint::view(self.bridge.private).as_mut(),
                context,
                Some(&mut delegate),
            )
            .ok_or("创建网页失败")?;
            let controller = self.attach_content(&view)?;
            let tab = self.tabs.get_mut(&id).unwrap();
            tab.view = Some(view);
            tab.overlay = Some(controller);
            self.sync_canvas_style(id);
        }
        self.visibility();
        Ok(())
    }

    fn execute_cdp(&mut self, id: u32, method: &str, params: Json, reply: Reply) {
        self.read_cdp(id, method, params, reply, resources::Read::Standard)
    }

    fn read_cdp(
        &mut self,
        id: u32,
        method: &str,
        params: Json,
        reply: Reply,
        read: resources::Read,
    ) {
        let Some(host) = self
            .tabs
            .get(&id)
            .filter(|t| !t.crashed && !t.url.starts_with("gc://"))
            .and_then(Tab::browser)
            .and_then(|b| b.host())
        else {
            let _ = reply.send(json!({"error":"请先选择一个真实网页标签"}));
            return;
        };
        // Share a single observer per tab across automation and document scripts.
        if let Some(tab) = self.tabs.get_mut(&id) {
            if tab.observer.is_none() {
                let mut observer = DevObserver::new();
                tab.observer = host.add_dev_tools_message_observer(Some(&mut observer));
                if tab.observer.is_none() {
                    let _ = reply.send(json!({"error":"页面控制通道创建失败"}));
                    return;
                }
            }
        }
        self.send_cdp(&host, method, params, reply, read, None);
    }

    fn send_cdp(
        &mut self,
        host: &BrowserHost,
        method: &str,
        params: Json,
        reply: Reply,
        read: resources::Read,
        observer: Option<Registration>,
    ) {
        let Some(browser) = host.browser() else {
            let _ = reply.send(json!({"error":"页面已关闭"}));
            return;
        };
        let call = self.next_call;
        self.next_call += 1;
        let msg = json!({"id":call,"method":method,"params":params});
        let bytes = serde_json::to_vec(&msg).unwrap();
        self.pending.insert(
            call,
            Pending {
                browser: browser.identifier(),
                reply,
                deadline: Instant::now() + Duration::from_secs(15),
                read,
                _observer: observer,
                crx_folder: None,
            },
        );
        if host.send_dev_tools_message(Some(&bytes)) == 0 {
            if let Some(p) = self.pending.remove(&call) {
                let _ = p.reply.send(json!({"error":"页面控制命令未被接受"}));
            }
        }
    }

    // Browser identifiers survive a window transfer. A removed tab's CDP
    // observer may never receive the result for an outstanding promise.
    fn cancel_browser_calls(&mut self, browser: i32) {
        self.pending.retain(|_, call| {
            if call.browser != browser {
                return true;
            }
            let _ = call
                .reply
                .send(json!({"error":"页面已关闭或渲染进程已退出"}));
            false
        });
    }

    fn renderer_state(&mut self, browser: i32, crashed: bool) {
        if crashed {
            self.cancel_browser_calls(browser);
            if let Some(owner) = self.shell_owner(browser) {
                // Rate-limit restarts without abandoning a shell that crashes
                // twice. Ignore duplicate notifications for a queued restart.
                let now = Instant::now();
                let mut restart = now;
                if let Some(&last) = self.shell_restarts.get(&browser) {
                    if last > now {
                        return;
                    }
                    restart = now.max(last + Duration::from_secs(3));
                }
                self.shell_restarts.insert(browser, restart);
                let mut task = windows::RestartShell::new(owner, browser);
                post_delayed_task(
                    ThreadId::UI,
                    Some(&mut task),
                    (restart - now).as_millis() as i64,
                );
                return;
            }
        }
        let Some(tab) = self.tabs.values_mut().find(|tab| {
            tab.crashed != crashed && tab.browser().is_some_and(|b| b.identifier() == browser)
        }) else {
            if crashed {
                self.login_page_loaded(browser, LoginPage::Failed);
                if let Some(owner) = self.browser_window(browser) {
                    let mut task = ui::DismissPopup::new(owner, Some(browser));
                    post_task(ThreadId::UI, Some(&mut task));
                }
            }
            return;
        };
        tab.crashed = crashed;
        tab.revision += 1;
        if crashed {
            tab.loading = false;
            tab.observer = None;
            tab.prepaint = None;
        }
        let owner = tab.window_id;
        if !crashed {
            let id = tab.id;
            self.sync_canvas_style(id);
        }
        let previous = self.current_window;
        if self.select_window(owner) {
            self.visibility();
            self.select_window(previous);
        }
    }

    fn evaluate(&mut self, id: u32, expression: String, reply: Reply) {
        self.execute_cdp(id,"Runtime.evaluate",json!({"expression":expression,"returnByValue":true,"awaitPromise":true,"userGesture":true}),reply)
    }

    fn handle(&mut self, c: Command) {
        let owner = c.params["window_id"]
            .as_u64()
            .map(|id| id as u32)
            .or_else(|| {
                c.params["tab_id"]
                    .as_u64()
                    .and_then(|id| self.tabs.get(&(id as u32)))
                    .map(|t| t.window_id)
            })
            .unwrap_or(self.focused_window);
        if !self.select_window(owner) {
            let _ = c.reply.send(json!({"error":"窗口已关闭"}));
            return;
        }
        let id = c.params["tab_id"].as_u64().unwrap_or(self.active as u64) as u32;
        let mut result = json!({"ok":true});
        if c.external {
            if !self.prefs.mcp_enabled {
                let _ = c.reply.send(json!({"error":"MCP 已关闭"}));
                return;
            }
            let permitted = mcp_permitted(&self.prefs, &c.method, &c.params);
            self.events
                .push(json!({"time":now(),"method":c.method,"tab_id":id,"denied":!permitted}));
            if self.events.len() > 100 {
                self.events.remove(0);
            }
            if !permitted {
                let _ = c
                    .reply
                    .send(json!({"error":"MCP 权限不足 / Not allowed by MCP access settings"}));
                return;
            }
        }
        // A shell may post a command just before its tab moves. Only the
        // explicit transfer operations can target a tab in another window.
        let transfer =
            c.method == "browser.tabs" && matches!(strarg(&c.params, "action"), "move" | "drop");
        if c.method.starts_with("browser.")
            && c.params["window_id"].is_u64()
            && c.params["tab_id"].is_u64()
            && !transfer
            && !self.tab_order.contains(&id)
        {
            let _ = c
                .reply
                .send(json!({"error":"标签页已关闭或已移至其他窗口"}));
            return;
        }
        if !self.campus_enabled()
            && (c.method.starts_with("canvas.")
                || (c.method.starts_with("auth.") && c.method != "auth.consent")
                || (c.method.starts_with("campus.")
                    && !(c.params["service"] == "dining"
                        && matches!(c.method.as_str(), "campus.query" | "campus.refresh"))))
        {
            let _ = c.reply.send(
                json!({"error":"请先允许校园服务使用本机登录会话","status":"consent_required"}),
            );
            return;
        }
        if self.ui_command(&c, id) {
            return;
        }
        match c.method.as_str() {
            "state" => result = self.state(&c.params),
            "ui.services.refresh" if !c.external && self.campus_enabled() => {
                if let Some(refresh) = student_sync::Refresh::manual(&c.params) {
                    self.poll_services(refresh);
                    result = self.services_snapshot();
                } else {
                    result = json!({"error":"未知校园服务"});
                }
            }
            "ui.suggest" if !c.external => {
                if !self.bridge.private && self.prefs.search_suggestions {
                    crate::suggest::complete(c, &self.prefs.search_engine);
                    return;
                }
                result = json!({"terms":[]});
            }
            "ui.media" if !c.external && !self.bridge.private => {
                self.media_command(id, c);
                return;
            }
            "debug.window" if cfg!(debug_assertions) => {
                result = json!({"devtools":self.tabs.values().filter(|t|t.window_id==self.current_window).map(|t|json!({"tab_id":t.id,"opened":self.page_browser(t.id).and_then(|b|b.host()).is_some_and(|h|h.has_dev_tools()!=0)})).collect::<Vec<_>>(),"native_windows":self.native_windows.values().map(|b|json!({"id":b.identifier(),"url":b.main_frame().map(|f|CefString::from(&f.url()).to_string())})).collect::<Vec<_>>(),"popup":self.popup.as_ref().map(|p|json!({"kind":p.kind,"rect":rect_json(p.overlay.bounds()),"visible":p.overlay.is_visible()!=0})),"auxiliary":self.auxiliary.iter().map(|v|json!({"rect":rect_json(v.overlay.bounds()),"visible":v.overlay.is_visible()!=0})).collect::<Vec<_>>(),"modal":self.overlay,"requested":rect_json(self.bounds.borrow().clone()),"window":self.window.as_ref().map(|w|rect_json(w.client_area_bounds_in_screen())),"shell":self.shell.as_ref().map(|v|rect_json(v.bounds())),"views":self.tabs.values().filter(|t|t.window_id==self.current_window).filter_map(|t|t.view.as_ref().map(|v|json!({"id":t.id,"rect":rect_json(v.bounds()),"visible":t.overlay.as_ref().map_or_else(||v.is_visible()!=0,|o|o.is_valid()!=0&&o.is_visible()!=0),"overlay":t.overlay.as_ref().map(|o|rect_json(o.bounds()))}))).collect::<Vec<_>>()});
            }
            #[cfg(all(target_os = "macos", debug_assertions))]
            "debug.menu" if !c.external && crate::mac::background_test() => {
                result = navigation::test_menu();
            }
            #[cfg(all(target_os = "macos", debug_assertions))]
            "debug.mac_select_all" if !c.external && crate::mac::background_test() => {
                result = json!({"handled": self.window.as_ref().is_some_and(crate::mac::test_select_all)});
            }
            #[cfg(all(target_os = "macos", debug_assertions))]
            "debug.mac" if !c.external => {
                result = self
                    .window
                    .as_ref()
                    .map(crate::mac::test_state)
                    .unwrap_or(Json::Null);
            }
            #[cfg(debug_assertions)]
            "debug.bounds" if !c.external => {
                let mut task = NativeBounds::new(
                    self.current_window,
                    Rect {
                        x: c.params["x"].as_i64().unwrap_or(0) as i32,
                        y: c.params["y"].as_i64().unwrap_or(0) as i32,
                        width: c.params["width"].as_i64().unwrap_or(760).clamp(720, 3000) as i32,
                        height: c.params["height"].as_i64().unwrap_or(900).clamp(480, 2200) as i32,
                    },
                );
                post_task(ThreadId::UI, Some(&mut task));
            }
            #[cfg(debug_assertions)]
            "debug.resize" if !c.external => {
                let mut task = NativeResize::new(
                    c.params["width"].as_i64().unwrap_or(1100).clamp(720, 3000) as i32,
                    c.params["height"].as_i64().unwrap_or(800).clamp(480, 2000) as i32,
                    self.current_window,
                );
                post_task(ThreadId::UI, Some(&mut task));
            }
            #[cfg(debug_assertions)]
            "debug.key" if !c.external => {
                let mut task = NativeKey::new(
                    c.params["key_code"].as_i64().unwrap_or(0).clamp(0, 255) as i32,
                    c.params["flags"].as_u64().unwrap_or(0) as u32,
                    self.current_window,
                );
                post_task(ThreadId::UI, Some(&mut task));
            }
            #[cfg(debug_assertions)]
            "debug.pointer" if !c.external => {
                #[cfg(all(target_os = "macos", debug_assertions))]
                if c.params["button"] == "right" && crate::mac::background_test() {
                    navigation::TEST_LINK_ITEM.set(
                        c.params["link_menu_index"]
                            .as_u64()
                            .filter(|i| *i < 64)
                            .map(|i| i as usize),
                    );
                }
                let mut task = NativePointer::new(
                    c.params["x"].as_i64().unwrap_or(0) as i32,
                    c.params["y"].as_i64().unwrap_or(0) as i32,
                    self.current_window,
                    c.params["move_only"].as_bool().unwrap_or(false),
                    c.params["button"] == "right",
                );
                post_task(ThreadId::UI, Some(&mut task));
            }

            "preferences.save" if !c.external => {
                match serde_json::from_value::<Preferences>(c.params.clone()) {
                    Ok(mut p) => match p.validate() {
                        Ok(()) => {
                            p.campus_consent = self.prefs.campus_consent;
                            p.history = self.prefs.history.clone();
                            let previous = std::mem::replace(&mut self.prefs, p);
                            self.preferences_changed(&previous);
                            self.persist();
                            result = json!({"ok":true,"prefs":self.prefs});
                        }
                        Err(e) => result = json!({"error":e.to_string()}),
                    },
                    Err(e) => result = json!({"error":e.to_string()}),
                }
            }
            "overlay" => {
                self.overlay = c.params["visible"].as_bool().unwrap_or(false);
                self.visibility();
                if self.overlay && self.can_focus() {
                    if let Some(h) = self
                        .shell
                        .as_ref()
                        .and_then(|v| v.browser())
                        .and_then(|b| b.host())
                    {
                        h.set_focus(1);
                    }
                }
            }
            "viewport" => {
                *self.bounds.borrow_mut() = Rect {
                    x: c.params["x"].as_i64().unwrap_or(0) as i32,
                    y: c.params["y"].as_i64().unwrap_or(0) as i32,
                    width: c.params["width"].as_i64().unwrap_or(800).max(0) as i32,
                    height: c.params["height"].as_i64().unwrap_or(600).max(0) as i32,
                };
                self.visibility();
            }
            "tabs.geometry" if !c.external => {
                let rect = |v: &Json| Rect {
                    x: v["x"].as_f64().unwrap_or(0.) as i32,
                    y: v["y"].as_f64().unwrap_or(0.) as i32,
                    width: v["width"].as_f64().unwrap_or(0.) as i32,
                    height: v["height"].as_f64().unwrap_or(0.) as i32,
                };
                self.tab_bar = rect(&c.params["bar"]);
                self.address_bar = rect(&c.params["address"]);
                self.tab_rects = c.params["tabs"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter_map(|v| v["id"].as_u64().map(|id| (id as u32, rect(v))))
                    .filter(|(id, _)| {
                        self.tabs
                            .get(id)
                            .is_some_and(|t| t.window_id == self.current_window)
                    })
                    .collect();
            }
            "window.private" | "window.new"
                if !c.external && (self.bridge.private || c.method == "window.private") =>
            {
                if let Err(err) = crate::privacy::launch(&self.prefs, None) {
                    result = json!({"error":err.to_string()});
                }
            }
            "window.new" if !c.external => {
                let window = self.new_window(Some("gc://home".into()), None, None);
                result = json!({"window_id":window});
            }
            "browser.tabs" => match strarg(&c.params, "action") {
                "drop" => {
                    let source = c.params["source_tab_id"].as_u64().unwrap_or(0) as u32;
                    let target = c.params["target_window_id"]
                        .as_u64()
                        .unwrap_or(self.current_window as u64)
                        as u32;
                    if self.select_window(target) {
                        let vertical = self.tab_bar.height > self.tab_bar.width;
                        let point = c.params[if vertical { "y" } else { "x" }]
                            .as_f64()
                            .unwrap_or(0.);
                        let mut index = self
                            .tab_rects
                            .iter()
                            .position(|(_, r)| {
                                point
                                    <= if vertical {
                                        r.y as f64 + r.height as f64 / 2.
                                    } else {
                                        r.x as f64 + r.width as f64 / 2.
                                    }
                            })
                            .unwrap_or(self.tab_order.len());
                        if let Some(from) = self.tab_order.iter().position(|&id| id == source) {
                            if from < index {
                                index = index.saturating_sub(1);
                            }
                        }
                        result = match self.move_tab(source, target, Some(index)) {
                            Ok(()) => json!({"tab_id":source}),
                            Err(error) => json!({"error":error}),
                        };
                    } else {
                        result = json!({"error":"目标窗口已关闭"});
                    }
                }
                "detach" => {
                    if self.tabs.contains_key(&id) {
                        let position =
                            c.params["x"]
                                .as_i64()
                                .zip(c.params["y"].as_i64())
                                .map(|(x, y)| Rect {
                                    x: x as i32,
                                    y: y as i32,
                                    width: 1100,
                                    height: 800,
                                });
                        let window = self.new_window(None, Some(id), position);
                        result = json!({"window_id":window});
                    } else {
                        result = json!({"error":"标签已关闭"});
                    }
                }
                "move" => {
                    let source = c.params["source_tab_id"].as_u64().unwrap_or(id as u64) as u32;
                    result = match self.move_tab(
                        source,
                        self.current_window,
                        c.params["index"].as_u64().map(|x| x as usize),
                    ) {
                        Ok(()) => json!({"tab_id":source}),
                        Err(error) => json!({"error":error}),
                    };
                }

                "pin" => {
                    if let Some(tab) = self.tabs.get_mut(&id) {
                        tab.pinned = !tab.pinned;
                        self.tab_order.sort_by_key(|id| !self.tabs[id].pinned);
                    }
                    self.persist_tabs();
                }
                "mute" => {
                    if let Some(tab) = self.tabs.get_mut(&id) {
                        tab.muted = !tab.muted;
                        if let Some(host) = tab.browser().and_then(|b| b.host()) {
                            host.set_audio_muted(tab.muted as i32);
                        }
                    }
                    self.persist_tabs();
                }
                "duplicate" => {
                    if let Some(url) = self.tabs.get(&id).map(|t| t.reopen_url().to_owned()) {
                        if let Ok(id) = self.create_tab(&url) {
                            result = json!({"tab_id":id});
                        }
                    }
                }
                "create" => match self.open_tab(
                    if strarg(&c.params, "url").is_empty() {
                        "gc://home"
                    } else {
                        strarg(&c.params, "url")
                    },
                    c.params["background"] == true,
                ) {
                    Ok(id) => result = json!({"tab_id":id}),
                    Err(e) => result = json!({"error":e}),
                },
                "reorder" => {
                    let order: Vec<u32> = c.params["order"]
                        .as_array()
                        .map(|v| {
                            v.iter()
                                .filter_map(|n| n.as_u64().map(|n| n as u32))
                                .collect()
                        })
                        .unwrap_or_default();
                    let unique: std::collections::HashSet<_> = order.iter().copied().collect();
                    if order.len() == self.tab_order.len()
                        && unique.len() == order.len()
                        && order.iter().all(|id| {
                            self.tabs
                                .get(id)
                                .is_some_and(|t| t.window_id == self.current_window)
                        })
                    {
                        self.tab_order = order;
                        self.tab_order.sort_by_key(|id| !self.tabs[id].pinned);
                        self.persist_tabs();
                    } else {
                        result = json!({"error":"标签顺序无效"})
                    }
                }
                "restore" => {
                    if let Some(url) = self.closed_tabs.pop() {
                        match self.create_tab(&url) {
                            Ok(id) => result = json!({"tab_id":id}),
                            Err(e) => {
                                self.closed_tabs.push(url);
                                result = json!({"error":e})
                            }
                        }
                    } else {
                        result = json!({"error":"没有可恢复的标签页"});
                    }
                }
                direction @ ("next" | "previous") => {
                    if let Some(i) = self.tab_order.iter().position(|&t| t == self.active) {
                        let count = self.tab_order.len();
                        let offset = if direction == "next" { 1 } else { count - 1 };
                        self.active = self.tab_order[(i + offset) % count];
                        self.visibility();
                    }
                }
                "activate" => {
                    if self.tab_order.contains(&id) {
                        self.active = id;
                        self.visibility()
                    } else {
                        result = json!({"error":"标签页不存在"})
                    }
                }
                action @ ("close-others" | "close-right") if !c.external => {
                    if !self.tab_order.contains(&id) {
                        result = json!({"error":"标签页不存在"});
                    } else {
                        self.request_tabs_close(id, action == "close-right");
                    }
                }
                "close" => {
                    if !self.tab_order.contains(&id) {
                        result = json!({"error":"标签页不存在"});
                    } else if let Some(browser) = self
                        .tabs
                        .get(&id)
                        .filter(|tab| tab.overlay.is_some())
                        .and_then(Tab::browser)
                    {
                        self.request_tab_close(id, browser);
                    } else {
                        self.remove_tab(id);
                    }
                }
                _ => {
                    result = json!({"tabs":self.tab_order.iter().filter_map(|id|self.tabs.get(id)).map(Tab::summary).collect::<Vec<_>>(),"active":self.active})
                }
            },
            "browser.navigate" => {
                let action = strarg(&c.params, "action");
                if ["back", "forward", "reload", "stop"].contains(&action) {
                    if let Some(tab) = self.tabs.get_mut(&id) {
                        let local = tab.url.starts_with("gc://");
                        if matches!(action, "back" | "forward") {
                            tab.step(action == "forward");
                            self.visibility();
                        } else if local {
                            if action == "reload" {
                                tab.revision += 1;
                            }
                        } else if let Some(b) = tab.browser() {
                            match action {
                                "back" => b.go_back(),
                                "forward" => b.go_forward(),
                                "reload" if tab.reopen_url() != tab.url => {
                                    if let Some(frame) = b.main_frame() {
                                        frame.load_url(Some(&CefString::from(tab.reopen_url())));
                                    }
                                }
                                "reload" if c.params["ignore_cache"] == true => {
                                    b.reload_ignore_cache()
                                }
                                "reload" => b.reload(),
                                _ => b.stop_load(),
                            }
                        }
                    }
                } else {
                    match self.normalize_page(strarg(&c.params, "url")) {
                        Ok(u) => {
                            if let Some(tab) = self.tabs.get_mut(&id) {
                                tab.starting_navigation(&u);
                            }
                            if let Err(e) = self.load(id, &u) {
                                result = json!({"error":e})
                            }
                        }
                        Err(e) => result = json!({"error":e.to_string()}),
                    }
                }
                self.persist_tabs();
            }
            "browser.source" => {
                let offset = c.params["offset"].as_u64().unwrap_or(0).min(50_000_000);
                let expr = format!(
                    r#"(()=>{{const root=document.documentElement.cloneNode(true);root.querySelectorAll('input,textarea,[nonce],meta[name*="token" i]').forEach(el=>{{el.removeAttribute('nonce');el.removeAttribute('value');el.removeAttribute('content');if(el.tagName==='TEXTAREA')el.textContent=''}});const html=root.outerHTML;const end={offset}+65536;return {{html:html.slice({offset},end),offset:{offset},next:end<html.length?end:null}}}})()"#
                );
                self.evaluate(id, expr, c.reply);
                return;
            }
            "browser.resources" | "browser.resource" => {
                let key =
                    (c.method == "browser.resource").then(|| strarg(&c.params, "ref").to_owned());
                let offset = c.params["offset"].as_u64().unwrap_or(0).min(50_000_000) as usize;
                self.read_cdp(
                    id,
                    "Page.enable",
                    json!({}),
                    c.reply,
                    resources::Read::Enable(id, key, offset),
                );
                return;
            }
            "browser.snapshot" => {
                self.evaluate(id, SNAPSHOT.into(), c.reply);
                return;
            }
            "browser.screenshot" => {
                self.execute_cdp(
                    id,
                    "Page.captureScreenshot",
                    json!({"format":"png","captureBeyondViewport":false}),
                    c.reply,
                );
                return;
            }
            "browser.act" => {
                let action = strarg(&c.params, "action");
                let reference = c.params["ref"].clone();
                let value = c.params["value"].clone();
                let expr = format!(
                    "({ACTION})({},{},{},{})",
                    json!(action),
                    reference,
                    value,
                    c.params["revision"]
                );
                self.evaluate(id, expr, c.reply);
                return;
            }
            "browser.wait" => {
                let expr="new Promise((resolve,reject)=>{let t=Date.now();let i=setInterval(()=>{if(document.readyState==='complete'){clearInterval(i);resolve({ready:true})}else if(Date.now()-t>10000){clearInterval(i);reject(Error('timeout'))}},50)})".to_string();
                self.evaluate(id, expr, c.reply);
                return;
            }
            "browser.files" => {
                if strarg(&c.params, "action") == "downloads" {
                    result = json!({"downloads":self.downloads})
                } else {
                    result = json!({"error":"上传请使用网页原生文件选择器，当前接口未开放任意本机文件读取"})
                }
            }
            "ui.save_page" if !c.external => {
                if let Some((browser, url)) = self
                    .tabs
                    .get(&id)
                    .filter(|t| id == self.active && !t.crashed && gesus_core::allowed_url(&t.url))
                    .and_then(|t| Some((t.browser()?, t.url.clone())))
                {
                    navigation::save_as(&browser, &url, true);
                } else {
                    result = json!({"error":"请打开要保存的网页"});
                }
            }
            "browser.print" => {
                if let Some(browser) = self.page_browser(id).filter(|b| b.has_document() != 0) {
                    self.close_popup();
                    if let Some(h) = browser.host() {
                        h.print();
                    }
                } else {
                    result = json!({"error":"当前页面尚未就绪，无法打印"});
                }
            }
            "browser.devtools" => {
                if let Some(h) = self.page_browser(id).and_then(|b| b.host()) {
                    self.close_popup();
                    if c.params["action"] == "close"
                        || (c.params["action"] == "toggle" && h.has_dev_tools() != 0)
                    {
                        h.close_dev_tools();
                    } else {
                        let mut client = NativeClientTools::new();
                        h.show_dev_tools(
                            None,
                            Some(&mut client),
                            Some(&BrowserSettings::default()),
                            None,
                        );
                    }
                    result = json!({"ok":true,"opened":h.has_dev_tools()!=0});
                } else {
                    result = json!({"error":"当前页面尚未就绪，无法打开开发者工具"});
                }
            }
            "ui.addons.status" if !c.external && !self.bridge.private => {
                self.addon_status(id, c.reply);
                return;
            }
            "ui.extensions.import" if !c.external => {
                let id = strarg(&c.params, "id");
                self.close_popup();
                if let Some(frame) = self
                    .shell
                    .as_ref()
                    .and_then(|v| v.browser())
                    .and_then(|b| b.main_frame())
                {
                    let script = format!(
                        "window.dispatchEvent(new CustomEvent('gesus:import-crx', {{detail:{}}}))",
                        json!(id)
                    );
                    frame.execute_java_script(Some(&CefString::from(script.as_str())), None, 0);
                }
            }
            "ui.extensions.review" if !c.external => {
                self.review_extension(strarg(&c.params, "id"), c.reply);
                return;
            }
            "ui.extensions.profile" if !c.external => {
                self.extension_command(
                    "chrome.developerPrivate.getProfileConfiguration()",
                    c.reply,
                );
                return;
            }
            "ui.extensions.finish" if !c.external => {
                self.finish_extension(&c.params, c.reply);
                return;
            }
            "ui.extensions.list" if !c.external => {
                self.list_extensions(c.reply);
                return;
            }
            "ui.extensions.permissions" if !c.external && !self.bridge.private => {
                self.extension_permissions(c.params, c.reply);
                return;
            }
            "ui.extensions.open" if !c.external => {
                self.close_popup();
                result = match self.open_extensions(strarg(&c.params, "id")) {
                    Ok(id) => json!({"tab_id":id}),
                    Err(error) => json!({"error":error}),
                }
            }
            "ui.extensions.compatible" if !c.external => {
                let url = self
                    .tabs
                    .get(&id)
                    .map(|t| t.reopen_url().to_owned())
                    .unwrap_or_default();
                if !gesus_core::allowed_url(&url) {
                    result = json!({"error":"请先打开需要使用扩展的网页"});
                } else {
                    self.close_popup();
                    if let Err(error) = self.open_chrome_window(&url) {
                        result = json!({"error":error});
                    }
                }
            }
            "automation.stop" => {
                self.prefs.mcp_enabled = false;
                self.bridge
                    .enabled
                    .store(false, std::sync::atomic::Ordering::Relaxed);
                for (_, p) in std::mem::take(&mut self.pending) {
                    let _ = p.reply.send(json!({"error":"用户已停止自动化"}));
                }
                self.persist();
            }
            "ui.atlas" if !c.external && !self.bridge.private => {
                std::thread::spawn(move || {
                    let _ = c.reply.send(crate::academics::planner::atlas(&c.params));
                });
                return;
            }
            "campus.query"
                if !c.external
                    && matches!(
                        strarg(&c.params, "service"),
                        "gc_events" | "gc_notices" | "jwc_notices"
                    ) =>
            {
                std::thread::spawn(move || {
                    let _ = c
                        .reply
                        .send(crate::public_campus::read(strarg(&c.params, "service")));
                });
                return;
            }
            "campus.query" if !c.external && c.params["service"] == "planner" => {
                let cookies = self.vault.cookies.clone();
                let session = self.planner.for_revision(self.vault.revision);
                std::thread::spawn(move || {
                    let _ = c.reply.send(session.read(cookies, &c.params));
                });
                return;
            }
            "campus.services" => {
                let manager = self.manager();
                if let Some(manager) = manager {
                    let summary = std::sync::Arc::new(SessionSummary {
                        reply: std::sync::Mutex::new(Some(c.reply)),
                        counts: std::sync::Mutex::new(BTreeMap::new()),
                    });
                    for (name, url) in [
                        ("jaccount", "https://jaccount.sjtu.edu.cn/jaccount/"),
                        ("canvas", "https://oc.sjtu.edu.cn/"),
                        ("education", "https://i.sjtu.edu.cn/"),
                        ("catalog", "https://coursesel.gc.sjtu.edu.cn/"),
                        ("mydegree", "https://degree.gc.sjtu.edu.cn/"),
                    ] {
                        summary.counts.lock().unwrap().insert(name.into(), (0, 0));
                        let mut visitor = SessionVisitor::new(summary.clone(), name.to_string());
                        manager.visit_url_cookies(
                            Some(&CefString::from(url)),
                            1,
                            Some(&mut visitor),
                        );
                    }
                    return;
                } else {
                    result = json!({"error":"会话存储尚未初始化"})
                }
            }
            "campus.query" | "campus.refresh"
                if (!c.external
                    && matches!(strarg(&c.params, "service"), "activities" | "second_class"))
                    || matches!(
                        strarg(&c.params, "service"),
                        "schedule" | "degree" | "catalog" | "dining" | "registration" | "mydegree"
                    ) =>
            {
                let cookies = self.vault.cookies.clone();
                let slot = if !c.external && cookies.iter().any(CampusCookie::valid) {
                    self.dashboard_cache.slot(self.vault.revision, &c.params)
                } else {
                    None
                };
                let force = c.method == "campus.refresh" || c.params["force"] == true;
                let enabled = self.bridge.enabled.clone();
                std::thread::spawn(move || {
                    let v = if c.params["service"] == "dining" {
                        crate::server::read_dining(c.params["id"].as_u64())
                    } else if let Some(slot) = slot {
                        slot.read(force, || crate::academics::read(cookies, &c.params))
                    } else {
                        crate::academics::read(cookies, &c.params)
                    };
                    let _ = c.reply.send(
                        if c.external && !enabled.load(std::sync::atomic::Ordering::Relaxed) {
                            json!({"error":"MCP 已关闭"})
                        } else {
                            v
                        },
                    );
                });
                return;
            }
            "campus.query" => {
                let service = strarg(&c.params, "service");
                result = if !self.campus[service].is_null() {
                    json!({"result":self.campus[service]})
                } else {
                    json!({"error":"该服务还没有同步数据，请先在原站登录并刷新连接","status":"not_connected"})
                }
            }
            "auth.consent" if !self.bridge.private && !c.external => {
                let Some(allow) = c.params["allow"].as_bool() else {
                    let _ = c.reply.send(json!({"error":"请选择是否启用校园服务"}));
                    return;
                };
                let previous = self.prefs.campus_consent.replace(allow);
                if let Err(error) = self.save_profile() {
                    self.prefs.campus_consent = previous;
                    result = json!({"error":error});
                } else if allow {
                    if previous != Some(true) {
                        self.canvas.reload(&self.bridge.profile, true);
                        self.publish_canvas(self.canvas.revision);
                    }
                    self.capture_dirty = true;
                    self.canvas.attempted = None;
                } else {
                    self.close_auxiliary();
                    self.capture = None;
                    self.canvas.reload(&self.bridge.profile, false);
                    self.publish_canvas(self.canvas.revision);
                    self.vault.cookies.clear();
                    self.vault.saved_at = None;
                    self.vault.revision += 1;
                    self.planner = Default::default();
                    self.dashboard_cache = Default::default();
                    self.services = Default::default();
                    if c.params["clear_cache"] == true {
                        result["cleared"] =
                            json!(crate::credentials::clear_sync_files(&self.bridge.profile));
                    }
                }
                if self.prefs.campus_consent != previous {
                    self.update_paint_settings();
                    self.dismiss_addon_panels();
                    self.refresh_canvas_addons();
                }
            }
            "auth.open" => {
                self.close_popup();
                self.start_canvas(
                    Some(c.reply),
                    json!({"interactive":true, "fresh":c.params["fresh"]}),
                );
                return;
            }
            "auth.restart" if self.auth_open && self.auth_window == self.current_window => {
                if let Err(error) = self.start_auxiliary(true) {
                    result = json!({"error":error});
                }
            }
            "auth.close" => {
                if self.auth_window == self.current_window {
                    self.close_auxiliary();
                }
            }
            "auth.viewport" if self.auth_open && self.auth_window == self.current_window => {
                self.auth_bounds = Rect {
                    x: c.params["x"].as_i64().unwrap_or(0) as i32,
                    y: c.params["y"].as_i64().unwrap_or(0) as i32,
                    width: c.params["width"].as_i64().unwrap_or(0).max(0) as i32,
                    height: c.params["height"].as_i64().unwrap_or(0).max(0) as i32,
                };
                self.visibility();
            }
            "canvas.source" => {
                result = self.canvas.public_source();
            }
            "canvas.store" => {
                if c.params["revision"].as_u64() == Some(self.canvas.revision)
                    && self.canvas.accepts(&c.params["data"])
                {
                    self.canvas.data = c.params["data"].clone();
                    self.publish_canvas(now() * 1000 + self.canvas.revision);
                    if let Err(e) = self.canvas.save() {
                        result = json!({"error":e});
                    }
                } else {
                    result = json!({"stale":true});
                }
            }
            "campus.refresh" => {
                if strarg(&c.params, "service") == "canvas" {
                    self.start_canvas(Some(c.reply), c.params.clone());
                    return;
                } else {
                    result = json!({"error":"该服务的数据适配器尚未完成"});
                }
            }
            "window.flush_done" if !c.external && !self.bridge.private => {
                self.finish_flush(
                    Some(self.current_window),
                    strarg(&c.params, "request"),
                    c.params["saved"] == true,
                );
            }
            "window.quit" if !c.external && !self.bridge.private => {
                let mut task = windows::QuitApplication::new(Some(self.current_window));
                post_task(ThreadId::UI, Some(&mut task));
            }
            "window.confirm_close" if !c.external => {
                let mut task = windows::ResolveClose::new(
                    self.current_window,
                    strarg(&c.params, "request").to_owned(),
                    c.params["leave"] == true,
                );
                post_task(ThreadId::UI, Some(&mut task));
            }
            "window.minimize" | "window.maximize" | "window.close" => {
                let mut task = WindowAction::new(c.method.clone(), self.current_window);
                // Let the local HTTP response finish before destroying its last window.
                post_delayed_task(ThreadId::UI, Some(&mut task), 32);
            }
            _ => result = json!({"error":"未知操作"}),
        }
        let _ = c.reply.send(result);
    }
}
const SNAPSHOT: &str = r#"(()=>{const revision=Date.now().toString(36);const nodes=[...document.querySelectorAll('a,button,input,textarea,select,[role="button"],h1,h2,h3,main p,table,tr')].filter(e=>e.getClientRects().length).slice(0,500);window.__gcSnapshot={revision,nodes};return {url:location.href,title:document.title,revision,elements:nodes.map((e,i)=>({ref:i,tag:e.tagName.toLowerCase(),role:e.getAttribute('role'),text:(e.getAttribute('aria-label')||e.innerText||e.getAttribute('placeholder')||'').slice(0,400),type:e.getAttribute('type')}))}})()"#;
const ACTION: &str = r#"(action,ref,value,revision)=>{const s=window.__gcSnapshot;if(!s||s.revision!==revision)throw Error('页面引用已过期，请重新读取 snapshot');const e=s.nodes[ref];if(!e||!e.isConnected)throw Error('元素已变化，请重新读取 snapshot');if(action==='click'){e.click()}else if(action==='type'){if(e.type==='file')throw Error('使用原生文件选择器');e.focus();const proto=e.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;const setter=Object.getOwnPropertyDescriptor(proto,'value')?.set;if(!setter)throw Error('元素不能输入');setter.call(e,String(value??''));e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}))}else if(action==='select'){e.value=String(value);e.dispatchEvent(new Event('change',{bubbles:true}))}else if(action==='scroll'){e.scrollIntoView({block:'center'})}else if(action==='focus'){e.focus()}else throw Error('不支持的动作');return {ok:true,url:location.href}}"#;

wrap_app! {pub struct BrowserApp;impl App{fn on_before_command_line_processing(&self,process_type:Option<&CefString>,command_line:Option<&mut CommandLine>){if process_type.is_none_or(|p|p.to_string().is_empty()){if let Some(command_line)=command_line{command_line.append_switch(Some(&CefString::from("enable-print-preview")));let mut language=String::new();with_engine(|e|language=e.prefs.language.clone());if !language.is_empty()&&command_line.has_switch(Some(&CefString::from("lang")))==0{command_line.append_switch_with_value(Some(&CefString::from("lang")),Some(&CefString::from(language.as_str())));}}}}fn browser_process_handler(&self)->Option<BrowserProcessHandler>{Some(ProcessHandler::new())}}}
wrap_browser_process_handler! {struct ProcessHandler;impl BrowserProcessHandler{
 fn on_before_child_process_launch(&self,command:Option<&mut CommandLine>){
    if let Some(cmd)=command{addons::prepaint::launch(cmd);}
 }
 // Extensions can create Chrome windows without going through open_chrome_window.
 // Without a client CEF will wait for those windows even after Gesus has quit.
 fn default_client(&self) -> Option<Client> {
    Some(native_tools::NativeClient::new())
 }
 fn on_context_initialized(&self){
 let mut private=false;
 with_engine(|e| private=e.bridge.private);
 if private {
    // An empty *global* cache path can still select Chromium's Default profile.
    // Explicitly create an off-the-record context for all untrusted web views.
    let context=request_context_create_context(Some(&RequestContextSettings::default()), Some(&mut PrivateReady::new()));
    if context.is_none(){quit_message_loop();return;}
    with_engine(|e|e.private_context=context);
 } else { create_shell_context(); }
}}}
wrap_request_context_handler! {struct PrivateReady;impl RequestContextHandler{
 fn on_request_context_initialized(&self,context:Option<&mut RequestContext>){
    let Some(context)=context else {quit_message_loop();return;};
    if context.is_global()!=0 || !CefString::from(&context.cache_path()).to_string().is_empty() {
        eprintln!("Private browsing requires an in-memory CEF context");
        quit_message_loop();
        return;
    }
    with_engine(|e| e.private_context=Some(context.clone()));
    create_shell_context();
 }
}}
fn create_shell_context() {
    // Keep the trusted UI on a different profile from web pages. Two
    // off-the-record profiles on one CEF widget share the same theme observer.
    // The private shell lives under the subprocess's temporary CEF root.
    let mut path = String::new();
    with_engine(|e| {
        path = e
            .bridge
            .profile
            .join("Shell")
            .to_string_lossy()
            .into_owned()
    });
    let context = request_context_create_context(
        Some(&RequestContextSettings {
            cache_path: CefString::from(path.as_str()),
            ..Default::default()
        }),
        Some(&mut ShellReady::new()),
    );
    if context.is_none() {
        quit_message_loop();
        return;
    }
    with_engine(|e| e.ui_context = context);
}
fn create_initial_window() {
    let create = CreateWindow::new(1, crate::privacy::initial_link(), None, None);
    let key = CefString::from("session.restore_on_startup");
    let Some(context) = request_context_get_global_context() else {
        return create.execute();
    };
    let (Some(mut previous), Some(mut startup)) = (context.preference(Some(&key)), value_create())
    else {
        return create.execute();
    };
    // CEF enables Chromium session restore for persistent cookies. Only Gesus should reopen windows.
    const RESTORE_LAST_SESSION: i32 = 1;
    const NEW_TAB: i32 = 5;
    if previous.int() != RESTORE_LAST_SESSION {
        return create.execute();
    }
    startup.set_int(NEW_TAB);
    let mut error = CefString::from("");
    if context.set_preference(Some(&key), Some(&mut startup), Some(&mut error)) == 0 {
        return create.execute();
    }
    create.execute();
    if context.set_preference(Some(&key), Some(&mut previous), Some(&mut error)) == 0 {
        eprintln!("Failed to restore startup preference: {error}");
    }
}

wrap_request_context_handler! {
    struct ShellReady;
    impl RequestContextHandler {
        fn on_request_context_initialized(&self, context: Option<&mut RequestContext>) {
            with_engine(|e| {
                e.ui_context = context.as_deref().cloned();
                // Chrome's partial download bubble anchors to its hidden toolbar.
                // Both web downloads and shell exports use the Gesus toolbar instead.
                for ctx in e.web_context().iter().chain(e.ui_context.iter()) {
                    let key = CefString::from("download_bubble.partial_view_enabled");
                    if let Some(mut value) = value_create() {
                        value.set_bool(0);
                        let mut error = CefString::from("");
                        if ctx.set_preference(Some(&key), Some(&mut value), Some(&mut error)) == 0 {
                            eprintln!("Failed to disable Chromium download bubble: {error}");
                        }
                    }
                }
                e.apply_web_appearance();
                if e.campus_enabled() {
                    e.restore_campus_cookies();
                }
            });
            create_initial_window();
            with_engine(|e| e.restore_session());
            let mut task = Poll::new();
            post_delayed_task(ThreadId::UI, Some(&mut task), 16);
        }
    }
}

wrap_task! {
    struct Poll;
    impl Task {
        fn execute(&self) {
            let mut again = false;
            with_engine(|e| {
                if e.closing {
                    return;
                }
                again = true;
                if e.campus_enabled() {
                    e.poll_canvas();
                    e.poll_services(student_sync::Refresh::Timer);
                }
                for _ in 0..32 {
                    match e.rx.try_recv() {
                        Ok(c) => e.handle(c),
                        Err(_) => break,
                    }
                }
                let expired: Vec<_> = e
                    .pending
                    .iter()
                    .filter(|(_, p)| p.deadline < Instant::now())
                    .map(|(id, _)| *id)
                    .collect();
                for id in expired {
                    if let Some(p) = e.pending.remove(&id) {
                        let _ = p.reply.send(json!({"error":"页面操作超时"}));
                    }
                }
            });
            if again {
                let mut task = Poll::new();
                post_delayed_task(ThreadId::UI, Some(&mut task), 16);
            }
        }
    }
}
fn set_window_icons(window: &Window) {
    fn icon(normal: &[u8], retina: &[u8]) -> Option<Image> {
        let image = image_create()?;
        if image.add_png(1.0, Some(normal)) == 0 {
            return None;
        }
        image.add_png(2.0, Some(retina));
        Some(image)
    }
    if let Some(mut small) = icon(
        include_bytes!("../resources/gesus-16.png"),
        include_bytes!("../resources/gesus-32.png"),
    ) {
        window.set_window_icon(Some(&mut small));
    }
    if let Some(mut large) = icon(
        include_bytes!("../resources/gesus-64.png"),
        include_bytes!("../resources/gesus-128.png"),
    ) {
        window.set_window_app_icon(Some(&mut large));
    }
}

fn fit_shell(window: &Window, shell: &BrowserView) {
    let area = window.client_area_bounds_in_screen();
    let bounds = Rect {
        x: 0,
        y: 0,
        width: area.width,
        height: area.height,
    };
    native_tools::fit_manager(&View::from(shell), &bounds);
}

wrap_window_delegate! {
    struct WindowHandler {
        id: u32,
        private: bool,
    }
    impl ViewDelegate {
        fn on_layout_changed(&self, _view: Option<&mut View>, _bounds: Option<&Rect>) {
            let mut task = RepairBounds::new(self.id);
            post_task(ThreadId::UI, Some(&mut task));
        }
        fn preferred_size(&self, _view: Option<&mut View>) -> Size {
            let area = display_get_primary()
                .map(|d| d.work_area())
                .unwrap_or(Rect {
                    x: 0,
                    y: 0,
                    width: 1440,
                    height: 1000,
                });
            Size {
                width: (area.width - 32).clamp(720, 1380),
                height: (area.height - 32).clamp(480, 900),
            }
        }
        fn minimum_size(&self, _view: Option<&mut View>) -> Size {
            Size {
                width: 720,
                height: 480,
            }
        }
    }
    impl PanelDelegate {}
    impl WindowDelegate {
        fn on_window_activation_changed(&self, _window: Option<&mut Window>, active: i32) {
            if active != 0 {
                with_engine(|e| e.focused_window = self.id);
            }
        }
        fn is_frameless(&self, _window: Option<&mut Window>) -> i32 {
            1
        }
        #[cfg(target_os = "linux")]
        fn linux_window_properties(
            &self,
            _window: Option<&mut Window>,
            properties: Option<&mut LinuxWindowProperties>,
        ) -> i32 {
            let Some(properties) = properties else {
                return 0;
            };
            // cef-rs 158 borrows the UTF-16 window properties after this callback.
            static ID: std::sync::LazyLock<Vec<u16>> =
                std::sync::LazyLock::new(|| "gesus".encode_utf16().collect());
            let id = || {
                CefString::from(sys::cef_string_utf16_t {
                    str_: ID.as_ptr().cast_mut(),
                    length: ID.len(),
                    dtor: None,
                })
            };
            properties.wayland_app_id = id();
            properties.wm_class_name = id();
            properties.wm_class_class = id();
            1
        }
        fn on_window_created(&self, window: Option<&mut Window>) {
            let Some(window) = window else { return };
            with_engine(|e| {
                e.select_window(self.id);
                e.window = Some(window.clone());
                set_window_icons(window);
                let title = if e.bridge.private {
                    "Gesus · Private"
                } else {
                    "Gesus"
                };
                window.set_title(Some(&CefString::from(title)));
                if let Some(view) = &e.extensions_view {
                    window.add_child_view(Some(&mut View::from(view)));
                    view.set_visible(0);
                }
                if let Some(shell) = &e.shell {
                    window.add_child_view(Some(&mut View::from(shell)));
                    fit_shell(window, shell);
                }
                if let Some(view) = &e.extensions_view {
                    window.reorder_child_view(Some(&mut View::from(view)), 1);
                }
            });
            #[cfg(all(target_os = "macos", debug_assertions))]
            crate::mac::prepare_test_window(window);
            // Show can synchronously trigger activation.
            window.show();
        }
        fn on_window_bounds_changed(&self, window: Option<&mut Window>, _bounds: Option<&Rect>) {
            let Some(window) = window else { return };
            with_engine(|e| {
                if e.select_window(self.id) {
                    if let Some(shell) = &e.shell {
                        fit_shell(window, shell);
                    }
                }
            });
        }
        fn can_close(&self, _window: Option<&mut Window>) -> i32 {
            i32::from(windows::can_close(self.id))
        }
        fn on_window_destroyed(&self, _window: Option<&mut Window>) {
            let mut remaining = Vec::new();
            let mut closing = false;
            with_engine(|e| {
                e.window_destroyed(self.id);
                closing = e.closing;
                if closing {
                    remaining.extend(e.native_windows.values().filter_map(|b| b.host()));
                }
            });
            for host in remaining {
                host.close_browser(1);
            }
            if closing && BROWSER_COUNT.load(std::sync::atomic::Ordering::SeqCst) == 0 {
                quit_message_loop();
            }
        }
        fn can_resize(&self, _window: Option<&mut Window>) -> i32 {
            1
        }
        fn can_maximize(&self, _window: Option<&mut Window>) -> i32 {
            1
        }
        fn can_minimize(&self, _window: Option<&mut Window>) -> i32 {
            1
        }
        fn window_runtime_style(&self) -> RuntimeStyle {
            if self.private {
                RuntimeStyle::ALLOY
            } else {
                RuntimeStyle::CHROME
            }
        }
    }
}

wrap_browser_view_delegate! {
    struct ContentDelegate {}
    impl ViewDelegate {}
    impl BrowserViewDelegate {
        fn browser_runtime_style(&self) -> RuntimeStyle {
            RuntimeStyle::ALLOY
        }
        fn delegate_for_popup_browser_view(
            &self,
            _source: Option<&mut BrowserView>,
            _settings: Option<&BrowserSettings>,
            _client: Option<&mut Client>,
            is_devtools: i32,
        ) -> Option<BrowserViewDelegate> {
            if is_devtools != 0 {
                None
            } else {
                Some(ContentDelegate::new())
            }
        }
        fn on_popup_browser_view_created(
            &self,
            _source: Option<&mut BrowserView>,
            popup: Option<&mut BrowserView>,
            is_devtools: i32,
        ) -> i32 {
            if is_devtools != 0 {
                return 0;
            }
            if let Some(popup) = popup {
                let view = popup.clone();
                let source_id = _source
                    .as_ref()
                    .and_then(|v| v.browser())
                    .map(|b| b.identifier());
                with_engine(|e| {
                    if let Some(owner) = source_id.and_then(|id| e.browser_window(id)) {
                        e.select_window(owner);
                    }
                    if e.auxiliary.iter().any(|v| {
                        v.view
                            .browser()
                            .is_some_and(|b| Some(b.identifier()) == source_id)
                    }) {
                        if let Ok(overlay) = e.attach_content(&view) {
                            e.auxiliary.push(AuxiliaryView {
                                window_id: e.current_window,
                                view: view.clone(),
                                overlay,
                                page: LoginPage::Waiting,
                            });
                            e.visibility();
                        }
                        return;
                    }
                    let id = e.next_tab;
                    e.next_tab += 1;
                    let url = view
                        .browser()
                        .and_then(|b| b.main_frame())
                        .map(|f| tab_text(&CefString::from(&f.url())))
                        .unwrap_or_default();
                    let controller = match e.attach_content(&view) {
                        Ok(c) => c,
                        Err(_) => return,
                    };
                    e.tab_order.push(id);
                    let download_opener = source_id.and_then(|source| e.download_opener(source));
                    e.tabs.insert(
                        id,
                        Tab {
                            id,
                            window_id: e.current_window,
                            url,
                            title: "新标签页".into(),
                            view: Some(view.clone()),
                            overlay: Some(controller),
                            observer: None,
                            prepaint: None,
                            loading: false,
                            crashed: false,
                            back: false,
                            forward: false,
                            revision: 0,
                            pinned: false,
                            muted: false,
                            favicon: String::new(),
                            local_zoom: 0.0,
                            atlas_flow: Default::default(),
                trail: tab_history::History::default(),
                            download_opener,
                        },
                    );
                    e.active = id;
                    e.sync_canvas_style(id);
                    e.visibility();
                });
                return 1;
            }
            0
        }
    }
}

wrap_client! {
    struct NativeClientTools;
    impl Client {
        fn life_span_handler(&self) -> Option<LifeSpanHandler> {
            Some(native_tools::NativeLife::new())
        }
        fn dialog_handler(&self) -> Option<DialogHandler> {
            Some(native_tools::FileDialogs::new())
        }
    }
}

wrap_client! {
    struct BrowserClient;
    impl Client {
        fn jsdialog_handler(&self) -> Option<JsdialogHandler> {
            Some(windows::CloseDialog::new())
        }
        fn context_menu_handler(&self) -> Option<ContextMenuHandler> {
            Some(navigation::PageMenu::new())
        }
        fn request_handler(&self) -> Option<RequestHandler> {
            Some(navigation::Navigation::new())
        }
        fn dialog_handler(&self) -> Option<DialogHandler> {
            Some(native_tools::FileDialogs::new())
        }
        fn focus_handler(&self) -> Option<FocusHandler> {
            Some(ui::Focus::new())
        }
        fn find_handler(&self) -> Option<FindHandler> {
            Some(ui::Finder::new())
        }
        fn drag_handler(&self) -> Option<DragHandler> {
            Some(WindowDrag::new())
        }
        fn life_span_handler(&self) -> Option<LifeSpanHandler> {
            Some(Life::new())
        }
        fn keyboard_handler(&self) -> Option<KeyboardHandler> {
            Some(Keys::new())
        }
        fn display_handler(&self) -> Option<DisplayHandler> {
            Some(Display::new())
        }
        fn load_handler(&self) -> Option<LoadHandler> {
            Some(Loading::new())
        }
        fn download_handler(&self) -> Option<DownloadHandler> {
            Some(Downloads::new())
        }
    }
}
// Record history mutations. CEF can commit a visit or update a
// document title long after save_profile has returned.
fn tab_event(
    browser: Option<&mut Browser>,
    f: impl FnOnce(&mut Tab, &mut Preferences, bool) -> Option<ui::HistoryEdit>,
) {
    if let Some(b) = browser {
        let bid = b.identifier();
        with_engine(|e| {
            if let Some(t) = e
                .tabs
                .values_mut()
                .find(|t| t.browser().is_some_and(|b| b.identifier() == bid))
            {
                if !t.url.starts_with("gc://") {
                    if let Some(edit) = f(t, &mut e.prefs, e.bridge.private) {
                        e.prefs_revision += 1;
                        e.history_edits.record(edit);
                    }
                }
            }
        });
    }
}

wrap_display_handler! {
    struct Display;
    impl DisplayHandler {
        fn on_title_change(&self, browser: Option<&mut Browser>, title: Option<&CefString>) {
            tab_event(browser, |t, p, private| {
                t.title = title.map(tab_text).unwrap_or_default();
                if private {
                    return None;
                }
                if let Some((index, entry)) = p.history.iter_mut().enumerate().find(|(_, entry)| entry.url == t.url) {
                    if entry.title != t.title {
                        entry.title = t.title.clone();
                        return Some(ui::HistoryEdit::Title(index));
                    }
                }
                None
            });
        }

        fn on_favicon_urlchange(
            &self,
            browser: Option<&mut Browser>,
            urls: Option<&mut CefStringList>,
        ) {
            tab_event(browser, |t, _, private| {
                // Never cause the shell to fetch a private site's icon.
                if private {
                    return None;
                }
                t.favicon = urls
                    .and_then(|list| {
                        CefStringList::from(<*const _>::from(&*list))
                            .into_iter()
                            .find(|s| s.starts_with("https://") || s.starts_with("http://"))
                    })
                    .unwrap_or_default();
                None
            });
        }

        fn on_address_change(
            &self,
            browser: Option<&mut Browser>,
            frame: Option<&mut Frame>,
            url: Option<&CefString>,
        ) {
            if !frame.is_some_and(|f| f.is_main() != 0) {
                return;
            }
            let address = url.map(tab_text).unwrap_or_default();
            let login = url.and_then(|s| campus_login(&s.to_string()));
            tab_event(browser, |t, p, private| {
                t.web_committed();
                t.url = address;
                if t.download_opener.is_some() && !navigation::download_landing(&t.url) {
                    t.download_opener = None;
                }
                t.revision += 1;
                if !private && login.is_none() && gesus_core::allowed_url(&t.url) {
                    p.history.insert(
                        0,
                        Link {
                            title: t.url.clone(),
                            url: t.url.clone(),
                            time: now(),
                            folder: String::new(),
                        },
                    );
                    p.history.truncate(1000);
                    return Some(ui::HistoryEdit::Visit);
                }
                None
            });
        }
    }
}

wrap_load_handler! {
    struct Loading;
    impl LoadHandler {
        fn on_load_start(
            &self,
            browser: Option<&mut Browser>,
            frame: Option<&mut Frame>,
            _transition: TransitionType,
        ) {
            if let Some(frame) = frame {
                if let Some(b) = browser.as_ref().filter(|_| frame.is_main() != 0) {
                    with_engine(|e| e.renderer_state(b.identifier(), false));
                }
                navigation::upgrade_lecture_requests(frame);
                addons::start(browser, frame);
            }
        }
        fn on_load_end(
            &self,
            browser: Option<&mut Browser>,
            frame: Option<&mut Frame>,
            status: i32,
        ) {
            let (Some(browser), Some(frame)) = (browser, frame.filter(|f| f.is_main() != 0)) else {
                return;
            };
            with_engine(|e| {
                if !e.auth_open {
                    return;
                }
                let address = CefString::from(&frame.url()).to_string();
                if status >= 200 {
                    e.login_response(browser.identifier(), &address, status);
                }
            });
        }
        fn on_load_error(
            &self,
            browser: Option<&mut Browser>,
            frame: Option<&mut Frame>,
            error: Errorcode,
            _text: Option<&CefString>,
            _url: Option<&CefString>,
        ) {
            if error == Errorcode::ABORTED || !frame.is_some_and(|f| f.is_main() != 0) {
                return;
            }
            if let Some(browser) = browser {
                with_engine(|e| e.login_page_loaded(browser.identifier(), LoginPage::Failed));
            }
        }
        fn on_loading_state_change(
            &self,
            browser: Option<&mut Browser>,
            loading: i32,
            back: i32,
            forward: i32,
        ) {
            let id = browser.as_ref().map(|b| b.identifier());
            tab_event(browser, |t, _, _| {
                t.loading = loading != 0;
                t.back = back != 0;
                t.forward = forward != 0;
                None
            });
            if loading != 0 {
                return;
            }
            with_engine(|e| {
                if let Some(host) = e
                    .popup
                    .as_ref()
                    .filter(|p| !p.passive() && e.can_focus())
                    .and_then(|p| p.view.browser())
                    .filter(|b| Some(b.identifier()) == id)
                    .and_then(|b| b.host())
                {
                    host.set_focus(1);
                }
                if !e.campus_enabled() {
                    return;
                }
                let normal = e
                    .tabs
                    .values()
                    .find(|t| t.browser().is_some_and(|b| Some(b.identifier()) == id))
                    .map(|t| t.url.clone());
                if let Some(frame) = e
                    .auxiliary
                    .last()
                    .and_then(|v| v.view.browser())
                    .filter(|b| Some(b.identifier()) == id)
                    .and_then(|b| b.main_frame())
                {
                    navigation::layout_login(&frame, &e.prefs);
                }
                if normal.as_ref().is_some_and(|u| {
                    reqwest::Url::parse(u).is_ok_and(|u| u.host_str().is_some_and(campus_domain))
                }) {
                    e.capture_dirty = true;
                    e.canvas.attempted = None;
                }
            });
        }
    }
}

impl Engine {
    fn download_opener(&self, source: i32) -> Option<(u32, Instant)> {
        self.tabs
            .values()
            .find(|t| {
                t.window_id == self.current_window
                    && t.browser().is_some_and(|b| b.identifier() == source)
            })
            .map(|t| (t.id, Instant::now()))
    }

    fn download_id(&mut self, browser: Option<&Browser>, id: u32) -> String {
        // CEF download IDs are unique only within a request context.
        let shell = browser
            .and_then(|b| b.host())
            .and_then(|h| h.request_context())
            .is_some_and(|ctx| ctx.is_same(self.ui_context.as_mut()) != 0);
        format!(
            "{}-{}-{id}",
            self.download_session,
            if shell { "ui" } else { "web" }
        )
    }

    fn update_download(
        &mut self,
        browser: Option<&mut Browser>,
        item: &DownloadItem,
        callback: Option<&mut DownloadItemCallback>,
    ) {
        let id = self.download_id(browser.as_deref(), item.id());
        let source = browser
            .as_ref()
            .map(|b| b.identifier())
            .or_else(|| self.download_callbacks.get(&id)?.browser);
        let in_progress = item.is_in_progress() != 0;
        let complete = item.is_complete() != 0;
        let path = CefString::from(&item.full_path()).to_string();
        let suggested = CefString::from(&item.suggested_file_name()).to_string();
        let previous = self.downloads.iter_mut().find(|d| d["id"] == id);
        let finished = complete && previous.as_ref().is_none_or(|d| d["complete"] != true);
        let changed = previous.as_ref().is_none_or(|d| {
            d["in_progress"] != in_progress
                || d["complete"] != complete
                || d["paused"] != (item.is_paused() != 0)
                || d["canceled"] != (item.is_canceled() != 0)
                || d["interrupted"] != (item.is_interrupted() != 0)
        });
        // Wait for a real destination, including after a Save As dialog.
        let started = !path.is_empty()
            && (in_progress || complete)
            && previous.as_ref().is_none_or(|d| d["path"] == "");
        // CEF can clear both filenames on cancellation.
        let name = std::path::Path::new(&path)
            .file_name()
            .filter(|_| complete)
            .and_then(|n| n.to_str())
            .or_else(|| self.download_paths.get(&id)?.file_name()?.to_str())
            .or_else(|| (!suggested.is_empty()).then_some(suggested.as_str()))
            .or_else(|| previous.as_ref()?.get("name")?.as_str())
            .unwrap_or("download");
        let url = CefString::from(&item.url()).to_string();
        let reason = item.interrupt_reason();
        let retryable = item.is_interrupted() != 0
            && ui::retryable_download(
                &CefString::from(&item.original_url()).to_string(),
                &url,
                reason,
            );
        let row = json!({
            "id":id, "name":name, "path":path,
            "url": ui::download_source(&url), "reason":reason.get_raw(), "retryable":retryable,
            "received":item.received_bytes(), "total":item.total_bytes(),
            "speed":item.current_speed(), "percent":item.percent_complete(),
            "complete":complete, "canceled":item.is_canceled()!=0,
            "paused":item.is_paused()!=0, "interrupted":item.is_interrupted()!=0,
            "in_progress":in_progress, "time":now()
        });
        if let Some(old) = previous {
            *old = row;
        } else {
            self.downloads.push(row);
        }
        if in_progress {
            let control = self
                .download_callbacks
                .entry(id.clone())
                .or_insert(DownloadControl {
                    browser: source,
                    callback: None,
                    cancel_requested: false,
                });
            control.browser = source;
            if let Some(callback) = callback {
                control.callback = Some(callback.clone());
            }
        } else {
            self.download_callbacks.remove(&id);
            self.download_paths.remove(&id);
        }
        if self.downloads.len() > 500 {
            if let Some(index) = self
                .downloads
                .iter()
                .position(|row| row["in_progress"] != true)
            {
                self.downloads.remove(index);
            }
        }
        if !in_progress || self.download_saved_at.elapsed() > Duration::from_secs(2) {
            self.save_downloads();
        }
        if changed || started {
            let notice = if finished && self.prefs.show_download_notice && !self.bridge.private {
                source
                    .and_then(|browser| {
                        self.download_sources
                            .get(&browser)
                            .map(|source| source.window_id)
                            .or_else(|| self.browser_window(browser))
                    })
                    .map(|owner| (owner, id.as_str()))
            } else {
                None
            };
            self.notify_downloads(notice);
        }
        if let Some(source) =
            source.filter(|s| started || (!in_progress && self.download_sources.contains_key(s)))
        {
            let mut task = UpdateDownloadTab::new(source);
            post_task(ThreadId::UI, Some(&mut task));
        }
    }

    // Unexpected browser destruction can bypass the final download callback.
    fn retire_downloads(&mut self, source: i32) {
        let mut changed = false;
        self.download_callbacks.retain(|key, control| {
            if control.browser != Some(source) {
                return true;
            }
            self.download_paths.remove(key);
            if let Some(row) = self
                .downloads
                .iter_mut()
                .find(|d| d["id"] == *key && d["in_progress"] == true)
            {
                row["in_progress"] = json!(false);
                row["canceled"] = json!(control.cancel_requested);
                row["interrupted"] = json!(!control.cancel_requested);
                row["paused"] = json!(false);
                row["speed"] = json!(0);
                row["time"] = json!(now());
                changed = true;
            }
            false
        });
        if changed {
            self.save_downloads();
            self.notify_downloads(None);
        }
    }

    fn update_download_tab(&mut self, source: i32) {
        let previous = self.current_window;
        if self.download_sources.contains_key(&source) {
            if !self.has_download(source) {
                if let Some(retired) = self.download_sources.remove(&source) {
                    if self.select_window(retired.window_id) {
                        self.release_view(retired.view, Some(retired.overlay));
                        self.select_window(previous);
                    }
                }
            }
            return;
        }
        let Some(tab) = self.tabs.values().find(|t| {
            t.download_opener.is_some() && t.browser().is_some_and(|b| b.identifier() == source)
        }) else {
            return;
        };
        let Some((opener, opened)) = tab.download_opener else {
            return;
        };
        let (id, owner) = (tab.id, tab.window_id);
        if tab.pinned
            || tab.can_step(false)
            || tab.can_step(true)
            || opened.elapsed() > Duration::from_secs(15)
            || self.pending_closes.contains_key(&owner)
            || self.closing_windows.contains(&owner)
            || self.tabs.get(&opener).is_none_or(|t| t.window_id != owner)
            || !self.select_window(owner)
        {
            return;
        }
        if self.tab_order.contains(&opener) && self.tab_order.contains(&id) {
            if self.active == id {
                self.active = opener;
            }
            self.tab_order.retain(|&other| other != id);
            // Destroying CEF's originating BrowserView would stop progress and
            // completion callbacks, even though the file keeps downloading.
            self.visibility();
            let tab = self.tabs.remove(&id).unwrap();
            self.close_tab_content(tab);
            self.persist_tabs();
            self.notify_downloads(None);
        }
        self.select_window(previous);
    }
}

// Change native views only after CEF returns from the download callback.
wrap_task! {
    struct UpdateDownloadTab { source: i32 }
    impl Task {
        fn execute(&self) {
            with_engine(|e| e.update_download_tab(self.source));
        }
    }
}

wrap_download_handler! {
    struct Downloads;
    impl DownloadHandler {
        fn can_download(&self, _browser: Option<&mut Browser>, _url: Option<&CefString>, _method: Option<&CefString>) -> i32 { 1 }
        fn on_before_download(&self, browser: Option<&mut Browser>, item: Option<&mut DownloadItem>, name: Option<&CefString>, callback: Option<&mut BeforeDownloadCallback>) -> i32 {
            let (Some(item), Some(callback)) = (item, callback) else { return 0 };
            let mut path = String::new();
            let mut ask = true;
            with_engine(|e| {
                let id = e.download_id(browser.as_deref(), item.id());
                let mut suggested = name.map(|n| n.to_string()).unwrap_or_else(|| "download".into());
                let explicit = navigation::consume_save(browser.as_deref(), item, &mut suggested);
                let directory = &e.prefs.download_directory;
                ask = explicit || e.prefs.ask_download_location || std::fs::create_dir_all(directory).is_err();
                let reserved = e.download_paths.values().cloned().collect();
                let target = ui::download_path(directory, &suggested, &reserved);
                path = target.to_string_lossy().into_owned();
                e.download_paths.insert(id, target);
                e.update_download(browser, item, None);
            });
            callback.cont(Some(&CefString::from(path.as_str())), i32::from(ask));
            1
        }
        fn on_download_updated(&self, browser: Option<&mut Browser>, item: Option<&mut DownloadItem>, callback: Option<&mut DownloadItemCallback>) {
            if let Some(item) = item {
                with_engine(|e| e.update_download(browser, item, callback));
            }
        }
    }
}

// CEF can synchronously destroy a browser while its owner is mutably borrowed.
// Only carry the stable identifier past OnBeforeClose, never the browser itself.
wrap_task! {
    struct BrowserClosed { id: i32 }
    impl Task {
        fn execute(&self) {
            with_engine(|e| {
                e.cancel_browser_calls(self.id);
                e.shell_restarts.remove(&self.id);
                e.download_sources.remove(&self.id);
                e.retire_downloads(self.id);
            });
        }
    }
}

wrap_dev_tools_message_observer! {
    struct DevObserver;
    impl DevToolsMessageObserver {
        fn on_dev_tools_method_result(
            &self,
            browser: Option<&mut Browser>,
            id: i32,
            success: i32,
            result: Option<&[u8]>,
        ) {
            with_engine(|e| {
                if !e.pending.get(&id).is_some_and(|p| Some(p.browser) == browser.as_ref().map(|b| b.identifier())) {
                    return;
                }
                if let Some(p) = e.pending.remove(&id) {
                    let value: Json = result
                        .and_then(|r| serde_json::from_slice(r).ok())
                        .unwrap_or(Json::Null);
                    resources::complete(e, p, success != 0, value);
                }
            });
        }
    }
}

pub fn setup(bridge: Bridge, prefs: Preferences, rx: mpsc::Receiver<Command>) {
    if !bridge.private {
        addons::prepaint::update(&prefs);
    }
    ENGINE.with(|s| {
        let enabled = !bridge.private && prefs.campus_consent == Some(true);
        let canvas = CanvasAdapter::load(&bridge.profile, enabled);
        let vault = if enabled {
            CredentialVault::load(&bridge.profile)
        } else {
            CredentialVault::empty(&bridge.profile)
        };
        let campus = if canvas.data.is_null() {
            json!({})
        } else {
            json!({"canvas":{"data":canvas.data,"updated_at":canvas.revision}})
        };
        *s.borrow_mut() = Some(Engine {
            bridge: bridge.clone(),
            prefs,
            prefs_revision: 0,
            saved_prefs_revision: 0,
            history_edits: Default::default(),
            photo: crate::appearance::Photo::load(&bridge.profile),
            rx,
            focused_window: 1,
            current_window: 1,
            next_window: 2,
            other_windows: BTreeMap::new(),
            closing_windows: BTreeSet::new(),
            shell_restarts: BTreeMap::new(),
            pending_closes: BTreeMap::new(),
            drag_session: uuid::Uuid::new_v4().to_string(),
            auth_window: 1,
            window: None,
            shell: None,
            ui_context: None,
            private_context: None,
            extensions_view: None,
            native_windows: BTreeMap::new(),
            tabs: BTreeMap::new(),
            tab_order: vec![],
            closed_tabs: vec![],
            active: 1,
            next_tab: 1,
            restoring: true,
            bounds: Viewport::default(),
            tab_bar: Rect::default(),
            address_bar: Rect::default(),
            tab_rects: vec![],
            pending: BTreeMap::new(),
            next_call: 1,
            downloads: ui::load_downloads(&bridge.profile),
            download_callbacks: BTreeMap::new(),
            crx_reviews: crx::Reviews::default(),
            download_sources: BTreeMap::new(),
            download_session: uuid::Uuid::new_v4().to_string(),
            download_paths: BTreeMap::new(),
            download_saved_at: Instant::now(),
            popup: None,
            find_result: json!({"count":0,"active":0}),
            events: vec![],
            closing: false,
            overlay: false,
            campus,
            campus_revision: 0,
            canvas,
            vault,
            planner: Default::default(),
            dashboard_cache: Default::default(),
            services: Default::default(),
            capture: None,
            capture_at: Instant::now(),
            capture_dirty: true,
            capture_generation: 0,
            canvas_generation: 0,
            auxiliary: vec![],
            auth_open: false,
            fresh_login: None,
            login_requested: None,
            auth_bounds: Rect::default(),
        })
    });
}

#[cfg(target_os = "macos")]
pub fn show_window() {
    let mut window = None;
    with_engine(|e| {
        if e.select_window(e.focused_window) && !e.closing_windows.contains(&e.current_window) {
            window = e.window.clone();
        }
    });
    if let Some(window) = window {
        window.show();
    }
}

#[cfg(target_os = "macos")]
pub fn request_quit() {
    // AppKit can call terminate during an Engine borrow.
    let mut task = windows::QuitApplication::new(None);
    post_task(ThreadId::UI, Some(&mut task));
}

#[cfg(target_os = "macos")]
pub fn cancel_quit() {
    windows::cancel_pending(None);
}

static BROWSER_COUNT: std::sync::atomic::AtomicI32 = std::sync::atomic::AtomicI32::new(0);
wrap_life_span_handler! {
    struct Life;
    impl LifeSpanHandler {
        fn on_before_popup(
            &self,
            browser: Option<&mut Browser>,
            _frame: Option<&mut Frame>,
            _popup_id: i32,
            target: Option<&CefString>,
            _name: Option<&CefString>,
            disposition: WindowOpenDisposition,
            _gesture: i32,
            _features: Option<&PopupFeatures>,
            _info: Option<&mut WindowInfo>,
            _client: Option<&mut Option<Client>>,
            _settings: Option<&mut BrowserSettings>,
            extra: Option<&mut Option<DictionaryValue>>,
            _access: Option<&mut i32>,
        ) -> i32 {
            let opener = browser.as_ref().map(|b| b.identifier());
            let handled = navigation::chrome_popup(browser, target, disposition);
            if let (0, Some(id), Some(info)) = (handled, opener, extra) {
                with_engine(|e| {
                    if info.is_none() && e.tabs.values().any(|t| {
                        !t.crashed && t.overlay.is_some()
                            && t.browser().is_some_and(|b| b.identifier() == id)
                    }) {
                        *info = addons::prepaint::view(e.bridge.private);
                    }
                });
            }
            handled
        }

        fn on_after_created(&self, _browser: Option<&mut Browser>) {
            BROWSER_COUNT.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        }
        fn do_close(&self, browser: Option<&mut Browser>) -> i32 {
            i32::from(browser.is_some_and(|b| windows::page_ready(b.identifier())))
        }
        fn on_before_close(&self, browser: Option<&mut Browser>) {
            if let Some(browser) = browser {
                let mut task = BrowserClosed::new(browser.identifier());
                post_task(ThreadId::UI, Some(&mut task));
            }
            if BROWSER_COUNT.fetch_sub(1, std::sync::atomic::Ordering::SeqCst) == 1 {
                let mut closing = false;
                with_engine(|e| closing = e.closing);
                if closing {
                    quit_message_loop();
                }
            }
        }
    }
}
#[cfg(target_os = "linux")]
type NativeKeyEvent = cef::sys::XEvent;
#[cfg(target_os = "windows")]
type NativeKeyEvent = cef::sys::MSG;

fn shell_shortcut(browser: Browser, key: &str, shift: bool, alt: bool, command: bool) {
    if key == "l" {
        if let Some(host) = browser.host() {
            host.set_focus(1);
        }
    }
    if let Some(frame) = browser.main_frame() {
        let mods = json!({"key":key,"ctrlKey":!command,"metaKey":command,"shiftKey":shift,"altKey":alt,"bubbles":true,"cancelable":true});
        let script = if key.starts_with("gc://") {
            format!(
                "window.dispatchEvent(new CustomEvent('gesus:open',{{detail:{}}}))",
                json!(key)
            )
        } else {
            format!("document.dispatchEvent(new KeyboardEvent('keydown',{mods}))")
        };
        frame.execute_java_script(Some(&CefString::from(script.as_str())), None, 0);
    }
}

#[cfg(target_os = "macos")]
pub fn menu_command(key: &str, shift: bool, alt: bool) {
    let mut shell = None;
    with_engine(|e| {
        if e.select_window(e.focused_window) {
            shell = e.shell.as_ref().and_then(|v| v.browser());
        }
    });
    if let Some(shell) = shell {
        shell_shortcut(shell, key, shift, alt, true);
    }
}

#[cfg(target_os = "macos")]
fn edit_shortcut(browser: &Browser, event: &KeyEvent) -> bool {
    if ![KeyEventType::RAWKEYDOWN, KeyEventType::KEYDOWN].contains(&event.type_)
        || event.modifiers & ((1 << 7) | (1 << 3) | (1 << 2)) != 1 << 7
    {
        return false;
    }
    let shift = event.modifiers & 2 != 0;
    let action: fn(&Frame) = match (event.windows_key_code, shift) {
        (65, false) => Frame::select_all,
        (67, false) => Frame::copy,
        (86, false) => Frame::paste,
        (88, false) => Frame::cut,
        (90, false) => Frame::undo,
        (90, true) => Frame::redo,
        (86, true) => Frame::paste_and_match_style,
        _ => return false,
    };
    // In CEF Alloy the renderer may receive the key first. Use the sender's
    // frame; a retained page underneath the omnibox is not an edit target.
    if let Some(frame) = browser.focused_frame().or_else(|| browser.main_frame()) {
        action(&frame);
        return true;
    }
    false
}

fn handle_shortcut(event: Option<&KeyEvent>) -> i32 {
    let Some(event) = event else { return 0 };
    if event.windows_key_code == 27
        && [KeyEventType::RAWKEYDOWN, KeyEventType::KEYDOWN].contains(&event.type_)
    {
        let mut popup = false;
        with_engine(|e| popup = e.popup.as_ref().is_some_and(|p| p.kind != "address"));
        if popup {
            let owner = self_current_window();
            let mut task = ui::DismissPopup::new(owner, None);
            post_task(ThreadId::UI, Some(&mut task));
            return 1;
        }
        let mut open = false;
        with_engine(|e| open = e.auth_open && e.auth_window == e.current_window);
        if open {
            let mut task = CancelLogin::new();
            post_task(ThreadId::UI, Some(&mut task));
            return 1;
        }
    }
    if ![KeyEventType::RAWKEYDOWN, KeyEventType::KEYDOWN].contains(&event.type_)
        || (event.modifiers & ((1 << 2) | (1 << 7)) == 0
            && ![116, 122, 123].contains(&event.windows_key_code)
            && !(event.modifiers & (1 << 3) != 0 && [37, 39].contains(&event.windows_key_code)))
    {
        return 0;
    }
    let mac = cfg!(target_os = "macos");
    let command = mac && event.modifiers & (1 << 7) != 0;
    let alt = event.modifiers & (1 << 3) != 0;
    let shift = event.modifiers & 2 != 0;
    let code = event.windows_key_code;
    // Ctrl+A / Ctrl+E and Option+arrows are native text editing on macOS.
    if mac && !command && ![9, 116, 122, 123].contains(&code) {
        return 0;
    }
    let key = match code {
        72 if command => return 0,
        89 if command && !alt => "y",
        219 if command => "BrowserBack",
        221 if command => "BrowserForward",
        37 if command && alt => "PreviousTab",
        39 if command && alt => "NextTab",
        73 if command && alt => "F12",
        66 if command && alt => "b",
        70 if command && event.modifiers & (1 << 2) != 0 => "F11",
        _ if command && alt => return 0,
        37 if event.modifiers & (1 << 3) != 0 => "BrowserBack",
        39 if event.modifiers & (1 << 3) != 0 => "BrowserForward",
        116 => "F5",
        76 => "l",
        78 => "n",
        84 => "t",
        87 => "w",
        188 => ",",
        70 => "f",
        72 => "h",
        74 => "j",
        68 => "d",
        80 => "p",
        82 => "r",
        83 => "s",
        66 if event.modifiers & 2 != 0 => "b",
        65 if event.modifiers & 2 != 0 => "a",
        9 => "Tab",
        187 => "=",
        189 => "-",
        48 => "0",
        122 => "F11",
        123 => "F12",
        73 if event.modifiers & 2 != 0 => "i",
        49 => "1",
        50 => "2",
        51 => "3",
        52 => "4",
        53 => "5",
        54 => "6",
        55 => "7",
        56 => "8",
        57 => "9",
        _ => return 0,
    };
    let mut shell = None;
    with_engine(|e| shell = e.shell.as_ref().and_then(|v| v.browser()));
    if let Some(shell) = shell {
        shell_shortcut(shell, key, shift, alt, command);
        return 1;
    }
    0
}
#[cfg(not(target_os = "macos"))]
wrap_keyboard_handler! {struct Keys;impl KeyboardHandler{fn on_pre_key_event(&self,browser:Option<&mut Browser>,event:Option<&KeyEvent>,_os_event:Option<&mut NativeKeyEvent>,_shortcut:Option<&mut i32>)->i32{if let Some(id)=browser.map(|b|b.identifier()){with_engine(|e|{if let Some(owner)=e.browser_window(id){e.select_window(owner);}});}handle_shortcut(event)}}}
#[cfg(target_os = "macos")]
wrap_keyboard_handler! {
    struct Keys;
    impl KeyboardHandler{
        fn on_pre_key_event(&self,browser:Option<&mut Browser>,event:Option<&KeyEvent>,_os_event:*mut u8,_shortcut:Option<&mut i32>)->i32{
            if let Some(browser)=browser {
                if event.is_some_and(|ev|edit_shortcut(browser,ev)){return 1;}
                with_engine(|e|{if let Some(owner)=e.browser_window(browser.identifier()){e.select_window(owner);}});
            }
            handle_shortcut(event)
        }
    }
}

struct SessionSummary {
    reply: std::sync::Mutex<Option<Reply>>,
    counts: std::sync::Mutex<BTreeMap<String, (u32, u32)>>,
}

impl Drop for SessionSummary {
    fn drop(&mut self) {
        if let Some(reply) = self.reply.lock().unwrap().take() {
            let services:Vec<_>=self.counts.lock().unwrap().iter().map(|(id,(count,http_only))|json!({"id":id,"status":if *count>0{"session_detected"}else{"no_session"},"cookie_count":count,"http_only_count":http_only})).collect();
            let _=reply.send(json!({"services":services,"notice":"发现站点 Cookie 不等于已验证登录，数据查询会另行检测"}));
        }
    }
}

wrap_cookie_visitor! {struct SessionVisitor{summary:std::sync::Arc<SessionSummary>,service:String}impl CookieVisitor{fn visit(&self,cookie:Option<&Cookie>,_count:i32,_total:i32,_delete:Option<&mut i32>)->i32{if let Some(cookie)=cookie{let mut counts=self.summary.counts.lock().unwrap();let pair=counts.entry(self.service.clone()).or_default();pair.0+=1;if cookie.httponly!=0{pair.1+=1}}1}}}

// Native calls can re-enter the engine.
fn window_handle(id: u32) -> Option<Window> {
    let mut window = None;
    with_engine(|e| {
        if e.select_window(id) {
            window = e.window.clone();
        }
    });
    window
}

wrap_task! {
    struct WindowAction {
        action: String,
        id: u32,
    }
    impl Task {
        fn execute(&self) {
            let Some(window) = window_handle(self.id) else {
                return;
            };
            match self.action.as_str() {
                "window.minimize" => window.minimize(),
                "window.maximize" if window.is_maximized() != 0 => window.restore(),
                "window.maximize" => window.maximize(),
                "window.close" => window.close(),
                _ => {}
            }
        }
    }
}

wrap_drag_handler! {struct WindowDrag;impl DragHandler{fn on_drag_enter(&self,browser:Option<&mut Browser>,data:Option<&mut DragData>,_mask:DragOperationsMask)->i32{
 let internal=data.is_some_and(|d|navigation::internal_drag_url(&CefString::from(&d.link_url()).to_string())||navigation::internal_drag_url(&CefString::from(&d.fragment_text()).to_string())||CefString::from(&d.fragment_text()).to_string().starts_with("GesusTab\n"));
 let mut shell=false;if let Some(browser)=browser{with_engine(|e|{shell=e.shell_owner(browser.identifier()).is_some();});}
 (internal&&!shell) as i32
}fn on_draggable_regions_changed(&self,browser:Option<&mut Browser>,_frame:Option<&mut Frame>,regions:Option<&[DraggableRegion]>){if let Some(browser)=browser{let id=browser.identifier();with_engine(|e|{if let Some(owner)=e.browser_window(id){e.select_window(owner);}
 if e.shell.as_ref().and_then(|v|v.browser()).is_some_and(|b|b.identifier()==id){if let Some(w)=&e.window{w.set_draggable_regions(regions);}}});}}}}

fn local_title(url: &str) -> &str {
    match url
        .strip_prefix("gc://")
        .unwrap_or(url)
        .split('/')
        .next()
        .unwrap_or("")
    {
        "calendar" => "双校历",
        "settings" => "设置",
        "campus" => "学院首页",
        "automation" => "高级接口",
        "bookmarks" => "书签管理器",
        "history" => "浏览历史",
        "downloads" => "下载",
        "reading" => "稍后阅读",
        _ => "学院首页",
    }
}

wrap_task! {
    struct CloseTab {
        browser: Browser,
    }
    impl Task {
        fn execute(&self) {
            if let Some(host) = self.browser.host() {
                host.close_browser(0);
            }
        }
    }
}

fn rect_json(r: Rect) -> Json {
    json!({"x":r.x,"y":r.y,"width":r.width,"height":r.height})
}

#[cfg(debug_assertions)]
wrap_task! {
    struct NativePointer { x: i32, y: i32, id: u32, move_only: bool, right: bool }
    impl Task {
        fn execute(&self) {
            let Some(window) = window_handle(self.id) else { return };
            #[cfg(target_os = "macos")]
            crate::mac::test_pointer(&window, self.x, self.y, self.move_only, self.right);
            #[cfg(not(target_os = "macos"))]
            {
                let b = window.client_area_bounds_in_screen();
                window.send_mouse_move(b.x + self.x, b.y + self.y);
                if !self.move_only {
                    let button = if self.right { MouseButtonType::RIGHT } else { MouseButtonType::LEFT };
                    window.send_mouse_events(button, 1, 1);
                }
            }
        }
    }
}

#[cfg(debug_assertions)]
wrap_task! {
    struct NativeKey { code: i32, flags: u32, id: u32 }
    impl Task {
        fn execute(&self) {
            let Some(window) = window_handle(self.id) else { return };
            #[cfg(target_os = "macos")]
            if self.code == 81 && self.flags == (1 << 7) {
                crate::mac::test_quit_shortcut(&window);
                return;
            }
            window.send_key_press(self.code, self.flags);
        }
    }
}

#[cfg(debug_assertions)]
wrap_task! {
    struct NativeResize { width: i32, height: i32, id: u32 }
    impl Task {
        fn execute(&self) {
            if let Some(window) = window_handle(self.id) {
                window.set_size(Some(&Size { width: self.width, height: self.height }));
            }
        }
    }
}

#[cfg(debug_assertions)]
wrap_task! {
    struct NativeBounds { id: u32, rect: Rect }
    impl Task {
        fn execute(&self) {
            if let Some(window) = window_handle(self.id) {
                window.set_bounds(Some(&self.rect));
            }
        }
    }
}

wrap_task! {
    struct CancelLogin;
    impl Task {
        fn execute(&self) {
            with_engine(|e| e.close_auxiliary());
        }
    }
}

fn self_current_window() -> u32 {
    let mut id = 1;
    with_engine(|e| id = e.current_window);
    id
}
