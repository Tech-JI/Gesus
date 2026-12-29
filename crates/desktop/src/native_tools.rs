use super::*;

impl Engine {
    pub(super) fn extension_permissions(&mut self, params: Json, reply: Reply) {
        // Paths originate only from Chromium's manager, and never leave the
        // native process. Read the small manifests off the browser UI thread.
        let profile = self.bridge.profile.clone();
        let (tx, rx) = mpsc::channel();
        self.extension_command(include_str!("extension-permissions.js"), tx);
        std::thread::spawn(move || {
            let response = rx.recv_timeout(Duration::from_secs(16)).unwrap_or_default();
            let result = extension_permissions::check(&profile, &response["result"], &params)
                .unwrap_or_else(
                    |_| json!({"error":"扩展权限检查暂不可用 / Extension permissions unavailable"}),
                );
            let _ = reply.send(result);
        });
    }

    pub(super) fn list_extensions(&mut self, reply: Reply) {
        let expression = r#"new Promise(resolve => chrome.developerPrivate.getExtensionsInfo(
            {includeDisabled: false, includeTerminated: false},
            items => resolve(items.filter(x => x.state === 'ENABLED' && x.type === 'EXTENSION')
                .map(({id, name}) => ({id, name})))
        ))"#;
        self.extension_command(expression, reply);
    }

    pub(super) fn extension_command(&mut self, expression: &str, reply: Reply) {
        let host = self
            .extensions_view
            .as_ref()
            .and_then(|view| view.browser())
            .filter(|b| {
                b.main_frame().is_some_and(|frame| {
                    gesus_core::is_extensions_url(&CefString::from(&frame.url()).to_string())
                })
            })
            .and_then(|b| b.host());
        let Some(host) = host else {
            let _ = reply.send(json!({"error":"扩展管理器尚未就绪"}));
            return;
        };
        let Some(observer) = host.add_dev_tools_message_observer(Some(&mut DevObserver::new()))
        else {
            let _ = reply.send(json!({"error":"扩展列表暂时不可用"}));
            return;
        };
        self.send_cdp(
            &host,
            "Runtime.evaluate",
            json!({
                "expression": expression, "returnByValue": true, "awaitPromise": true
            }),
            reply,
            resources::Read::Standard,
            Some(observer),
        );
    }

    pub(super) fn open_extensions(&mut self, id: &str) -> Result<u32, String> {
        let mut url = "chrome://extensions/".to_owned();
        if !id.is_empty() {
            if id.len() != 32 || !id.bytes().all(|b| (b'a'..=b'p').contains(&b)) {
                return Err("扩展 ID 无效".into());
            }
            url.push_str("?id=");
            url.push_str(id);
        }
        let tab = self.create_tab(&url)?;
        if self.tabs[&tab].url != url {
            self.load(tab, &url)?;
        }
        Ok(tab)
    }

    pub(super) fn page_browser(&self, id: u32) -> Option<Browser> {
        let tab = self.tabs.get(&id)?;
        if tab.url.starts_with("gc://") {
            self.shell.as_ref()?.browser()
        } else {
            tab.browser()
        }
    }
    pub(super) fn open_chrome_window(&mut self, url: &str) -> Result<(), String> {
        if let Some(browser) = self.native_windows.values().find(|b| {
            b.main_frame()
                .is_some_and(|f| gesus_core::allowed_url(&CefString::from(&f.url()).to_string()))
        }) {
            if let Some(frame) = browser.main_frame() {
                frame.load_url(Some(&CefString::from(url)));
            }
            if let Some(host) = browser.host() {
                host.set_focus(1);
            }
            return Ok(());
        }
        let info = WindowInfo {
            window_name: CefString::from("Gesus"),
            runtime_style: RuntimeStyle::CHROME,
            bounds: Rect {
                x: 80,
                y: 60,
                width: 1120,
                height: 820,
            },
            ..Default::default()
        };
        #[cfg(target_os = "windows")]
        let info = info.set_as_popup(Default::default(), "Gesus");
        let mut client = NativeClient::new();
        if browser_host_create_browser(
            Some(&info),
            Some(&mut client),
            Some(&CefString::from(url)),
            Some(&BrowserSettings::default()),
            None,
            None,
        ) == 0
        {
            return Err("无法打开 Chromium 窗口".into());
        }
        Ok(())
    }
}
wrap_client! {pub(super) struct NativeClient;impl Client{
 fn request_handler(&self)->Option<RequestHandler>{Some(navigation::Navigation::new())}
 fn life_span_handler(&self)->Option<LifeSpanHandler>{Some(NativeLife::new())}
 fn load_handler(&self)->Option<LoadHandler>{Some(NativeLoading::new())}
 fn dialog_handler(&self)->Option<DialogHandler>{Some(FileDialogs::new())}
}}
// For an approved local CRX, pass the reviewed directory to Load unpacked.
// Other requests keep the system chooser except in isolated debug tests.
wrap_dialog_handler! {pub(super) struct FileDialogs;impl DialogHandler{
 fn on_file_dialog(&self,browser:Option<&mut Browser>,mode:FileDialogMode,_title:Option<&CefString>,_default_path:Option<&CefString>,_filters:Option<&mut CefStringList>,_extensions:Option<&mut CefStringList>,_descriptions:Option<&mut CefStringList>,callback:Option<&mut FileDialogCallback>)->i32{
  if let (Some(browser), Some(callback)) = (browser, callback.as_ref()) {
    if let Some(dir) = crx::selected_folder(browser, mode) {
      let mut paths = CefStringList::new();
      paths.append(&dir.to_string_lossy());
      callback.cont(Some(&mut paths));
      return 1;
    }
  }
  if !cfg!(debug_assertions)||!std::env::var_os("GESUS_PROFILE").or_else(||std::env::var_os("GC_BROWSER_PROFILE")).is_some_and(|p|std::path::Path::new(&p).starts_with(std::env::temp_dir())){return 0}
  let variable=if mode==FileDialogMode::OPEN_FOLDER||mode==FileDialogMode::OPEN {"GC_EXTENSION_TEST_DIRECTORY"}else if mode==FileDialogMode::SAVE{"GC_PRINT_TEST_PATH"}else{return 0};
  if let (Some(path),Some(callback))=(std::env::var_os(variable),callback){let target=std::path::Path::new(&path);if !target.starts_with(std::env::temp_dir())||(mode==FileDialogMode::SAVE&&target.exists()){return 0;}let mut paths=CefStringList::new();paths.append(&path.to_string_lossy());callback.cont(Some(&mut paths));return 1;}0
 }
}}
wrap_life_span_handler! {pub(super) struct NativeLife;impl LifeSpanHandler{
 fn on_before_popup(&self,browser:Option<&mut Browser>,_frame:Option<&mut Frame>,_popup_id:i32,target:Option<&CefString>,_name:Option<&CefString>,_disposition:WindowOpenDisposition,_gesture:i32,_features:Option<&PopupFeatures>,_info:Option<&mut WindowInfo>,_client:Option<&mut Option<Client>>,_settings:Option<&mut BrowserSettings>,_extra:Option<&mut Option<DictionaryValue>>,_access:Option<&mut i32>)->i32{navigation::chrome_popup(browser,target,_disposition)}

 fn on_after_created(&self,browser:Option<&mut Browser>){BROWSER_COUNT.fetch_add(1,std::sync::atomic::Ordering::SeqCst);if let Some(browser)=browser{with_engine(|e|{e.native_windows.insert(browser.identifier(),browser.clone());});}}
 fn on_before_close(&self,browser:Option<&mut Browser>){if let Some(browser)=browser{with_engine(|e|{e.native_windows.remove(&browser.identifier());});}
 if BROWSER_COUNT.fetch_sub(1,std::sync::atomic::Ordering::SeqCst)==1{let mut closing=false;with_engine(|e|closing=e.closing);if closing{quit_message_loop();}}}
}}
wrap_load_handler! {struct NativeLoading;impl LoadHandler{
 fn on_loading_state_change(&self,browser:Option<&mut Browser>,loading:i32,_back:i32,_forward:i32){if loading==0{if let Some(url)=browser.and_then(|b|b.main_frame()).map(|f|CefString::from(&f.url()).to_string()){if reqwest::Url::parse(&url).ok().and_then(|u|u.host_str().map(str::to_owned)).is_some_and(|h|campus_domain(&h)){with_engine(|e|{e.capture_dirty=true;e.canvas.attempted=None;});}}}}
}}

