use super::*;

// Window-local state is kept separate from the shared profile, cookies, downloads
// and live WebContents. Switching the command target never reloads a tab.
pub(super) struct WindowState {
    window: Option<Window>,
    shell: Option<BrowserView>,
    extensions_view: Option<BrowserView>,
    pub(super) tab_order: Vec<u32>,
    closed_tabs: Vec<String>,
    active: u32,
    bounds: Viewport,
    tab_bar: Rect,
    address_bar: Rect,
    tab_rects: Vec<(u32, Rect)>,
    popup: Option<ui::Popup>,
    find_result: Json,
    overlay: bool,
}
impl Default for WindowState {
    fn default() -> Self {
        Self {
            window: None,
            shell: None,
            extensions_view: None,
            tab_order: vec![],
            closed_tabs: vec![],
            active: 0,
            bounds: Viewport::default(),
            tab_bar: Rect::default(),
            address_bar: Rect::default(),
            tab_rects: vec![],
            popup: None,
            find_result: json!({"count":0,"active":0}),
            overlay: false,
        }
    }
}
impl WindowState {
    pub(super) fn shell_browser_id(&self) -> Option<i32> {
        self.shell
            .as_ref()
            .and_then(|v| v.browser())
            .map(|b| b.identifier())
    }
}
impl Engine {
    pub(super) fn shell_owner(&self, browser: i32) -> Option<u32> {
        if self
            .shell
            .as_ref()
            .and_then(|v| v.browser())
            .is_some_and(|b| b.identifier() == browser)
        {
            return Some(self.current_window);
        }
        self.other_windows
            .iter()
            .find_map(|(&id, w)| (w.shell_browser_id() == Some(browser)).then_some(id))
    }

    pub(super) fn dismiss_addon_panels(&mut self) {
        let media_off = !self.prefs.media_tools;
        for panel in std::iter::once(&mut self.popup)
            .chain(self.other_windows.values_mut().map(|w| &mut w.popup))
        {
            if let Some(popup) =
                panel.take_if(|p| p.kind == "extensions" || (media_off && p.kind == "addons"))
            {
                popup.dismiss();
            }
        }
    }

    fn take_window_state(&mut self) -> WindowState {
        WindowState {
            window: self.window.take(),
            shell: self.shell.take(),
            extensions_view: self.extensions_view.take(),
            tab_order: std::mem::take(&mut self.tab_order),
            closed_tabs: std::mem::take(&mut self.closed_tabs),
            active: self.active,
            bounds: self.bounds.clone(),
            tab_bar: self.tab_bar.clone(),
            address_bar: self.address_bar.clone(),
            tab_rects: self.tab_rects.clone(),
            popup: self.popup.take(),
            find_result: std::mem::take(&mut self.find_result),
            overlay: self.overlay,
        }
    }

    pub(super) fn select_window(&mut self, id: u32) -> bool {
        if id == self.current_window {
            return true;
        }
        let Some(next) = self.other_windows.remove(&id) else {
            return false;
        };
        let previous = self.take_window_state();
        self.other_windows.insert(self.current_window, previous);
        self.current_window = id;
        self.window = next.window;
        self.shell = next.shell;
        self.extensions_view = next.extensions_view;
        self.tab_order = next.tab_order;
        self.closed_tabs = next.closed_tabs;
        self.active = next.active;
        self.bounds = next.bounds;
        self.tab_bar = next.tab_bar;
        self.address_bar = next.address_bar;
        self.tab_rects = next.tab_rects;
        self.popup = next.popup;
        self.find_result = next.find_result;
        self.overlay = next.overlay;
        true
    }

    pub(super) fn is_active_tab(&self, tab: &Tab) -> bool {
        if tab.window_id == self.current_window {
            return self.active == tab.id;
        }
        self.other_windows
            .get(&tab.window_id)
            .is_some_and(|w| w.active == tab.id)
    }

