//! One read per profile, with no data persisted or returned to browser tools.
//! The card portal serves HTML. Mail requires the official Zimbra JS client.
use super::*;
use reqwest::Url;
use std::hash::{DefaultHasher, Hash, Hasher};
const ACCOUNT: &str = "jaccount.sjtu.edu.cn";
const MAIL: &str = "mail.sjtu.edu.cn";

#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum Refresh {
    Timer,
    Preferences,
    All,
    Card,
    Mail,
}
impl Refresh {
    pub(super) fn manual(params: &Json) -> Option<Self> {
        match params.get("service") {
            None if params.is_object() || params.is_null() => Some(Self::All),
            Some(v) if v == "card" => Some(Self::Card),
            Some(v) if v == "mail" => Some(Self::Mail),
            _ => None,
        }
    }

    // None leaves that service to the regular timer, even when already due.
    fn periods(self) -> (Option<u64>, Option<u64>) {
        match self {
            Self::Timer | Self::Preferences => (Some(900), Some(300)),
            Self::All => (Some(5), Some(5)),
            Self::Card => (Some(5), None),
            Self::Mail => (None, Some(5)),
        }
    }
}

#[derive(Default)]
pub(super) struct Services {
    scope: Option<u64>,
    tick: Option<Instant>,
    card: Slot,
    mail: Slot,
    reader: Option<Mailbox>,
}
#[derive(Default)]
struct Slot {
    attempted: Option<Instant>,
    result: Json,
    receive: Option<mpsc::Receiver<Json>>,
}
impl Slot {
    fn due(&self, period: u64) -> bool {
        self.attempted
            .is_none_or(|t| t.elapsed() >= Duration::from_secs(period))
    }
    fn finish(&mut self, mut value: Json) {
        self.receive = None;
        value["updated"] = json!(now());
        self.result = value;
    }
    fn snapshot(&self, busy: bool) -> Json {
        let mut v = self.result.clone();
        if busy {
            v["busy"] = json!(true);
        }
        v
    }
}
fn login_cookie(c: &CampusCookie) -> bool {
    c.valid() && c.domain.trim_start_matches('.') == ACCOUNT
}
// Used only as an in-memory cache discriminator, never for authentication.
fn scope(vault: &CredentialVault) -> Option<u64> {
    let mut hash = DefaultHasher::new();
    let mut found = false;
    for c in vault.cookies.iter().filter(|c| login_cookie(c)) {
        found = true;
        c.key().hash(&mut hash);
        c.value.hash(&mut hash);
    }
    found.then(|| hash.finish())
}

impl Services {
    fn reset(&mut self) {
        *self = Self::default();
    }
    pub(super) fn close_window(&mut self, id: u32) {
        if self.reader.as_ref().is_some_and(|v| v.window == id) {
            self.reader = None;
            self.mail = Slot::default();
        }
    }
}
pub(super) fn enabled_widgets(p: &Preferences) -> (bool, bool) {
    let visible = |id: &str| p.widgets.iter().any(|w| w.enabled && w.id == id);
    (
        p.card_spending && visible("card"),
        p.mail_unread && visible("mail"),
    )
}

