use super::*;
use crate::campus_http::FetchEvent;

impl Engine {
    pub(super) fn campus_enabled(&self) -> bool {
        !self.bridge.private && self.prefs.campus_consent == Some(true)
    }

    pub(super) fn manager(&self) -> Option<CookieManager> {
        if !self.campus_enabled() {
            return None;
        }
        cookie_manager_get_global_manager(None)
    }

    pub(super) fn restore_campus_cookies(&mut self) {
        let expired = self.vault.duplicate_login_cookies();
        self.apply_canvas_cookies(&expired);
        self.import_cookies(&self.vault.cookies);
        self.capture_cookies();
    }

    fn import_cookies(&self, cookies: &[CampusCookie]) {
        if let Some(manager) = self.manager() {
            for c in cookies {
                let cookie = c.to_cef();
                manager.set_cookie(
                    Some(&CefString::from(c.url().as_str())),
                    Some(&cookie),
                    None,
                );
            }
            manager.flush_store(None);
        }
    }

    fn capture_cookies(&mut self) {
        if self.capture.is_some() {
            return;
        }
        let manager = if self.fresh_login.is_some() {
            let Some(view) = self
                .auxiliary
                .last()
                .filter(|v| v.page == LoginPage::Checking)
            else {
                return;
            };
            view.view
                .browser()
                .and_then(|b| b.host())
                .and_then(|h| h.request_context())
                .filter(|ctx| ctx.is_global() == 0)
                .and_then(|ctx| ctx.cookie_manager(None))
        } else {
            self.manager()
        };
        if let Some(manager) = manager {
            let (tx, rx) = mpsc::channel();
            self.capture = Some(rx);
            self.capture_generation = self.vault.revision;
            self.capture_at = Instant::now();
            self.capture_dirty = false;
            let batch = std::sync::Arc::new(CredentialBatch {
                reply: std::sync::Mutex::new(Some(tx)),
                cookies: std::sync::Mutex::new(vec![]),
            });
            let mut visitor = CredentialVisitor::new(batch);
            manager.visit_all_cookies(Some(&mut visitor));
            manager.flush_store(None);
        }
    }

    fn active_login(&self) -> Option<CampusLogin> {
        self.tabs
            .get(&self.active)
            .and_then(|t| campus_login(&t.url))
    }

    pub(super) fn auth_meta(&self) -> Json {
        if !self.campus_enabled() {
            return json!({"status":"signed_out","name":"jAccount","login_open":false,"cookie_count":0,"saved_at":null});
        }
        let count = self.vault.cookies.iter().filter(|c| c.valid()).count();
        let page = self.auxiliary.last().map(|view| view.page);
        let login = self.active_login();
        let status = if page == Some(LoginPage::Failed)
            || (!self.auth_open && login == Some(CampusLogin::Callback))
        {
            "needs_login"
        } else if self.auth_open {
            "signing_in"
        } else if self.canvas.status == "syncing" {
            "checking"
        } else if self.canvas.status == "ready" && self.vault.has_canvas_cookies() {
            "connected"
        } else if self.canvas.status == "needs_login" {
            "needs_login"
        } else if self.canvas.status == "offline" {
            "offline"
        } else if self.vault.has_canvas_cookies() && login.is_none() {
            "saved"
        } else {
            "signed_out"
        };
        json!({
            "status": status,
            "name": self.canvas.source["name"].as_str().unwrap_or("jAccount"),
            "login_open": self.auth_open && self.auth_window == self.current_window,
            "login_page": match page {
                Some(LoginPage::Failed) => "failed",
                Some(LoginPage::Checking) => "checking",
                _ => "waiting",
            },
            "revision": self.vault.revision,
            "cookie_count": count,
            "saved_at": self.vault.saved_at
        })
    }