    pub(super) fn browser_window(&self, browser_id: i32) -> Option<u32> {
        let matches = |view: &Option<BrowserView>| {
            view.as_ref()
                .and_then(|v| v.browser())
                .is_some_and(|b| b.identifier() == browser_id)
        };
        if matches(&self.shell)
            || matches(&self.extensions_view)
            || self
                .popup
                .as_ref()
                .is_some_and(|p| matches(&Some(p.view.clone())))
        {
            return Some(self.current_window);
        }
        for (&id, state) in &self.other_windows {
            if matches(&state.shell)
                || matches(&state.extensions_view)
                || state
                    .popup
                    .as_ref()
                    .is_some_and(|p| matches(&Some(p.view.clone())))
            {
                return Some(id);
            }
        }
        self.tabs
            .values()
            .find(|t| t.browser().is_some_and(|b| b.identifier() == browser_id))
            .map(|t| t.window_id)
            .or_else(|| {
                self.auxiliary
                    .iter()
                    .find(|a| {
                        a.view
                            .browser()
                            .is_some_and(|b| b.identifier() == browser_id)
                    })
                    .map(|a| a.window_id)
            })
    }

    pub(super) fn window_summary(&self) -> Json {
        let mut rows = vec![
            json!({"id":self.current_window,"tabs":self.tab_order.len(),"active":self.active,"rect":self.window.as_ref().map(|w|rect_json(w.client_area_bounds_in_screen())),"tabbar":rect_json(self.tab_bar.clone())}),
        ];
        rows.extend(self.other_windows.iter().map(|(&id,w)|json!({"id":id,"tabs":w.tab_order.len(),"active":w.active,"rect":w.window.as_ref().map(|w|rect_json(w.client_area_bounds_in_screen())),"tabbar":rect_json(w.tab_bar.clone())})));
        rows.sort_by_key(|row| row["id"].as_u64());
        json!(rows)
    }

    pub(super) fn new_window(
        &mut self,
        url: Option<String>,
        transfer: Option<u32>,
        position: Option<Rect>,
    ) -> u32 {
        let id = self.next_window;
        self.next_window += 1;
        self.other_windows.insert(id, WindowState::default());
        let mut task = CreateWindow::new(id, url, transfer, position);
        post_task(ThreadId::UI, Some(&mut task));
        id
    }

    fn notify_tab_transfer(&self) {
        if let Some(frame) = self
            .shell
            .as_ref()
            .and_then(|view| view.browser())
            .and_then(|browser| browser.main_frame())
        {
            frame.execute_java_script(
                Some(&CefString::from(
                    "window.dispatchEvent(new Event('gesus:tab-transfer'))",
                )),
                None,
                0,
            );
        }
    }

    // Downloads are shared across windows. Only signal state transitions;
    // routine byte counts are covered by the shell's existing polling.
    pub(super) fn notify_downloads(&self, notice: Option<(u32, &str)>) {
        for (window, shell) in std::iter::once((self.current_window, &self.shell))
            .chain(self.other_windows.iter().map(|(&id, w)| (id, &w.shell)))
        {
            if let Some(frame) = shell
                .as_ref()
                .and_then(|v| v.browser())
                .and_then(|b| b.main_frame())
            {
                // Only the originating window should open a completion card.
                let detail = json!(notice
                    .filter(|(owner, _)| *owner == window)
                    .map(|(_, id)| id));
                let script = format!(
                    "window.dispatchEvent(new CustomEvent('gesus:downloads-changed',{{detail:{detail}}}))"
                );
                frame.execute_java_script(Some(&CefString::from(script.as_str())), None, 0);
            }
        }
    }

