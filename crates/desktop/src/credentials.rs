use cef::{Basetime, CefString, Cookie as CefCookie, CookieSameSite};
use serde::{Deserialize, Serialize};
use std::{
    fs,
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};
pub fn epoch() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs() as i64
}
const WINDOWS_EPOCH: i64 = 11_644_473_600;
#[derive(Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct CampusCookie {
    pub name: String,
    pub value: String,
    pub domain: String,
    pub path: String,
    pub secure: bool,
    pub http_only: bool,
    pub expires: Option<i64>,
    pub same_site: u32,
}
pub fn campus_domain(domain: &str) -> bool {
    let d = domain.trim_start_matches('.').to_ascii_lowercase();
    d == "sjtu.edu.cn"
        || d.ends_with(".sjtu.edu.cn")
        || cfg!(debug_assertions)
            && d == "127.0.0.1"
            && std::env::var_os("GC_CANVAS_TEST_ORIGIN").is_some()
}
impl CampusCookie {
    pub fn valid(&self) -> bool {
        campus_domain(&self.domain) && self.expires.is_none_or(|t| t > epoch())
    }
    pub fn for_canvas(&self) -> bool {
        let domain = self.domain.trim_start_matches('.');
        self.valid()
            && (domain == "oc.sjtu.edu.cn" || (cfg!(debug_assertions) && domain == "127.0.0.1"))
    }
    pub fn key(&self) -> (&str, &str, &str) {
        (&self.name, &self.domain, &self.path)
    }
    pub fn from_cef(c: &CefCookie) -> Self {
        Self {
            name: c.name.to_string(),
            value: c.value.to_string(),
            domain: c.domain.to_string(),
            path: c.path.to_string(),
            secure: c.secure != 0,
            http_only: c.httponly != 0,
            expires: if c.has_expires != 0 {
                Some(c.expires.val / 1_000_000 - WINDOWS_EPOCH)
            } else {
                None
            },
            // The CEF enum's raw integer is signed on Windows. Persist the
            // same platform-independent values used by from_header and to_cef.
            same_site: match c.same_site {
                CookieSameSite::NO_RESTRICTION => 1,
                CookieSameSite::LAX_MODE => 2,
                CookieSameSite::STRICT_MODE => 3,
                _ => 0,
            },
        }
    }
    pub fn to_cef(&self) -> CefCookie {
        CefCookie {
            name: CefString::from(self.name.as_str()),
            value: CefString::from(self.value.as_str()),
            // CEF infers a host-only cookie from the URL when domain is empty.
            domain: if self.domain.starts_with('.') {
                CefString::from(self.domain.as_str())
            } else {
                CefString::default()
            },
            path: CefString::from(self.path.as_str()),
            secure: self.secure as i32,
            httponly: self.http_only as i32,
            has_expires: self.expires.is_some() as i32,
            expires: Basetime {
                val: self.expires.map_or(0, |t| (t + WINDOWS_EPOCH) * 1_000_000),
            },
            same_site: match self.same_site {
                1 => CookieSameSite::NO_RESTRICTION,
                2 => CookieSameSite::LAX_MODE,
                3 => CookieSameSite::STRICT_MODE,
                _ => CookieSameSite::UNSPECIFIED,
            },
            ..Default::default()
        }
    }
    pub fn url(&self) -> String {
        format!(
            "{}://{}{}",
            if self.secure { "https" } else { "http" },
            self.domain.trim_start_matches('.'),
            if self.path.starts_with('/') {
                self.path.as_str()
            } else {
                "/"
            }
        )
    }
    pub fn header(&self) -> String {
        let mut h = format!("{}={}; Path={}", self.name, self.value, self.path);
        if self.domain.starts_with('.') {
            h.push_str(&format!("; Domain={}", self.domain));
        }
        if self.secure {
            h.push_str("; Secure");
        }
        if self.http_only {
            h.push_str("; HttpOnly");
        }
        if let Some(until) = self.expires {
            h.push_str(&format!("; Max-Age={}", (until - epoch()).max(0)));
        }
        h
    }
    pub fn from_header(header: &str, url: &reqwest::Url) -> Option<Self> {
        let c = cookie::Cookie::parse(header.to_owned()).ok()?;
        let host = url.host_str()?;
        let domain = c
            .domain()
            .map(|d| format!(".{}", d.trim_start_matches('.')))
            .unwrap_or_else(|| host.into());
        let bare = domain.trim_start_matches('.');
        if host != bare && !host.ends_with(&format!(".{bare}")) {
            return None;
        }
        if !campus_domain(&domain) {
            return None;
        }
        let expires = c
            .max_age()
            .map(|d| epoch() + d.whole_seconds())
            .or_else(|| c.expires_datetime().map(|d| d.unix_timestamp()));
        let path = c.path().map(str::to_owned).unwrap_or_else(|| {
            let p = url.path();
            let i = p.rfind('/').unwrap_or(0);
            if i == 0 {
                "/".into()
            } else {
                p[..i].into()
            }
        });
        Some(Self {
            name: c.name().into(),
            value: c.value().into(),
            domain,
            path,
            secure: c.secure().unwrap_or(false),
            http_only: c.http_only().unwrap_or(false),
            expires,
            same_site: match c.same_site() {
                Some(cookie::SameSite::None) => 1,
                Some(cookie::SameSite::Lax) => 2,
                Some(cookie::SameSite::Strict) => 3,
                None => 0,
            },
        })
    }
}
pub struct CredentialVault {
    pub cookies: Vec<CampusCookie>,
    pub saved_at: Option<i64>,
    pub revision: u64,
    path: PathBuf,
}
impl CredentialVault {
    pub fn empty(profile: &Path) -> Self {
        Self {
            cookies: vec![],
            saved_at: None,
            revision: 0,
            path: profile.join("campus-credentials.json"),
        }
    }
    pub fn load(profile: &Path) -> Self {
        let path = profile.join("campus-credentials.json");
        let saved: serde_json::Value = fs::read(&path)
            .ok()
            .and_then(|s| serde_json::from_slice(&s).ok())
            .unwrap_or_default();
        let cookies: Vec<CampusCookie> =
            serde_json::from_value(saved["cookies"].clone()).unwrap_or_default();
        Self {
            cookies: cookies.into_iter().filter(CampusCookie::valid).collect(),
            saved_at: saved["saved_at"].as_i64(),
            revision: 0,
            path,
        }
    }
    pub fn replace(&mut self, mut cookies: Vec<CampusCookie>) -> Result<bool, String> {
        cookies.retain(CampusCookie::valid);
        cookies.sort_by(|a, b| a.key().cmp(&b.key()));
        self.cookies.sort_by(|a, b| a.key().cmp(&b.key()));
        if cookies == self.cookies {
            return Ok(false);
        }
        self.cookies = cookies;
        self.revision += 1;
        self.saved_at = Some(epoch());
        self.save()?;
        Ok(true)
    }
    pub fn merge(&mut self, updates: &[CampusCookie]) -> Result<bool, String> {
        let mut cookies = self.cookies.clone();
        for c in updates {
            cookies.retain(|old| old.key() != c.key());
            if c.valid() {
                cookies.push(c.clone());
            }
        }
        self.replace(cookies)
    }
    pub fn duplicate_login_cookies(&self) -> Vec<CampusCookie> {
        // Older builds restored host cookies with a Domain attribute.
        self.cookies
            .iter()
            .filter(|c| {
                matches!(
                    c.domain.as_str(),
                    ".oc.sjtu.edu.cn" | ".jaccount.sjtu.edu.cn"
                )
            })
            .filter(|c| {
                let host = c.domain.trim_start_matches('.');
                self.cookies
                    .iter()
                    .any(|h| h.domain == host && h.name == c.name && h.path == c.path)
            })
            .cloned()
            .map(|mut c| {
                c.expires = Some(1);
                c.value.clear();
                c
            })
            .collect()
    }
    pub fn has_canvas_cookies(&self) -> bool {
        self.cookies.iter().any(CampusCookie::for_canvas)
    }
    fn save(&self) -> Result<(), String> {
        let bytes = serde_json::to_vec(
            &serde_json::json!({"cookies":self.cookies,"saved_at":self.saved_at}),
        )
        .map_err(|_| "无法保存校园会话")?;
        let tmp = self.path.with_extension("json.tmp");
        #[cfg(unix)]
        {
            use std::{io::Write, os::unix::fs::OpenOptionsExt};
            let mut f = fs::OpenOptions::new()
                .create(true)
                .truncate(true)
                .write(true)
                .mode(0o600)
                .open(&tmp)
                .map_err(|_| "无法保存校园会话")?;
            f.write_all(&bytes).map_err(|_| "无法保存校园会话")?;
        }
        #[cfg(not(unix))]
        fs::write(&tmp, bytes).map_err(|_| "无法保存校园会话")?;
        fs::rename(tmp, &self.path).map_err(|_| "无法保存校园会话".into())
    }
}

