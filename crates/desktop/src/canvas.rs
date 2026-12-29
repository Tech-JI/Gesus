use serde_json::{json, Value};
use std::{
    fs,
    path::PathBuf,
    sync::mpsc,
    time::{Duration, Instant},
};

pub struct CanvasAdapter {
    pub source: Value,
    pub data: Value,
    pub status: String,
    pub message: String,
    pub revision: u64,
    pub receiver: Option<mpsc::Receiver<crate::campus_http::FetchEvent>>,
    pub attempted: Option<Instant>,
    retry: Option<Value>,
    path: PathBuf,
}
pub fn origin() -> String {
    if cfg!(debug_assertions) {
        if let Ok(value) = std::env::var("GC_CANVAS_TEST_ORIGIN") {
            if value.starts_with("http://127.0.0.1:") && reqwest::Url::parse(&value).is_ok() {
                return value;
            }
        }
    }
    "https://oc.sjtu.edu.cn".into()
}
pub fn login_url() -> String {
    let origin = origin();
    if origin == "https://oc.sjtu.edu.cn" {
        format!("{origin}/login/openid_connect")
    } else {
        format!("{origin}/")
    }
}

pub fn is_callback(address: &str) -> bool {
    reqwest::Url::parse(address).is_ok_and(|url| {
        url.path().trim_end_matches('/') == "/login/oauth2/callback"
            && url.origin().ascii_serialization() == origin()
    })
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum LoginPage {
    Waiting,
    Checking,
    Failed,
}

impl LoginPage {
    pub fn loaded(address: &str, status: i32) -> Self {
        if status >= 400 {
            return Self::Failed;
        }
        if !(200..300).contains(&status) {
            return Self::Waiting;
        }
        let Ok(url) = reqwest::Url::parse(address) else {
            return Self::Waiting;
        };
        if url.origin().ascii_serialization() != origin() {
            return Self::Waiting;
        }
        match url.path().trim_end_matches('/') {
            "/login/oauth2/callback" => Self::Failed,
            path if path == "/login" || path.starts_with("/login/") => Self::Waiting,
            _ if address == login_url() => Self::Waiting,
            _ => Self::Checking,
        }
    }
}

impl CanvasAdapter {
    pub fn load(profile: &std::path::Path, enabled: bool) -> Self {
        let path = profile.join("canvas-cache.json");
        let saved: Value = enabled
            .then(|| fs::read(&path).ok())
            .flatten()
            .and_then(|v| serde_json::from_slice(&v).ok())
            .unwrap_or(json!({}));
        Self {
            source: saved["source"].clone(),
            data: saved["data"].clone(),
            status: if saved["data"].is_null() {
                "not_connected"
            } else {
                "cached"
            }
            .into(),
            message: String::new(),
            revision: 1,
            receiver: None,
            attempted: None,
            retry: None,
            path,
        }
    }
    pub fn reload(&mut self, profile: &std::path::Path, enabled: bool) {
        // A worker may still be normalizing the previous consent period.
        let revision = self.revision + 1;
        *self = Self::load(profile, enabled);
        self.revision = revision;
    }
    pub fn meta(&self) -> Value {
        json!({"status":self.status,"message":self.message,"revision":self.revision,"subscribed":self.source["feed_url"].is_string(),"ics_updated_at":self.source["ics_updated_at"],"api_updated_at":self.source["api_updated_at"],"warnings":self.source["warnings"],"range":self.source["range"]})
    }
    pub fn public_source(&self) -> Value {
        let mut source = self.source.clone();
        if let Some(object) = source.as_object_mut() {
            object.remove("feed_url");
        }
        json!({"revision":self.revision,"source":source})
    }
    pub fn save(&self) -> Result<(), String> {
        let temporary = self.path.with_extension("json.tmp");
        let bytes = serde_json::to_vec(&json!({"source":self.source,"data":self.data}))
            .map_err(|_| "无法编码 Canvas 缓存")?;
        #[cfg(unix)]
        {
            use std::io::Write;
            use std::os::unix::fs::OpenOptionsExt;
            let mut file = fs::OpenOptions::new()
                .create(true)
                .truncate(true)
                .write(true)
                .mode(0o600)
                .open(&temporary)
                .map_err(|_| "无法写入 Canvas 缓存")?;
            file.write_all(&bytes).map_err(|_| "无法写入 Canvas 缓存")?;
        }
        #[cfg(not(unix))]
        fs::write(&temporary, bytes).map_err(|_| "无法写入 Canvas 缓存")?;
        fs::rename(temporary, &self.path).map_err(|_| "无法保存 Canvas 缓存".into())
    }
    pub fn authenticated(&mut self, user_id: &str, name: Option<String>) {
        self.status = "syncing".into();
        if self.source["user_id"] != user_id {
            let previous = !self.source.is_null() || !self.data.is_null();
            self.data = Value::Null;
            self.source = json!({"user_id":user_id, "name":name});
            self.revision += 1;
            if previous {
                if let Err(message) = self.save() {
                    self.message = message;
                }
            }
        }
    }
    pub fn finish(&mut self, response: Value) {
        self.receiver = None;
        self.retry = None;
        if response["result"]["status"] == "ready" {
            let mut source = response["result"].clone();
            if self.source["user_id"] != source["user_id"] {
                self.data = Value::Null;
            } else if source["ics"].as_str().is_none_or(str::is_empty)
                && self.source["ics"].is_string()
            {
                for field in ["ics", "feed_url", "ics_updated_at"] {
                    source[field] = self.source[field].clone();
                }
                if let Some(warnings) = source["warnings"].as_array_mut() {
                    warnings.push(json!("ICS 暂时无法刷新，日历沿用上次本机缓存。"));
                }
            }
            self.source = source;
            self.status = "ready".into();
            self.message.clear();
            self.revision += 1;
            if let Err(message) = self.save() {
                self.message = message;
            }
        } else {
            self.status = if response["result"]["status"] == "offline" {
                "offline"
            } else {
                "needs_login"
            }
            .into();
            self.message = if self.status == "offline" {
                "当前无法连接学校，正在显示本机缓存。"
            } else {
                "请登录 Canvas 后再同步。"
            }
            .into();
            self.revision += 1;
        }
    }
    pub fn due(&self) -> bool {
        self.receiver.is_none()
            && self.attempted.is_none_or(|t| {
                t.elapsed()
                    >= Duration::from_secs(if self.status == "needs_login" {
                        15
                    } else {
                        300
                    })
            })
    }
    pub fn cancel_sync(&mut self) {
        self.receiver = None;
        self.retry = None;
        if self.status == "syncing" {
            self.status = if self.data.is_null() {
                "not_connected"
            } else {
                "cached"
            }
            .into();
        }
        self.attempted = None;
    }
    pub fn verify_login(&mut self, cookies: Vec<crate::credentials::CampusCookie>) {
        self.fetch(cookies, Value::Null);
    }
    pub fn start_http(&mut self, cookies: Vec<crate::credentials::CampusCookie>, params: Value) {
        self.status = "syncing".into();
        self.retry = Some(params.clone());
        self.fetch(cookies, params);
    }

    pub fn retry_with_cookies(&mut self, cookies: &[crate::credentials::CampusCookie]) {
        let params = self.retry.take();
        if let Some(params) = params.filter(|_| {
            cookies
                .iter()
                .any(crate::credentials::CampusCookie::for_canvas)
        }) {
            self.fetch(cookies.to_vec(), params);
        } else {
            self.cancel_sync();
            self.attempted = Some(Instant::now());
        }
    }

    fn fetch(&mut self, cookies: Vec<crate::credentials::CampusCookie>, params: Value) {
        let previous = self.source.clone();
        let (tx, rx) = mpsc::channel();
        self.receiver = Some(rx);
        self.attempted = Some(Instant::now());
        std::thread::spawn(move || crate::campus_http::collect(cookies, previous, params, tx));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn toggling_consent_retires_earlier_canvas_workers() {
        let folder = std::env::temp_dir().join(format!("gc-canvas-cache-{}", uuid::Uuid::new_v4()));
        let mut adapter = CanvasAdapter::load(&folder, true);
        adapter.revision = 10;
        adapter.reload(&folder, false);
        assert_eq!(adapter.revision, 11);
        adapter.reload(&folder, true);
        assert_eq!(adapter.revision, 12);
    }
    #[test]
    fn only_a_completed_canvas_navigation_can_start_sync() {
        let callback = format!("{}/login/oauth2/callback", origin());
        assert_eq!(LoginPage::loaded(&login_url(), 200), LoginPage::Waiting);
        assert_eq!(LoginPage::loaded(&callback, 302), LoginPage::Waiting);
        assert_eq!(LoginPage::loaded(&callback, 200), LoginPage::Failed);
        assert_eq!(LoginPage::loaded(&callback, 422), LoginPage::Failed);
        assert_eq!(
            LoginPage::loaded("https://jaccount.sjtu.edu.cn/jaccount/jalogin", 200),
            LoginPage::Waiting
        );
        assert_eq!(
            LoginPage::loaded(&format!("{}/dashboard", origin()), 200),
            LoginPage::Checking
        );
    }
    #[test]
    fn private_feed_is_redacted_and_account_switch_clears_previous_data() {
        let folder = std::env::temp_dir().join(format!("gc-canvas-cache-{}", uuid::Uuid::new_v4()));
        fs::create_dir(&folder).unwrap();
        let mut adapter = CanvasAdapter::load(&folder, true);
        adapter.source = json!({"user_id":"one","feed_url":"https://oc.sjtu.edu.cn/feeds/calendars/PRIVATE.ics","ics":"BEGIN:VCALENDAR"});
        adapter.data = json!({"user_id":"one","assignments":[{"title":"Private old task"}]});
        assert!(!adapter.public_source().to_string().contains("PRIVATE"));
        assert!(!adapter.meta().to_string().contains("PRIVATE"));
        adapter.authenticated("two", None);
        assert!(adapter.data.is_null());
        assert!(adapter.source["feed_url"].is_null());
        adapter
            .finish(json!({"result":{"status":"ready","user_id":"two","ics":"","feed_url":null}}));
        assert!(adapter.data.is_null());
        let stored = fs::read_to_string(folder.join("canvas-cache.json")).unwrap();
        assert!(!stored.contains("Private old task"));
        fs::remove_dir_all(folder).unwrap();
    }
    #[test]
    fn transient_feed_failure_keeps_same_users_offline_calendar() {
        let folder = std::env::temp_dir().join(format!("gc-canvas-cache-{}", uuid::Uuid::new_v4()));
        fs::create_dir(&folder).unwrap();
        let mut adapter = CanvasAdapter::load(&folder, true);
        adapter.source = json!({"user_id":"one","feed_url":"https://oc.sjtu.edu.cn/feeds/calendars/PRIVATE.ics","ics":"BEGIN:VCALENDAR","ics_updated_at":23});
        adapter.finish(json!({"result":{"status":"ready","user_id":"one","ics":"","feed_url":null,"warnings":[]}}));
        assert_eq!(adapter.source["ics"], "BEGIN:VCALENDAR");
        assert_eq!(adapter.source["ics_updated_at"], 23);
        fs::remove_dir_all(folder).unwrap();
    }
}