    pub(super) fn move_tab(
        &mut self,
        tab_id: u32,
        target: u32,
        index: Option<usize>,
    ) -> Result<(), String> {
        let source = self.tabs.get(&tab_id).ok_or("标签页已关闭")?.window_id;
        if !self.select_window(target) || self.window.is_none() {
            return Err("目标窗口尚未就绪".into());
        }
        if source == target {
            self.tab_order.retain(|&id| id != tab_id);
            let at = index
                .unwrap_or(self.tab_order.len())
                .min(self.tab_order.len());
            self.tab_order.insert(at, tab_id);
            self.tab_order.sort_by_key(|id| !self.tabs[id].pinned);
            self.active = tab_id;
            self.visibility();
            self.persist_tabs();
            return Ok(());
        }
        let chrome = self.tabs[&tab_id]
            .browser()
            .and_then(|b| b.host())
            .is_some_and(|h| h.runtime_style() == RuntimeStyle::CHROME);
        let source_empty = {
            let state = self
                .other_windows
                .get_mut(&source)
                .ok_or("来源窗口已关闭")?;
            let old = state
                .tab_order
                .iter()
                .position(|&id| id == tab_id)
                .unwrap_or(0);
            state.tab_order.retain(|&id| id != tab_id);
            if state.active == tab_id {
                state.active = state
                    .tab_order
                    .get(old.min(state.tab_order.len().saturating_sub(1)))
                    .copied()
                    .unwrap_or(0);
            }
            state.tab_order.is_empty()
        };
        let view = self.tabs.get_mut(&tab_id).unwrap().view.take();
        if let Some(controller) = self.tabs.get_mut(&tab_id).unwrap().overlay.take() {
            if controller.is_valid() != 0 {
                controller.set_visible(0);
                controller.destroy();
            }
        }
        let (view, overlay) = if chrome {
            if let Some(view) = view {
                view.set_visible(0);
            }
            let view = self.extensions_view.clone().ok_or("扩展视图未就绪")?;
            if let Some(frame) = view.browser().and_then(|b| b.main_frame()) {
                frame.load_url(Some(&CefString::from(self.tabs[&tab_id].url.as_str())));
            }
            (Some(view), None)
        } else if let Some(view) = view {
            let overlay = self.attach_content(&view)?;
            (Some(view), Some(overlay))
        } else {
            (None, None)
        };
        let tab = self.tabs.get_mut(&tab_id).unwrap();
        tab.window_id = target;
        tab.view = view;
        tab.overlay = overlay;
        let at = index
            .unwrap_or(self.tab_order.len())
            .min(self.tab_order.len());
        self.tab_order.insert(at, tab_id);
        self.tab_order.sort_by_key(|id| !self.tabs[id].pinned);
        self.active = tab_id;
        self.select_window(source);
        self.visibility();
        if !source_empty {
            self.notify_tab_transfer();
        }
        self.select_window(target);
        self.visibility();
        self.notify_tab_transfer();
        self.persist_tabs();
        if let Some(window) = &self.window {
            window.show();
            window.activate();
        }
        if source_empty {
            let mut task = WindowAction::new("window.close".into(), source);
            post_task(ThreadId::UI, Some(&mut task));
        }
        Ok(())
    }

    fn start_window_close(&mut self, all: bool) {
        let owner = self.current_window;
        let mut request = PendingClose::default();
        if all {
            request.scope = CloseScope::Application;
        }
        let mut waiting = BTreeSet::new();
        if !self.bridge.private {
            let token = uuid::Uuid::new_v4().to_string();
            let script = format!(
                "window.dispatchEvent(new CustomEvent('gesus:flush-close',{{detail:'{token}'}}))"
            );
            let script = CefString::from(script.as_str());
            let shells = std::iter::once((owner, &self.shell)).chain(
                self.other_windows
                    .iter()
                    .filter(|_| all)
                    .map(|(&id, w)| (id, &w.shell)),
            );
            for (id, shell) in shells {
                let Some(frame) = shell
                    .as_ref()
                    .and_then(|v| v.browser())
                    .and_then(|b| b.main_frame())
                else {
                    continue;
                };
                if CefString::from(&frame.url())
                    .to_string()
                    .starts_with(&self.bridge.shell_url)
                {
                    waiting.insert(id);
                    frame.execute_java_script(Some(&script), None, 0);
                }
            }
            if !waiting.is_empty() {
                let mut fallback = FlushTimeout::new(token.clone());
                post_delayed_task(ThreadId::UI, Some(&mut fallback), 1500);
                request.decision = Decision::Saving { token, waiting };
            }
        }
        if matches!(request.decision, Decision::Collecting) {
            resume(owner);
        }
        self.pending_closes.insert(owner, request);
    }

    pub(super) fn finish_flush(&mut self, sender: Option<u32>, token: &str, saved: bool) {
        let Some((&owner, pending)) = self.pending_closes.iter_mut().find(|(_, pending)| {
            matches!(&pending.decision, Decision::Saving { token: current, .. } if current == token)
        }) else {
            return;
        };
        let Decision::Saving { waiting, .. } = &mut pending.decision else {
            return;
        };
        if let Some(id) = sender {
            if !waiting.remove(&id) {
                return;
            }
            if !saved {
                self.pending_closes.remove(&owner);
                return;
            }
            if !waiting.is_empty() {
                return;
            }
        } else {
            eprintln!("Window did not respond to the save request before close");
        }
        pending.decision = Decision::Collecting;
        resume(owner);
    }

