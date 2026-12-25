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
            bounds: Viewport::new(RefCell::new(Rect {
                x: 0,
                y: 86,
                width: 1100,
                height: 700,
            })),
            tab_bar: Rect::default(),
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
        self.tab_rects = next.tab_rects;
        self.popup = next.popup;
        self.find_result = next.find_result;
        self.overlay = next.overlay;
        true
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
    // A drop is initiated in the source shell. The other shell would otherwise
    // keep displaying the previous tab order until its next background poll.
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
            self.persist();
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
        self.persist();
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
    pub(super) fn close_current_window(&mut self) -> bool {
        if self.closing_windows.insert(self.current_window) {
            self.persist();
            self.save_downloads();
            self.close_popup();
            if self.auth_window == self.current_window || self.other_windows.is_empty() {
                self.close_auxiliary();
            }
        }
        if self.close_watchers.insert(self.current_window) {
            let mut task = WaitForClose::new(self.current_window);
            post_delayed_task(ThreadId::UI, Some(&mut task), 40);
        }
        // Views must remain attached until Chromium has finished its unload
        // handshake. Destroying the widget first causes a delayed CloseHostWindow
        // to dereference an already-removed widget while another window runs.
        let mut ready = true;
        let mut seen = std::collections::BTreeSet::new();
        for browser in self
            .tabs
            .values()
            .filter(|t| t.window_id == self.current_window)
            .filter_map(Tab::browser)
            .filter(|b| {
                b.host()
                    .is_some_and(|h| h.runtime_style() != RuntimeStyle::CHROME)
            })
        {
            if seen.insert(browser.identifier()) {
                if let Some(host) = browser.host() {
                    if host.try_close_browser() == 0 {
                        ready = false;
                    }
                }
            }
        }
        if !ready {
            return false;
        }
        self.closing_roots.insert(self.current_window);
        if self.bridge.private {
            return true;
        }
        for view in [&self.shell, &self.extensions_view].into_iter().flatten() {
            if let Some(browser) = view.browser() {
                if seen.insert(browser.identifier()) {
                    if let Some(host) = browser.host() {
                        if host.try_close_browser() == 0 {
                            ready = false;
                        }
                    }
                }
            }
        }
        ready
    }
    pub(super) fn window_destroyed(&mut self, id: u32) {
        if !self.select_window(id) {
            return;
        }
        self.tabs.retain(|_, tab| tab.window_id != id);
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
            for browser in self.native_windows.values() {
                if let Some(host) = browser.host() {
                    host.close_browser(1);
                }
            }
            self.bridge
                .stop
                .store(true, std::sync::atomic::Ordering::Relaxed);
        }
    }
}

wrap_task! {pub(super) struct CreateWindow{id:u32,url:Option<String>,transfer:Option<u32>,position:Option<Rect>}impl Task{
 fn execute(&self){
  let mut url=String::new();let mut context=None;let mut viewport=None;let mut private=false;
  with_engine(|e|{if e.select_window(self.id){url=format!("{}?window={}",e.bridge.shell_url,self.id);context=e.ui_context.clone();private=e.bridge.private;viewport=Some(e.bounds.clone());}});
  let Some(viewport)=viewport else {return;};
  let mut client=BrowserClient::new();let mut delegate=ContentDelegate::new();
  let shell=browser_view_create(Some(&mut client),Some(&CefString::from(url.as_str())),Some(&BrowserSettings::default()),None,context.as_mut(),Some(&mut delegate));
  // Chrome must be attached before the Alloy shell claims this widget's theme.
  // Load the manager directly, without a restorable about:blank navigation.
  let mut extension_client=BrowserClient::new();let mut extension_delegate=native_tools::ExtensionsDelegate::new(viewport);
  let extensions=if private {None} else {browser_view_create(Some(&mut extension_client),Some(&CefString::from("chrome://extensions/")),Some(&BrowserSettings::default()),None,None,Some(&mut extension_delegate))};
  with_engine(|e|{e.select_window(self.id);e.shell=shell;e.extensions_view=extensions;});
  let mut delegate=WindowHandler::new(self.id, private);let window=window_create_top_level(Some(&mut delegate));
  if let (Some(window),Some(position))=(&window,&self.position){let area=display_get_matching_bounds(Some(position),0).map(|d|d.work_area()).unwrap_or(position.clone());let mut bounds=position.clone();bounds.width=bounds.width.min(area.width);bounds.height=bounds.height.min(area.height);bounds.x=bounds.x.clamp(area.x,area.x+(area.width-bounds.width).max(0));bounds.y=bounds.y.clamp(area.y,area.y+(area.height-bounds.height).max(0));window.set_bounds(Some(&bounds));}
  with_engine(|e|{e.select_window(self.id);if let Some(tab)=self.transfer{if let Err(error)=e.move_tab(tab,self.id,None){eprintln!("Tab transfer: {error}");let _=e.create_tab("gc://home");}}else{let _=e.create_tab(self.url.as_deref().unwrap_or("gc://home"));}e.visibility();});
 }
}}
wrap_task! {pub(super) struct RepairBounds{id:u32}impl Task{fn execute(&self){with_engine(|e|{if e.select_window(self.id){e.visibility();}});}}}

wrap_task! {struct WaitForClose{id:u32}impl Task{
 fn execute(&self){
  let mut window=None;let mut again=false;
  with_engine(|e|{if !e.select_window(self.id)||e.window.is_none(){e.close_watchers.remove(&self.id);return;}
   again=true;
   let tabs_ready=e.tabs.values().filter(|t|t.window_id==self.id).filter_map(Tab::browser).filter(|b|b.host().is_some_and(|h|h.runtime_style()!=RuntimeStyle::CHROME)).all(|b|b.host().is_none_or(|h|h.is_ready_to_be_closed()!=0));
   let roots_ready=!e.closing_roots.contains(&self.id)||[&e.extensions_view,&e.shell].into_iter().flatten().filter_map(|v|v.browser()).all(|b|b.host().is_none_or(|h|h.is_ready_to_be_closed()!=0));
   if tabs_ready&&roots_ready{window=e.window.clone();}
  });
  if let Some(window)=window{window.close();}
  if again{let mut task=WaitForClose::new(self.id);post_delayed_task(ThreadId::UI,Some(&mut task),80);}
 }
}}