    pub(super) fn start_auxiliary(&mut self, fresh: bool) -> Result<(), String> {
        if self.closing || self.closing_windows.contains(&self.current_window) {
            return Err("窗口正在关闭".into());
        }
        if self.auth_open {
            self.close_auxiliary();
        }
        self.canvas.cancel_sync();
        self.login_requested = None;
        let mut context = if fresh {
            Some(
                request_context_create_context(Some(&RequestContextSettings::default()), None)
                    .ok_or("无法创建新的登录会话")?,
            )
        } else {
            None
        };
        let mut client = BrowserClient::new();
        let mut delegate = ContentDelegate::new();
        let view = browser_view_create(
            Some(&mut client),
            Some(&CefString::from(canvas::login_url().as_str())),
            Some(&BrowserSettings::default()),
            None,
            context.as_mut(),
            Some(&mut delegate),
        )
        .ok_or("登录页面尚未就绪")?;
        let overlay = self.attach_content(&view)?;
        if self.auth_window != self.current_window {
            self.auth_bounds = Rect::default();
        }
        self.auth_window = self.current_window;
        self.auxiliary.push(AuxiliaryView {
            window_id: self.current_window,
            view,
            overlay,
            page: LoginPage::Waiting,
        });
        self.capture = None;
        self.fresh_login = fresh.then(Vec::new);
        self.auth_open = true;
        self.visibility();
        Ok(())
    }

    pub(super) fn login_navigation(&mut self, id: i32) {
        if !self.campus_enabled() || (self.auth_open && self.login_browser_id() != Some(id)) {
            return;
        }
        // A reply from the previous session can include Set-Cookie.
        self.canvas.cancel_sync();
        self.canvas.attempted = Some(Instant::now());
        self.login_requested = None;
        self.login_page_loaded(id, LoginPage::Waiting);
    }

    fn login_browser_id(&self) -> Option<i32> {
        self.auxiliary
            .last()?
            .view
            .browser()
            .map(|b| b.identifier())
    }

    pub(super) fn login_response(&mut self, id: i32, address: &str, status: i32) {
        if self.login_browser_id() != Some(id) {
            return;
        }
        let page = LoginPage::loaded(address, status);
        self.login_page_loaded(id, page);
        if page == LoginPage::Failed && canvas::is_callback(address) {
            self.retry_login();
        }
    }

    fn retry_login(&self) {
        if self.fresh_login.is_none() {
            if let Some(id) = self.login_browser_id() {
                let mut task = RetryLogin::new(id);
                post_task(ThreadId::UI, Some(&mut task));
            }
        }
    }

    pub(super) fn login_page_loaded(&mut self, id: i32, page: LoginPage) {
        let Some(view) = self
            .auxiliary
            .last_mut()
            .filter(|v| v.view.browser().is_some_and(|b| b.identifier() == id))
        else {
            return;
        };
        view.page = page;
        if page == LoginPage::Checking {
            self.capture_dirty = true;
            self.canvas.attempted = None;
        }
        self.update_login_window();
    }

    fn update_login_window(&mut self) {
        let current = self.current_window;
        if self.select_window(self.auth_window) {
            self.visibility();
            self.select_window(current);
        }
    }

    pub(super) fn close_auxiliary(&mut self) {
        if self.fresh_login.take().is_some() {
            self.capture = None;
            self.canvas.cancel_sync();
        }
        for item in self.auxiliary.drain(..) {
            let browser = item.view.browser();
            if item.overlay.is_valid() != 0 {
                item.overlay.set_visible(0);
                item.overlay.destroy();
            }
            if let Some(browser) = browser {
                let mut task = CloseTab::new(browser);
                post_task(ThreadId::UI, Some(&mut task));
            }
        }
        if self.auth_open {
            self.capture_dirty = true;
        }
        self.auth_open = false;
        self.login_requested = None;
        self.update_login_window();
    }