    // The final acknowledgement can come from a background window.
    fn prepare_close(&mut self, all: bool) {
        self.persist();
        self.save_downloads();
        let mut ids = vec![self.current_window];
        if all {
            ids.extend(self.other_windows.keys().copied());
        } else if let Some(target) = self
            .other_windows
            .keys()
            .copied()
            .find(|id| !self.closing_windows.contains(id))
        {
            self.transfer_downloads(target);
        }
        for id in ids {
            if !self.select_window(id) || !self.closing_windows.insert(id) {
                continue;
            }
            self.close_popup();
            self.services.close_window(id);
            if self.auth_window == id || self.other_windows.is_empty() {
                self.close_auxiliary();
            }
            let mut task = WindowAction::new("window.close".into(), id);
            post_task(ThreadId::UI, Some(&mut task));
        }
    }

    // CEF may skip beforeunload after a sibling cancelled an earlier close.
    pub(super) fn request_tab_close(&mut self, tab: u32, browser: Browser) {
        let id = self.current_window;
        if self.closing_windows.contains(&id)
            || self
                .pending_closes
                .values()
                .any(PendingClose::is_confirming)
        {
            return;
        }
        self.pending_closes.remove(&id);
        if browser
            .host()
            .is_some_and(|host| host.is_ready_to_be_closed() != 0)
        {
            self.pending_closes.insert(
                id,
                PendingClose {
                    scope: CloseScope::Tab(tab),
                    ..Default::default()
                },
            );
            resume(id);
        } else {
            let mut task = CloseTab::new(browser);
            post_task(ThreadId::UI, Some(&mut task));
        }
    }

    pub(super) fn request_tabs_close(&mut self, keep: u32, right: bool) {
        let id = self.current_window;
        if self.closing_windows.contains(&id)
            || self
                .pending_closes
                .values()
                .any(PendingClose::is_confirming)
        {
            return;
        }
        let targets: BTreeSet<_> = self
            .tab_order
            .iter()
            .copied()
            .skip_while(|&tab| right && tab != keep)
            .filter(|&tab| tab != keep && !self.tabs[&tab].pinned)
            .collect();
        if targets.is_empty() {
            return;
        }
        let request = PendingClose {
            scope: CloseScope::Tabs { keep, targets },
            ..Default::default()
        };
        self.pending_closes.insert(id, request);
        resume(id);
    }

    fn next_page(&self, request: &PendingClose) -> Option<(i32, BrowserHost)> {
        let here = self.current_window;
        let tabs = self
            .tabs
            .get(&self.active)
            .into_iter()
            .chain(
                self.tabs
                    .values()
                    .filter(|t| t.window_id == here && t.id != self.active),
            )
            .chain(
                self.tabs
                    .values()
                    .filter(|t| request.scope == CloseScope::Application && t.window_id != here),
            );
        tabs.filter(|tab| {
            tab.overlay.is_some()
                && match &request.scope {
                    CloseScope::Tab(id) => tab.id == *id,
                    CloseScope::Tabs { targets, .. } => !tab.pinned && targets.contains(&tab.id),
                    CloseScope::Application | CloseScope::Window => true,
                }
        })
        .find_map(|tab| {
            let browser = tab.browser()?;
            let id = browser.identifier();
            if request.waiting == Some(id)
                || request.approved.contains(&id)
                || request.dialogs.contains_key(&id)
            {
                return None;
            }
            let host = browser.host()?;
            (host.runtime_style() != RuntimeStyle::CHROME).then_some((id, host))
        })
    }

    fn root_hosts(&self) -> Vec<BrowserHost> {
        [&self.shell, &self.extensions_view]
            .into_iter()
            .flatten()
            .filter_map(|v| v.browser())
            .filter_map(|b| b.host())
            .collect()
    }

    pub(super) fn window_destroyed(&mut self, id: u32) {
        if !self.select_window(id) {
            return;
        }
        self.services.close_window(id);
        self.closing_windows.remove(&id);
        self.pending_closes.remove(&id);
        self.tabs.retain(|_, tab| tab.window_id != id);
        self.download_sources
            .retain(|_, source| source.window_id != id);
        self.crx_reviews.clear(id);
        self.window = None;
        self.shell = None;
        self.extensions_view = None;
        self.tab_order.clear();
        if let Some(next) = self.other_windows.keys().next().copied() {
            self.select_window(next);
            self.other_windows.remove(&id);
            if self.focused_window == id {
                self.focused_window = next;
            }
        } else {
            self.closing = true;
            self.bridge
                .stop
                .store(true, std::sync::atomic::Ordering::Relaxed);
        }
    }
}