impl Engine {
    pub(super) fn services_snapshot(&self) -> Json {
        let mut result = json!({});
        let (card, mail) = enabled_widgets(&self.prefs);
        if (!card && !mail)
            || !self.campus_enabled()
            || self.services.scope != scope(&self.vault)
            || self.fresh_login.is_some()
        {
            return result;
        }
        if card {
            result["card"] = self
                .services
                .card
                .snapshot(self.services.card.receive.is_some());
        }
        if mail {
            result["mail"] = self.services.mail.snapshot(self.services.reader.is_some());
        }
        result
    }
    pub(super) fn poll_services(&mut self, refresh: Refresh) {
        let enabled = self.campus_enabled() && !self.closing && self.fresh_login.is_none();
        let (card, mail) = if enabled {
            enabled_widgets(&self.prefs)
        } else {
            (false, false)
        };
        if !card && !mail {
            if self.services.tick.is_some() {
                self.services.reset();
            }
            return;
        }
        if refresh == Refresh::Timer
            && self
                .services
                .tick
                .is_some_and(|t| t.elapsed() < Duration::from_millis(500))
        {
            return;
        }
        let current = scope(&self.vault);
        if current != self.services.scope {
            self.services.reset();
            self.services.scope = current;
        }
        if refresh == Refresh::Timer || self.services.tick.is_none() {
            self.services.tick = Some(Instant::now());
        }
        if !card {
            self.services.card = Slot::default();
        }
        if !mail {
            self.services.mail = Slot::default();
            self.services.reader = None;
        }
        if current.is_none() {
            if card {
                self.services.card.result =
                    json!({"balance":{"status":"needs_login"},"bill":{"status":"needs_login"}});
            }
            if mail {
                self.services.mail.result = json!({"status":"needs_login"});
            }
            return;
        }
        if self.auth_open
            || self.capture_dirty
            || self.window.is_none()
            || self.closing_windows.contains(&self.current_window)
        {
            return;
        }
        let (card_period, mail_period) = refresh.periods();
        if let Some(period) = card_period.filter(|_| card) {
            let slot = &mut self.services.card;
            if let Some(rx) = &slot.receive {
                match rx.try_recv() {
                    Ok(v) => slot.finish(v),
                    Err(mpsc::TryRecvError::Disconnected) => slot.finish(
                        json!({"balance":{"status":"unavailable"},"bill":{"status":"unavailable"}}),
                    ),
                    Err(mpsc::TryRecvError::Empty) => {}
                }
            } else if slot.due(period) {
                let session = self
                    .vault
                    .cookies
                    .iter()
                    .filter(|c| login_cookie(c))
                    .cloned()
                    .collect::<Vec<_>>();
                let (tx, rx) = mpsc::channel();
                slot.attempted = Some(Instant::now());
                slot.receive = Some(rx);
                std::thread::spawn(move || {
                    let balance = crate::card_sync::read(&session, "balance");
                    let bill = if balance["status"] == "needs_login" {
                        balance.clone()
                    } else {
                        crate::card_sync::read(&session, "bill")
                    };
                    let _ = tx.send(json!({"balance":balance,"bill":bill}));
                });
            }
        }
        if let Some(period) = mail_period.filter(|_| mail) {
            if let Some(mut reader) = self.services.reader.take() {
                if let Some(v) = reader.poll(self) {
                    self.services.mail.finish(v);
                } else {
                    self.services.reader = Some(reader);
                }
            } else if self.services.mail.due(period) {
                self.services.mail.attempted = Some(Instant::now());
                self.services.reader = Mailbox::open(self);
                if self.services.reader.is_none() {
                    self.services.mail.finish(json!({"status":"unavailable"}));
                }
            }
        }
    }
}