    pub(super) fn start_canvas(&mut self, reply: Option<Reply>, params: Json) {
        let interactive = params["interactive"].as_bool().unwrap_or(false);
        let active_login = self.active_login();
        if interactive && self.auth_open && self.auth_window != self.current_window {
            if let Some(reply) = reply {
                let _ = reply.send(json!({"error": if self.prefs.language == "en-US" {
                    "Sign-in is open in another window"
                } else { "请在已打开的登录窗口中完成验证" }}));
            }
            return;
        }
        if interactive && !self.auth_open {
            let fresh = params["fresh"] == true || active_login == Some(CampusLogin::Callback);
            if !fresh && active_login == Some(CampusLogin::JAccount) {
                if let Some(reply) = reply {
                    let _ = reply.send(json!({"login_in_tab":true}));
                }
                return;
            }
            if fresh || !self.vault.has_canvas_cookies() || self.canvas.status == "needs_login" {
                let opened = self.start_auxiliary(fresh);
                if let Some(reply) = reply {
                    let _ = reply.send(match opened {
                        Ok(()) => json!({"ok":true, "login_open":true}),
                        Err(error) => json!({"error":error}),
                    });
                }
                return;
            }
            self.login_requested = Some(self.current_window);
        }
        if self
            .auxiliary
            .last()
            .is_some_and(|v| v.page != LoginPage::Checking)
            || (!interactive && !self.auth_open && active_login.is_some())
        {
            self.canvas.attempted = Some(Instant::now());
            if let Some(reply) = reply {
                let _ = reply.send(json!({"login_open": self.auth_open}));
            }
            return;
        }
        let cookies = self.fresh_login.as_deref().unwrap_or(&self.vault.cookies);
        if !cookies.iter().any(CampusCookie::for_canvas) {
            if let Some(view) = self.auxiliary.last_mut() {
                view.page = LoginPage::Failed;
                self.update_login_window();
                self.retry_login();
            }
            self.canvas.attempted = Some(Instant::now());
            if let Some(reply) = reply {
                let _ = reply.send(json!({"ok":false,"login_required":true}));
            }
            return;
        }
        if self.canvas.receiver.is_none() {
            self.canvas_generation = self.vault.revision;
            if self.fresh_login.is_some() {
                self.canvas.verify_login(cookies.to_vec());
            } else {
                self.canvas.start_http(cookies.to_vec(), params);
            }
        }
        if let Some(reply) = reply {
            let _ = reply.send(json!({"ok":true,"syncing":true}));
        }
    }

    fn apply_canvas_cookies(&mut self, cookies: &[CampusCookie]) {
        if cookies.is_empty() {
            return;
        }
        if let Err(message) = self.vault.merge(cookies) {
            self.canvas.message = message;
        }
        self.canvas_generation = self.vault.revision;
        self.import_cookies(cookies);
    }

    // A source can be normalized by more than one window. Every published
    // result, including removal, has its own version independent of the source.
    pub(super) fn publish_canvas(&mut self, updated_at: u64) {
        self.campus_revision += 1;
        if self.canvas.data.is_null() {
            if let Some(campus) = self.campus.as_object_mut() {
                campus.remove("canvas");
            }
        } else {
            self.campus["canvas"] = json!({"data":self.canvas.data,"updated_at":updated_at});
        }
    }

    fn canvas_event(&mut self, event: FetchEvent) {
        if self.canvas_generation != self.vault.revision {
            self.canvas_generation = self.vault.revision;
            self.canvas.retry_with_cookies(&self.vault.cookies);
            return;
        }
        match event {
            FetchEvent::Authenticated {
                user_id,
                name,
                cookies,
            } => {
                if let Some(mut verified) = self.fresh_login.take() {
                    self.capture = None;
                    self.capture_dirty = true;
                    verified.extend(cookies);
                    self.apply_canvas_cookies(&verified);
                } else {
                    self.apply_canvas_cookies(&cookies);
                }
                // A portal can change the account behind an unchanged cookie.
                // Invalidate other dashboard reads without restarting this
                // already authenticated Canvas request.
                if self.canvas.source["user_id"]
                    .as_str()
                    .is_some_and(|previous| previous != user_id)
                {
                    self.vault.revision += 1;
                    self.canvas_generation = self.vault.revision;
                    // Card and mail otherwise reuse slots keyed by the login cookies.
                    self.services = Default::default();
                }
                self.canvas.authenticated(&user_id, name);
                if self.canvas.data.is_null() {
                    self.publish_canvas(self.canvas.revision);
                }
                self.login_requested = None;
                if self.auth_open {
                    self.close_auxiliary();
                    let current = self.current_window;
                    if self.select_window(self.auth_window) {
                        if self.active_login() == Some(CampusLogin::Callback) {
                            let _ = self.load(self.active, "https://oc.sjtu.edu.cn/");
                        }
                        self.select_window(current);
                    }
                }
            }
            FetchEvent::Finished { value, cookies } => {
                // A failed check in a temporary context leaves the active account intact.
                if self.fresh_login.is_some() {
                    self.canvas.cancel_sync();
                    if let Some(id) = self.login_browser_id() {
                        self.login_page_loaded(id, LoginPage::Failed);
                    }
                    return;
                }
                if value["result"]["status"] == "ready" {
                    self.apply_canvas_cookies(&cookies);
                }
                self.canvas.finish(value);
                self.publish_canvas(self.canvas.revision);
                let requested = self.login_requested.take();
                if self.auth_open {
                    if let Some(view) = self.auxiliary.last_mut() {
                        view.page = LoginPage::Failed;
                    }
                    self.update_login_window();
                    if self.canvas.status == "needs_login" {
                        self.retry_login();
                    }
                } else if let Some(owner) = requested {
                    let current = self.current_window;
                    if self.canvas.status == "needs_login" && self.select_window(owner) {
                        let _ = self.start_auxiliary(false);
                        self.select_window(current);
                    }
                }
            }
        }
    }