// Use the shell's dock sizes until its first viewport measurement.
fn initial_viewport(client: &Rect, prefs: &Preferences) -> Rect {
    use gesus_core::Edge;
    #[derive(serde::Deserialize)]
    struct Size {
        width: i32,
        height: i32,
    }
    #[derive(serde::Deserialize)]
    struct CompactTabs {
        below: i32,
        width: i32,
    }
    #[derive(serde::Deserialize)]
    struct Metrics {
        title: i32,
        tabs: Size,
        #[serde(rename = "compactTabs")]
        compact_tabs: CompactTabs,
        toolbar: Size,
        sidebar: Size,
        bookmarks: i32,
    }
    static SIZES: std::sync::LazyLock<Metrics> = std::sync::LazyLock::new(|| {
        serde_json::from_str(include_str!("../../../desktop/src/dock-sizes.json"))
            .expect("Invalid built-in dock sizes")
    });
    let top = SIZES.title
        + if prefs.show_bookmarks_bar {
            SIZES.bookmarks
        } else {
            0
        };
    let mut rect = Rect {
        x: 0,
        y: top,
        width: client.width,
        height: client.height - top,
    };
    for (dock, size, in_title) in [
        (&prefs.tabs, &SIZES.tabs, true),
        (&prefs.toolbar, &SIZES.toolbar, false),
        (&prefs.sidebar, &SIZES.sidebar, false),
    ] {
        if !dock.visible || (in_title && dock.edge == Edge::Top) {
            continue;
        }
        match dock.edge {
            Edge::Left | Edge::Right => {
                let width = if in_title && client.width < SIZES.compact_tabs.below {
                    SIZES.compact_tabs.width
                } else {
                    size.width
                };
                rect.width -= width;
                if dock.edge == Edge::Left {
                    rect.x += width;
                }
            }
            Edge::Top | Edge::Bottom => {
                rect.height -= size.height;
                if dock.edge == Edge::Top {
                    rect.y += size.height;
                }
            }
        }
    }
    rect.width = rect.width.max(0);
    rect.height = rect.height.max(0);
    rect
}