// CEF's fill layout otherwise paints Chrome at the window origin for a frame,
// even if a later task restores the child bounds for input. Correct it during
// layout, before compositing. Avoid re-entering Engine while CEF owns the view.
pub(super) fn fit_manager(view: &View, target: &Rect) {
    let current = view.bounds();
    if (current.x, current.y, current.width, current.height)
        != (target.x, target.y, target.width, target.height)
    {
        view.set_bounds(Some(target));
    }
}
wrap_browser_view_delegate! {pub(super) struct ExtensionsDelegate{viewport:Viewport}impl ViewDelegate{
 fn on_layout_changed(&self,view:Option<&mut View>,_bounds:Option<&Rect>){
    if let Some(view)=view {fit_manager(view,&self.viewport.borrow());}
 }
}impl BrowserViewDelegate{
 fn browser_runtime_style(&self)->RuntimeStyle{RuntimeStyle::CHROME}
 fn chrome_toolbar_type(&self,_view:Option<&mut BrowserView>)->ChromeToolbarType{ChromeToolbarType::NONE}
 fn delegate_for_popup_browser_view(&self,_source:Option<&mut BrowserView>,_settings:Option<&BrowserSettings>,_client:Option<&mut Client>,is_devtools:i32)->Option<BrowserViewDelegate>{if is_devtools!=0{None}else{Some(ContentDelegate::new())}}
 fn on_popup_browser_view_created(&self,source:Option<&mut BrowserView>,popup:Option<&mut BrowserView>,is_devtools:i32)->i32{ContentDelegate::new().on_popup_browser_view_created(source,popup,is_devtools)}
}}