    pub(super) fn poll_canvas(&mut self) {
        if let Some(cookies) = self.capture.as_ref().and_then(|r| r.try_recv().ok()) {
            self.capture = None;
            if let Some(pending) = &mut self.fresh_login {
                *pending = cookies;
            } else if self.capture_generation != self.vault.revision {
                self.capture_dirty = true;
            } else {
                match self.vault.replace(cookies) {
                    Ok(true) => self.canvas.attempted = None,
                    Ok(false) => {}
                    Err(message) => self.canvas.message = message,
                }
            }
        }
        let reading_form = self
            .auxiliary
            .last()
            .is_some_and(|v| v.page != LoginPage::Checking);
        if !reading_form
            && (self.capture_dirty || self.capture_at.elapsed() > Duration::from_secs(20))
        {
            self.capture_cookies();
        }
        if let Some(event) = self.canvas.receiver.as_ref().map(|rx| rx.try_recv()) {
            match event {
                Ok(event) => self.canvas_event(event),
                Err(mpsc::TryRecvError::Empty) => {}
                Err(mpsc::TryRecvError::Disconnected) => self.canvas_event(FetchEvent::Finished {
                    value: json!({"result":{"status":"offline"}}),
                    cookies: vec![],
                }),
            }
        }
        if !reading_form
            && (self.prefs.canvas_auto_sync || self.auth_open || self.login_requested.is_some())
            && self.capture.is_none()
            && !self.capture_dirty
            && self.canvas.due()
        {
            self.start_canvas(None, json!({}));
        }
    }
}

struct CredentialBatch {
    reply: std::sync::Mutex<Option<mpsc::Sender<Vec<CampusCookie>>>>,
    cookies: std::sync::Mutex<Vec<CampusCookie>>,
}

impl Drop for CredentialBatch {
    fn drop(&mut self) {
        if let Some(reply) = self.reply.lock().unwrap().take() {
            let _ = reply.send(std::mem::take(&mut *self.cookies.lock().unwrap()));
        }
    }
}

wrap_cookie_visitor! {
    struct CredentialVisitor {
        batch: std::sync::Arc<CredentialBatch>,
    }
    impl CookieVisitor {
        fn visit(
            &self,
            cookie: Option<&Cookie>,
            _count: i32,
            _total: i32,
            _delete: Option<&mut i32>,
        ) -> i32 {
            if let Some(cookie) = cookie {
                let c = CampusCookie::from_cef(cookie);
                if c.valid() {
                    self.batch.cookies.lock().unwrap().push(c);
                }
            }
            1
        }
    }
}

wrap_task! {
    struct RetryLogin { browser_id: i32 }
    impl Task {
        fn execute(&self) {
            with_engine(|e| {
                if e.login_browser_id() != Some(self.browser_id)
                    || !e.auxiliary.last().is_some_and(|v| v.page == LoginPage::Failed)
                {
                    return;
                }
                let current = e.current_window;
                if e.select_window(e.auth_window) {
                    let _ = e.start_auxiliary(true);
                    e.select_window(current);
                }
            });
        }
    }
}