// Only the two sync stores and their interrupted writes belong to this action.
// Chromium's website data and the user's local plans have separate lifetimes.
pub(crate) fn clear_sync_files(profile: &Path) -> bool {
    let mut cleared = true;
    for name in ["campus-credentials.json", "canvas-cache.json"] {
        for path in [profile.join(name), profile.join(format!("{name}.tmp"))] {
            if let Err(error) = std::fs::remove_file(path) {
                cleared &= error.kind() == std::io::ErrorKind::NotFound;
            }
        }
    }
    cleared
}

#[cfg(test)]
mod tests {
    #[test]
    fn clearing_sync_keeps_unrelated_profile_data() {
        let dir = std::env::temp_dir().join(format!("gesus-sync-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir(&dir).unwrap();
        for name in [
            "campus-credentials.json",
            "canvas-cache.json.tmp",
            "preferences.json",
            "Cookies",
        ] {
            std::fs::write(dir.join(name), b"fixture").unwrap();
        }
        assert!(super::clear_sync_files(&dir));
        assert!(super::clear_sync_files(&dir));
        assert!(!dir.join("campus-credentials.json").exists());
        assert!(!dir.join("canvas-cache.json.tmp").exists());
        assert!(dir.join("preferences.json").exists() && dir.join("Cookies").exists());
        std::fs::remove_dir_all(dir).unwrap();
    }

    use super::*;
    use reqwest::cookie::{CookieStore, Jar};

    // The macOS test binary loads CEF before the first CefString.
    #[cfg(target_os = "macos")]
    fn load_test_cef() {
        static LOAD: std::sync::Once = std::sync::Once::new();
        LOAD.call_once(|| {
            let framework = cef::sys::get_cef_dir()
                .expect("CEF SDK missing")
                .join(cef::sys::FRAMEWORK_PATH);
            let path = std::ffi::CString::new(framework.as_os_str().as_encoded_bytes()).unwrap();
            // SAFETY: The path is NUL-terminated and valid for the load call.
            assert_eq!(unsafe { cef::sys::cef_load_library(path.as_ptr()) }, 1);
            let _ = cef::api_hash(cef::sys::CEF_API_VERSION_LAST, 0);
        });
    }

    #[test]
    fn same_site_modes_round_trip_across_cef_and_storage() {
        #[cfg(target_os = "macos")]
        load_test_cef();
        for (mode, stored) in [
            (CookieSameSite::UNSPECIFIED, 0),
            (CookieSameSite::NO_RESTRICTION, 1),
            (CookieSameSite::LAX_MODE, 2),
            (CookieSameSite::STRICT_MODE, 3),
        ] {
            let cookie = CampusCookie::from_cef(&CefCookie {
                same_site: mode,
                ..Default::default()
            });
            assert_eq!(cookie.same_site, stored);
            assert_eq!(cookie.to_cef().same_site, mode);
        }
    }
    #[test]
    fn session_cookie_is_persistent_but_server_expiry_and_scope_are_preserved() {
        #[cfg(target_os = "macos")]
        load_test_cef();
        let dir = std::env::temp_dir().join(format!("gc-credentials-{}", uuid::Uuid::new_v4()));
        fs::create_dir(&dir).unwrap();
        let url = reqwest::Url::parse("https://oc.sjtu.edu.cn/api/v1/profile").unwrap();
        let c = CampusCookie::from_header(
            "session=LOCAL_TEST_ONLY; HttpOnly; Secure; Path=/api; SameSite=Strict",
            &url,
        )
        .unwrap();
        assert!(c.expires.is_none());
        assert!(c.valid());
        let mut store = CredentialVault::load(&dir);
        store.replace(vec![c.clone()]).unwrap();
        let loaded = CredentialVault::load(&dir);
        assert_eq!(loaded.cookies.len(), 1);
        let restored = &loaded.cookies[0];
        assert!(restored.http_only && restored.secure);
        assert_eq!(restored.same_site, 3);
        assert!(restored.expires.is_none());
        assert!(restored.to_cef().domain.to_string().is_empty());
        let domain = CampusCookie::from_header(
            "session=old; Domain=oc.sjtu.edu.cn; Path=/api; HttpOnly; Secure",
            &url,
        )
        .unwrap();
        assert_eq!(domain.to_cef().domain.to_string(), ".oc.sjtu.edu.cn");
        let parent = CampusCookie::from_header(
            "session=shared; Domain=sjtu.edu.cn; Path=/api; Secure",
            &url,
        )
        .unwrap();
        let mut different_path = domain.clone();
        different_path.path = "/".into();
        store.merge(&[domain, parent, different_path]).unwrap();
        let duplicates = store.duplicate_login_cookies();
        assert_eq!(duplicates.len(), 1);
        assert!(!duplicates[0].valid());
        store.merge(&duplicates).unwrap();
        assert_eq!(store.cookies.len(), 3);
        assert!(store.cookies.contains(&c));
        store.replace(vec![c.clone()]).unwrap();
        let jar = Jar::default();
        jar.add_cookie_str(&c.header(), &url);
        assert!(jar.cookies(&url).is_some());
        assert!(jar
            .cookies(&reqwest::Url::parse("http://oc.sjtu.edu.cn/api/profile").unwrap())
            .is_none());
        assert!(jar
            .cookies(&reqwest::Url::parse("https://oc.sjtu.edu.cn/courses").unwrap())
            .is_none());
        assert!(jar
            .cookies(&reqwest::Url::parse("https://evil.invalid/api/profile").unwrap())
            .is_none());
        let deleted =
            CampusCookie::from_header("session=gone; HttpOnly; Secure; Path=/api; Max-Age=0", &url)
                .unwrap();
        store.merge(&[deleted]).unwrap();
        assert!(store.cookies.is_empty());
        fs::remove_dir_all(dir).unwrap();
    }
    #[test]
    fn credential_collection_excludes_other_sites_and_cookie_domain_forgery() {
        assert!(campus_domain(".sjtu.edu.cn"));
        assert!(campus_domain("jaccount.sjtu.edu.cn"));
        assert!(!campus_domain("sjtu.edu.cn.evil.invalid"));
        assert!(!campus_domain("not-sjtu.edu.cn"));
        assert!(CampusCookie::from_header(
            "s=value; Domain=.sjtu.edu.cn",
            &reqwest::Url::parse("https://evil.invalid/").unwrap()
        )
        .is_none());
        let c = CampusCookie::from_header(
            "s=old; Max-Age=0",
            &reqwest::Url::parse("https://oc.sjtu.edu.cn/").unwrap(),
        )
        .unwrap();
        assert!(!c.valid());
    }
}