// A short-lived off-the-record view avoids reusing a different person's
// mailbox tab or changing its selection. Never add it to the user's tabs.
struct Mailbox {
    view: BrowserView,
    overlay: ContentLayer,
    window: u32,
    started: Instant,
    receive: Option<mpsc::Receiver<Json>>,
}
impl Mailbox {
    fn open(engine: &Engine) -> Option<Self> {
        let mut context =
            request_context_create_context(Some(&RequestContextSettings::default()), None)?;
        if context.is_global() != 0
            || !CefString::from(&context.cache_path())
                .to_string()
                .is_empty()
        {
            return None;
        }
        let manager = context.cookie_manager(None)?;
        for c in engine.vault.cookies.iter().filter(|c| login_cookie(c)) {
            if manager.set_cookie(
                Some(&CefString::from(c.url().as_str())),
                Some(&c.to_cef()),
                None,
            ) == 0
            {
                return None;
            }
        }
        let mut client = MailClient::new();
        let mut delegate = ContentDelegate::new();
        let view = browser_view_create(
            Some(&mut client),
            Some(&CefString::from("https://mail.sjtu.edu.cn/")),
            Some(&BrowserSettings::default()),
            None,
            Some(&mut context),
            Some(&mut delegate),
        )?;
        let overlay = engine.attach_content(&view).ok()?;
        overlay.set_visible(0);
        if let Some(host) = view.browser().and_then(|b| b.host()) {
            host.set_audio_muted(1);
        }
        Some(Self {
            view,
            overlay,
            window: engine.current_window,
            started: Instant::now(),
            receive: None,
        })
    }
    fn poll(&mut self, engine: &mut Engine) -> Option<Json> {
        if self.started.elapsed() > Duration::from_secs(32) {
            return Some(json!({"status":"unavailable"}));
        }
        if let Some(rx) = &self.receive {
            match rx.try_recv() {
                Ok(v) => {
                    self.receive = None;
                    if let Some(status) = mail_result(&v["result"]) {
                        return Some(status);
                    }
                }
                Err(mpsc::TryRecvError::Disconnected) => self.receive = None,
                Err(mpsc::TryRecvError::Empty) => return None,
            }
        }
        let browser = self.view.browser()?;
        let frame = browser.main_frame()?;
        let url = Url::parse(&CefString::from(&frame.url()).to_string()).ok()?;
        if url.host_str() == Some(ACCOUNT)
            && browser.is_loading() == 0
            && self.started.elapsed() > Duration::from_secs(5)
        {
            return Some(json!({"status":"needs_login"}));
        }
        if url.host_str() != Some(MAIL)
            || url.scheme() != "https"
            || url.port().is_some()
            || !matches!(
                url.path(),
                "/" | "/zimbra/" | "/zimbra/mail" | "/zimbra/mail/"
            )
        {
            return None;
        }
        let host = browser.host()?;
        let mut observer = DevObserver::new();
        let registration = host.add_dev_tools_message_observer(Some(&mut observer))?;
        let (tx, rx) = mpsc::channel();
        self.receive = Some(rx);
        let expression = format!("({})()", include_str!("student_sync/mail-sync.js"));
        engine.send_cdp(
            &host,
            "Runtime.evaluate",
            json!({"expression":expression,"returnByValue":true,"silent":true}),
            tx,
            resources::Read::Standard,
            Some(registration),
        );
        None
    }
}
fn mail_result(v: &Json) -> Option<Json> {
    match v["status"].as_str()? {
        "ready" => v["unread"]
            .as_u64()
            .filter(|n| *n < 1_000_000_000)
            .map(|n| json!({"status":"ready","unread":n})),
        "needs_login" | "needs_action" => Some(json!({"status":v["status"]})),
        _ => None,
    }
}
impl Drop for Mailbox {
    fn drop(&mut self) {
        let browser = self.view.browser();
        if self.overlay.is_valid() != 0 {
            self.overlay.set_visible(0);
            self.overlay.destroy();
        }
        if let Some(browser) = browser {
            let mut task = CloseTab::new(browser);
            post_task(ThreadId::UI, Some(&mut task));
        }
    }
}
fn secure_mail_url(raw: &str) -> Option<String> {
    let mut u = Url::parse(raw).ok()?;
    if u.port().is_some()
        || !u.username().is_empty()
        || u.password().is_some()
        || !matches!(u.host_str(), Some(MAIL | ACCOUNT))
    {
        return None;
    }
    if u.scheme() == "http"
        && u.host_str() == Some(MAIL)
        && u.path() == "/zimbra/jaccount/login.jsp"
    {
        u.set_scheme("https").ok()?;
    }
    (u.scheme() == "https").then(|| u.to_string())
}
wrap_client! {
    struct MailClient;
    impl Client {
        fn request_handler(&self) -> Option<RequestHandler> {
            Some(MailNavigation::new())
        }
        fn life_span_handler(&self) -> Option<LifeSpanHandler> {
            Some(MailLife::new())
        }
    }
}
wrap_life_span_handler! {
    struct MailLife;
    impl LifeSpanHandler {
        fn on_before_popup(
            &self,
            _browser: Option<&mut Browser>,
            _frame: Option<&mut Frame>,
            _popup_id: i32,
            _target: Option<&CefString>,
            _name: Option<&CefString>,
            _disposition: WindowOpenDisposition,
            _gesture: i32,
            _features: Option<&PopupFeatures>,
            _info: Option<&mut WindowInfo>,
            _client: Option<&mut Option<Client>>,
            _settings: Option<&mut BrowserSettings>,
            _extra: Option<&mut Option<DictionaryValue>>,
            _access: Option<&mut i32>,
        ) -> i32 {
            1
        }
    }
}
wrap_request_handler! {
    struct MailNavigation;
    impl RequestHandler {
        fn resource_request_handler(
            &self,
            _browser: Option<&mut Browser>,
            _frame: Option<&mut Frame>,
            _request: Option<&mut Request>,
            _navigation: i32,
            _download: i32,
            _initiator: Option<&CefString>,
            _disable: Option<&mut i32>,
        ) -> Option<ResourceRequestHandler> {
            Some(MailResource::new())
        }
    }
}
wrap_resource_request_handler! {
    struct MailResource;
    impl ResourceRequestHandler {
        fn on_before_resource_load(
            &self,
            _browser: Option<&mut Browser>,
            _frame: Option<&mut Frame>,
            request: Option<&mut Request>,
            _callback: Option<&mut Callback>,
        ) -> ReturnValue {
            let Some(req) = request else {
                return ReturnValue::CANCEL;
            };
            let raw = CefString::from(&req.url()).to_string();
            let Some(allowed) = secure_mail_url(&raw) else {
                return ReturnValue::CANCEL;
            };
            if allowed != raw {
                if req.is_read_only() != 0 {
                    return ReturnValue::CANCEL;
                }
                req.set_url(Some(&CefString::from(allowed.as_str())));
            }
            ReturnValue::CONTINUE
        }
        fn on_resource_redirect(
            &self,
            _browser: Option<&mut Browser>,
            _frame: Option<&mut Frame>,
            _request: Option<&mut Request>,
            _response: Option<&mut Response>,
            new_url: Option<&mut CefString>,
        ) {
            if let Some(target) = new_url {
                let raw = target.to_string();
                let allowed = secure_mail_url(&raw).unwrap_or_else(|| "about:blank".into());
                if allowed != raw {
                    target.try_set(&allowed);
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn summary_contains_no_mail_data_except_count() {
        assert_eq!(
            mail_result(&json!({"status":"ready","unread":0,"name":"do not copy"})),
            Some(json!({"status":"ready","unread":0}))
        );
        for n in [json!(-1), json!(1_000_000_000), json!("12"), Json::Null] {
            assert!(mail_result(&json!({"status":"ready","unread":n})).is_none());
        }
    }
    #[test]
    fn background_mail_is_origin_limited() {
        assert_eq!(
            secure_mail_url("http://mail.sjtu.edu.cn/zimbra/jaccount/login.jsp?x=1").unwrap(),
            "https://mail.sjtu.edu.cn/zimbra/jaccount/login.jsp?x=1"
        );
        for url in [
            "http://mail.sjtu.edu.cn/zimbra/",
            "https://mail.sjtu.edu.cn:445/",
            "https://mail.sjtu.edu.cn.example.org/",
            "https://foo@mail.sjtu.edu.cn/",
            "https://www.sjtu.edu.cn/",
        ] {
            assert!(secure_mail_url(url).is_none());
        }
    }
    #[test]
    fn hiding_one_widget_stops_its_reads_only() {
        let mut p = Preferences {
            mail_unread: true,
            card_spending: true,
            ..Default::default()
        };
        assert_eq!(enabled_widgets(&p), (false, false));
        for id in ["card", "mail"] {
            p.widgets.push(gesus_core::Widget {
                id: id.into(),
                width: 1,
                height: 3,
                column: 0,
                split: 0,
                enabled: true,
            });
        }
        assert_eq!(enabled_widgets(&p), (true, true));
        p.widgets.last_mut().unwrap().enabled = false;
        assert_eq!(enabled_widgets(&p), (true, false));
        p.card_spending = false;
        assert_eq!(enabled_widgets(&p), (false, false));
    }
    #[test]
    fn manual_refresh_only_schedules_the_requested_service() {
        for (params, periods) in [
            (json!({}), (Some(5), Some(5))),
            (Json::Null, (Some(5), Some(5))),
            (json!({"service":"card"}), (Some(5), None)),
            (json!({"service":"mail"}), (None, Some(5))),
        ] {
            assert_eq!(Refresh::manual(&params).unwrap().periods(), periods);
        }
        for invalid in [json!("other"), Json::Null, json!(false)] {
            assert!(Refresh::manual(&json!({"service":invalid})).is_none());
        }
        for refresh in [Refresh::Timer, Refresh::Preferences] {
            assert_eq!(refresh.periods(), (Some(900), Some(300)));
        }
    }
    #[test]
    fn slot_throttles_forced_refresh_and_drops_old_results() {
        let mut job = Slot::default();
        assert!(job.due(300));
        job.attempted = Some(Instant::now());
        assert!(!job.due(5));
        job.finish(json!({"status":"ready","unread":3}));
        assert_eq!(job.snapshot(true)["busy"], true);
        job.finish(json!({"status":"needs_login"}));
        assert!(job.snapshot(false)["unread"].is_null());
    }
}