wrap_task! {
    pub(super) struct CreateWindow {
        id: u32,
        url: Option<String>,
        transfer: Option<u32>,
        position: Option<Rect>,
    }
    impl Task {
        fn execute(&self) {
            let mut url = String::new();
            let mut context = None;
            let mut viewport = None;
            let mut private = false;
            with_engine(|e| {
                if e.select_window(self.id) {
                    url = format!("{}?window={}", e.bridge.shell_url, self.id);
                    context = e.ui_context.clone();
                    private = e.bridge.private;
                    viewport = Some(e.bounds.clone());
                }
            });
            let Some(viewport) = viewport else {
                return;
            };
            let mut client = BrowserClient::new();
            let mut delegate = ContentDelegate::new();
            let shell = browser_view_create(
                Some(&mut client),
                Some(&CefString::from(url.as_str())),
                Some(&BrowserSettings::default()),
                None,
                context.as_mut(),
                Some(&mut delegate),
            );
            // Chrome claims the widget theme before the Alloy shell attaches.
            let mut extension_client = BrowserClient::new();
            let mut extension_delegate = native_tools::ExtensionsDelegate::new(viewport);
            let extensions = if private {
                None
            } else {
                browser_view_create(
                    Some(&mut extension_client),
                    Some(&CefString::from("chrome://extensions/")),
                    Some(&BrowserSettings::default()),
                    None,
                    None,
                    Some(&mut extension_delegate),
                )
            };
            with_engine(|e| {
                e.select_window(self.id);
                e.shell = shell;
                e.extensions_view = extensions;
            });
            let mut delegate = WindowHandler::new(self.id, private);
            let window = window_create_top_level(Some(&mut delegate));
            if let (Some(window), Some(position)) = (&window, &self.position) {
                let area = display_get_matching_bounds(Some(position), 0)
                    .map(|d| d.work_area())
                    .unwrap_or(position.clone());
                let mut bounds = position.clone();
                bounds.width = bounds.width.min(area.width);
                bounds.height = bounds.height.min(area.height);
                bounds.x = bounds
                    .x
                    .clamp(area.x, area.x + (area.width - bounds.width).max(0));
                bounds.y = bounds
                    .y
                    .clamp(area.y, area.y + (area.height - bounds.height).max(0));
                window.set_bounds(Some(&bounds));
            }
            with_engine(|e| {
                if !e.select_window(self.id) {
                    return;
                }
                if let Some(window) = &window {
                    let client = window.client_area_bounds_in_screen();
                    *e.bounds.borrow_mut() = initial_viewport(&client, &e.prefs);
                }
                if let Some(tab) = self.transfer {
                    if let Err(error) = e.move_tab(tab, self.id, None) {
                        eprintln!("Tab transfer: {error}");
                        let _ = e.create_tab("gc://home");
                    }
                } else {
                    let _ = e.create_tab(self.url.as_deref().unwrap_or("gc://home"));
                }
                e.visibility();
            });
        }
    }
}
// Restore only the trusted shell from its local URL. Never replay a website
// navigation (which may have submitted a form) in response to a crash.
wrap_task! {
    pub(super) struct RestartShell { id: u32, browser: i32 }
    impl Task {
        fn execute(&self) {
            let mut target = None;
            with_engine(|e| {
                if e.closing || e.closing_windows.contains(&self.id)
                    || e.shell_owner(self.browser) != Some(self.id) {
                    return;
                }
                let previous = e.current_window;
                e.select_window(self.id);
                e.close_popup();
                e.overlay = false;
                e.visibility();
                if let Some(frame) = e.shell.as_ref().and_then(|v| v.browser()).and_then(|b| b.main_frame()) {
                    target = Some((frame, format!("{}?window={}", e.bridge.shell_url, self.id)));
                }
                e.select_window(previous);
            });
            if let Some((frame, url)) = target {
                frame.load_url(Some(&CefString::from(url.as_str())));
            }
        }
    }
}

wrap_task! {
    pub(super) struct RepairBounds {
        id: u32,
    }
    impl Task {
        fn execute(&self) {
            with_engine(|e| {
                if e.select_window(self.id) {
                    e.visibility();
                }
            });
        }
    }
}

#[derive(Default)]
pub(super) struct PendingClose {
    scope: CloseScope,
    waiting: Option<i32>,
    approved: BTreeSet<i32>,
    // None marks a page that already unloaded during a cancelled close.
    dialogs: BTreeMap<i32, Option<JsdialogCallback>>,
    decision: Decision,
}

#[derive(Default, PartialEq, Eq)]
enum CloseScope {
    Tab(u32),
    Tabs {
        keep: u32,
        targets: BTreeSet<u32>,
    },
    #[default]
    Window,
    Application,
}

#[derive(Default)]
enum Decision {
    #[default]
    Collecting,
    Saving {
        token: String,
        waiting: BTreeSet<u32>,
    },
    Prompt(String),
    Leave,
}

impl PendingClose {
    fn is_confirming(&self) -> bool {
        matches!(self.scope, CloseScope::Tabs { .. })
            || !self.dialogs.is_empty()
            || !matches!(self.decision, Decision::Collecting)
    }
}

// CEF callbacks can re-enter close handling.
pub(super) fn cancel_pending(invalidated: Option<i32>) {
    let mut cancel = Vec::new();
    with_engine(|e| {
        e.pending_closes.retain(|_, request| {
            if let Some(browser) = invalidated {
                if request.dialogs.remove(&browser).is_none() {
                    return true;
                }
            }
            cancel.extend(std::mem::take(&mut request.dialogs).into_values().flatten());
            false
        });
    });
    for callback in cancel {
        callback.cont(0, None);
    }
}

fn resume(id: u32) {
    let mut task = ContinueClose::new(id);
    post_task(ThreadId::UI, Some(&mut task));
}

wrap_task! {
    struct FlushTimeout { token: String }
    impl Task {
        fn execute(&self) {
            with_engine(|e| e.finish_flush(None, &self.token, true));
        }
    }
}

// A batch shares one decision. CEF cannot revoke an accepted beforeunload.
wrap_jsdialog_handler! {
    pub(super) struct CloseDialog;
    impl JsdialogHandler {
        fn on_before_unload_dialog(
            &self,
            browser: Option<&mut Browser>,
            _message: Option<&CefString>,
            reload: i32,
            callback: Option<&mut JsdialogCallback>,
        ) -> i32 {
            let (Some(browser), Some(callback)) = (browser, callback) else {
                return 0;
            };
            if reload != 0 {
                return 0;
            }
            let browser = browser.identifier();
            let mut handled = false;
            with_engine(|e| {
                let owner = e
                    .pending_closes
                    .iter()
                    .find_map(|(&id, r)| (r.waiting == Some(browser)).then_some(id));
                let Some(id) = owner else { return };
                if !e.select_window(id) {
                    return;
                }
                let request = &e.pending_closes[&id];
                if !matches!(request.scope, CloseScope::Tabs { .. })
                    && request.dialogs.is_empty()
                    && e.next_page(request).is_none()
                {
                    return;
                }
                if let Some(request) = e.pending_closes.get_mut(&id) {
                    request.dialogs.insert(browser, Some(callback.clone()));
                    request.waiting = None;
                    handled = true;
                    resume(id);
                }
            });
            i32::from(handled)
        }
        fn on_reset_dialog_state(&self, browser: Option<&mut Browser>) {
            if let Some(browser) = browser {
                cancel_pending(Some(browser.identifier()));
            }
        }
    }
}

wrap_task! {
    pub(super) struct ResolveClose {
        id: u32,
        request: String,
        leave: bool,
    }
    impl Task {
        fn execute(&self) {
            let mut cancel = Vec::new();
            with_engine(|e| {
                let Some(pending) = e.pending_closes.get_mut(&self.id) else {
                    return;
                };
                if !matches!(&pending.decision, Decision::Prompt(token) if token == &self.request) {
                    return;
                }
                if self.leave {
                    pending.decision = Decision::Leave;
                    resume(self.id);
                } else if let Some(request) = e.pending_closes.remove(&self.id) {
                    cancel.extend(request.dialogs.into_values().flatten());
                }
            });
            for callback in cancel {
                callback.cont(0, None);
            }
        }
    }
}

fn continue_close(id: u32) {
    let mut page = None;
    let mut leave = None;
    with_engine(|e| {
        let Some(mut request) = e.pending_closes.remove(&id) else {
            return;
        };
        if !e.select_window(id) || e.window.is_none() {
            return;
        }
        if request.waiting.is_some()
            || matches!(
                request.decision,
                Decision::Prompt(_) | Decision::Saving { .. }
            )
        {
            e.pending_closes.insert(id, request);
            return;
        }
        if matches!(request.decision, Decision::Leave) && !request.dialogs.is_empty() {
            if let Some((browser, callback)) = request.dialogs.pop_first() {
                if let Some(callback) = callback {
                    request.waiting = Some(browser);
                    leave = Some(callback);
                } else {
                    request.approved.insert(browser);
                    resume(id);
                }
            }
        } else if let Some((browser, host)) = e.next_page(&request) {
            request.decision = Decision::Collecting;
            if host.is_ready_to_be_closed() != 0 {
                request.dialogs.insert(browser, None);
                resume(id);
            } else {
                request.waiting = Some(browser);
                page = Some(host);
            }
        } else if !request.dialogs.is_empty() {
            let Some(frame) = e
                .shell
                .as_ref()
                .and_then(|s| s.browser())
                .and_then(|b| b.main_frame())
            else {
                return;
            };
            let token = uuid::Uuid::new_v4().to_string();
            let scope = match request.scope {
                CloseScope::Tab(_) => "tab",
                CloseScope::Tabs { .. } => "tabs",
                CloseScope::Window => "window",
                CloseScope::Application => "app",
            };
            let detail = json!({"request":token,"count":request.dialogs.len(),"scope":scope});
            let script = format!(
                "window.dispatchEvent(new CustomEvent('gesus:confirm-close',{{detail:{detail}}}))"
            );
            request.decision = Decision::Prompt(token);
            frame.execute_java_script(Some(&CefString::from(script.as_str())), None, 0);
        } else {
            match request.scope {
                CloseScope::Tab(tab) => e.remove_tab(tab),
                CloseScope::Tabs { keep, mut targets } => {
                    if e.tab_order.contains(&keep) {
                        targets.retain(|tab| {
                            e.tabs
                                .get(tab)
                                .is_some_and(|t| t.window_id == id && !t.pinned)
                        });
                        e.remove_tabs(&targets);
                    }
                }
                CloseScope::Window => e.prepare_close(false),
                CloseScope::Application => e.prepare_close(true),
            }
            return;
        }
        e.pending_closes.insert(id, request);
    });
    // DoClose can run synchronously.
    if let Some(host) = page {
        host.try_close_browser();
    } else if let Some(callback) = leave {
        callback.cont(1, None);
    }
}

// Defer the next page to avoid recursive CanClose calls.
pub(super) fn page_ready(browser: i32) -> bool {
    let mut handled = false;
    with_engine(|e| {
        for (&id, request) in &mut e.pending_closes {
            if request.waiting == Some(browser) {
                request.waiting = None;
                request.approved.insert(browser);
                resume(id);
                handled = true;
                return;
            }
        }
        if let Some(tab) = e.tabs.values().find(|t| {
            t.overlay.is_some()
                && !e.closing_windows.contains(&t.window_id)
                && t.browser().is_some_and(|b| b.identifier() == browser)
        }) {
            let mut task = RemoveTab::new(tab.id, browser);
            post_task(ThreadId::UI, Some(&mut task));
            handled = true;
        }
    });
    handled
}

wrap_task! {
    struct RemoveTab { id: u32, browser: i32 }
    impl Task {
        fn execute(&self) {
            with_engine(|e| {
                let Some(tab) = e.tabs.get(&self.id) else { return };
                if !e.closing_windows.contains(&tab.window_id)
                    && tab.browser().is_some_and(|b| b.identifier() == self.browser)
                    && e.select_window(tab.window_id)
                {
                    e.remove_tab(self.id);
                }
            });
        }
    }
}

wrap_task! {
    struct ContinueClose { id: u32 }
    impl Task {
        fn execute(&self) {
            continue_close(self.id);
        }
    }
}

pub(super) fn can_close(id: u32) -> bool {
    let mut roots = None;
    with_engine(|e| {
        if !e.select_window(id) || e.window.is_none() {
            return;
        }
        if e.closing_windows.contains(&id) {
            roots = Some(e.root_hosts());
        } else if !e.pending_closes.values().any(PendingClose::is_confirming) {
            e.start_window_close(false);
        }
    });
    roots.is_some_and(|hosts| {
        hosts
            .iter()
            .all(|host| host.is_ready_to_be_closed() != 0 || host.try_close_browser() != 0)
    })
}

wrap_task! {
    pub(super) struct QuitApplication {
        window: Option<u32>,
    }
    impl Task {
        fn execute(&self) {
            with_engine(|e| {
                let id = self.window.unwrap_or(e.focused_window);
                if e.closing
                    || e.closing_windows.contains(&id)
                    || e.pending_closes.values().any(PendingClose::is_confirming)
                    || !e.select_window(id)
                {
                    return;
                }
                e.pending_closes.clear();
                e.close_popup();
                e.start_window_close(true);
            });
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use gesus_core::Edge;

    #[test]
    fn initial_page_uses_client_size_and_visible_docks() {
        let window = Rect {
            x: 157,
            y: 93,
            width: 938,
            height: 664,
        };
        let mut prefs = Preferences::default();
        let area = |prefs: &Preferences| {
            let r = initial_viewport(&window, prefs);
            (r.x, r.y, r.width, r.height)
        };
        assert_eq!(area(&prefs), (0, 86, 938, 578));
        prefs.tabs.edge = Edge::Left;
        prefs.toolbar.edge = Edge::Bottom;
        prefs.sidebar.visible = true;
        prefs.sidebar.edge = Edge::Right;
        prefs.show_bookmarks_bar = true;
        assert_eq!(area(&prefs), (192, 70, 678, 548));
        let narrow = initial_viewport(
            &Rect {
                width: 800,
                ..window
            },
            &prefs,
        );
        assert_eq!((narrow.x, narrow.width), (88, 644));
        prefs.toolbar.visible = false;
        prefs.tabs.edge = Edge::Bottom;
        prefs.sidebar.edge = Edge::Top;
        assert_eq!(area(&prefs), (0, 118, 938, 506));
    }
}
