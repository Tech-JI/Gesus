//! Authenticated campus reads with the same local session as the browser.
use crate::{
    canvas,
    credentials::{campus_domain, CampusCookie},
};
use reqwest::{
    blocking::{Client, Response},
    cookie::{CookieStore, Jar},
    header::HeaderValue,
};
use serde_json::{json, Value};
use std::{
    io::Read,
    sync::{Arc, Mutex},
    time::Duration,
};
pub struct FetchOutcome {
    pub value: Value,
    pub cookies: Vec<CampusCookie>,
}
struct Session {
    client: Client,
    jar: Arc<TrackedJar>,
    origin: String,
}
#[derive(Default)]
struct TrackedJar {
    jar: Jar,
    updates: Mutex<Vec<CampusCookie>>,
}
impl CookieStore for TrackedJar {
    fn set_cookies(&self, headers: &mut dyn Iterator<Item = &HeaderValue>, url: &reqwest::Url) {
        let headers = headers.cloned().collect::<Vec<_>>();
        self.jar.set_cookies(&mut headers.iter(), url);
        self.updates.lock().unwrap().extend(
            headers
                .iter()
                .filter_map(|h| h.to_str().ok())
                .filter_map(|h| CampusCookie::from_header(h, url)),
        );
    }
    fn cookies(&self, url: &reqwest::Url) -> Option<HeaderValue> {
        self.jar.cookies(url)
    }
}
impl Session {
    fn new(cookies: Vec<CampusCookie>) -> Result<Self, ()> {
        let jar = Arc::new(TrackedJar::default());
        for c in cookies.into_iter().filter(CampusCookie::valid) {
            if let Ok(url) = reqwest::Url::parse(&c.url()) {
                jar.jar.add_cookie_str(&c.header(), &url);
            }
        }
        let client = Client::builder()
            .cookie_provider(jar.clone())
            .user_agent(crate::USER_AGENT)
            .timeout(Duration::from_secs(9))
            .connect_timeout(Duration::from_secs(5))
            .redirect(reqwest::redirect::Policy::custom(|attempt| {
                if attempt.previous().len() > 12 {
                    attempt.error("redirect limit")
                } else if attempt.url().host_str().is_some_and(campus_domain) {
                    attempt.follow()
                } else {
                    attempt.stop()
                }
            }))
            .build()
            .map_err(|_| ())?;
        Ok(Self {
            client,
            jar,
            origin: canvas::origin(),
        })
    }
    fn get(&mut self, address: &str) -> Result<Response, ()> {
        let url = reqwest::Url::parse(address)
            .or_else(|_| reqwest::Url::parse(&self.origin)?.join(address))
            .map_err(|_| ())?;
        if url.origin().ascii_serialization() != self.origin {
            return Err(());
        }
        let response = self
            .client
            .get(url)
            .header("Accept", "application/json, text/calendar, text/html")
            .send()
            .map_err(|_| ())?;
        Ok(response)
    }
    fn text(response: Response) -> Result<String, ()> {
        let mut text = String::new();
        response
            .take(2_097_153)
            .read_to_string(&mut text)
            .map_err(|_| ())?;
        if text.len() > 2_097_152 {
            return Err(());
        }
        Ok(text)
    }
    fn list(&mut self, path: &str, limit: usize) -> Result<Vec<Value>, ()> {
        let mut next = Some(path.to_owned());
        let mut result = vec![];
        for _ in 0..limit {
            let Some(path) = next.take() else { break };
            let r = self.get(&path)?;
            if !r.status().is_success() {
                return Err(());
            }
            next = r
                .headers()
                .get("link")
                .and_then(|h| h.to_str().ok())
                .and_then(|h| {
                    h.split(',')
                        .find(|p| p.contains("rel=\"next\""))
                        .and_then(|p| p.split('<').nth(1)?.split('>').next().map(str::to_owned))
                });
            let data: Vec<Value> = serde_json::from_str(&Self::text(r)?).map_err(|_| ())?;
            result.extend(data);
        }
        Ok(result)
    }
    fn feed(&mut self, address: &str) -> Result<String, ()> {
        let url = reqwest::Url::parse(address)
            .or_else(|_| reqwest::Url::parse(&self.origin)?.join(address))
            .map_err(|_| ())?;
        if url.origin().ascii_serialization() != self.origin
            || !url.path().starts_with("/feeds/calendars/")
            || !url.path().ends_with(".ics")
        {
            return Err(());
        }
        let r = self.get(url.as_str())?;
        if !r.status().is_success() {
            return Err(());
        }
        let text = Self::text(r)?;
        if !text.contains("BEGIN:VCALENDAR") {
            return Err(());
        }
        Ok(text)
    }
}
pub fn collect(cookies: Vec<CampusCookie>, previous: Value, params: Value) -> FetchOutcome {
    let Ok(mut session) = Session::new(cookies) else {
        return FetchOutcome {
            value: json!({"result":{"status":"offline"}}),
            cookies: vec![],
        };
    };
    let value = collect_inner(&mut session, previous, params);
    let cookies = std::mem::take(&mut *session.jar.updates.lock().unwrap());
    FetchOutcome { value, cookies }
}
fn collect_inner(s: &mut Session, previous: Value, params: Value) -> Value {
    let response = match s.get("/api/v1/users/self/profile") {
        Ok(r) => r,
        Err(_) => return json!({"result":{"status":"offline"}}),
    };
    if response.status().as_u16() == 401
        || response.status().as_u16() == 403
        || response.url().origin().ascii_serialization() != s.origin
    {
        return json!({"result":{"status":"needs_login"}});
    }
    if !response.status().is_success() {
        return json!({"result":{"status":"offline"}});
    }
    let profile: Value =
        match Session::text(response).and_then(|t| serde_json::from_str(&t).map_err(|_| ())) {
            Ok(p) => p,
            Err(_) => return json!({"result":{"status":"needs_login"}}),
        };
    if profile["id"].is_null() {
        return json!({"result":{"status":"needs_login"}});
    }
    let user_id = profile["id"]
        .as_str()
        .map(str::to_owned)
        .unwrap_or_else(|| profile["id"].to_string());
    let mut warnings = vec![];
    let mut feed = profile["calendar"]["ics"].as_str().map(str::to_owned);
    if feed.is_none() {
        if let Ok(r) = s.get("/calendar") {
            if let Ok(html) = Session::text(r) {
                let html = html.replace("\\/", "/");
                if let Some(i) = html.find("/feeds/calendars/") {
                    let tail = &html[i..];
                    let path = tail
                        .split(['\"', '\'', '<', '>', ' ', '\\', '\n'])
                        .next()
                        .unwrap_or("");
                    if path.ends_with(".ics") {
                        feed = Some(format!("{}{path}", s.origin));
                    }
                }
            }
        }
    }
    let same_user = previous["user_id"] == user_id;
    if feed.is_none() && same_user {
        feed = previous["feed_url"].as_str().map(str::to_owned);
    }
    let mut ics = String::new();
    if let Some(address) = &feed {
        match s.feed(address) {
            Ok(text) => ics = text,
            Err(_) => warnings.push("ICS 暂时无法刷新"),
        }
    } else {
        warnings.push("尚未发现个人 ICS 订阅")
    }
    let today = cookie::time::OffsetDateTime::now_utc();
    let start = params["start_date"]
        .as_str()
        .map(str::to_owned)
        .unwrap_or_else(|| {
            (today - cookie::time::Duration::days(35))
                .date()
                .to_string()
        });
    let end = params["end_date"]
        .as_str()
        .map(str::to_owned)
        .unwrap_or_else(|| {
            (today + cookie::time::Duration::days(65))
                .date()
                .to_string()
        });
    let planner = s
        .list(
            &format!("/api/v1/planner/items?per_page=100&start_date={start}&end_date={end}"),
            10,
        )
        .ok();
    if planner.is_none() {
        warnings.push("任务完成状态暂时不可用")
    }
    let courses = s
        .list("/api/v1/courses?enrollment_state=active&per_page=100", 3)
        .unwrap_or_default();
    let feedback = s
        .list(
            "/api/v1/users/self/graded_submissions?per_page=20&include[]=assignment",
            1,
        )
        .unwrap_or_else(|_| {
            warnings.push("最近反馈暂时不可用");
            vec![]
        });
    let todo = s
        .list("/api/v1/users/self/todo?per_page=100", 3)
        .unwrap_or_default();
    let ids = courses
        .iter()
        .filter_map(|c| c["id"].as_u64())
        .take(30)
        .map(|id| format!("context_codes[]=course_{id}"))
        .collect::<Vec<_>>()
        .join("&");
    let announcements = if ids.is_empty() {
        vec![]
    } else {
        s.list(
            &format!("/api/v1/announcements?active_only=true&per_page=50&{ids}"),
            2,
        )
        .unwrap_or_default()
    };
    let updated = crate::credentials::epoch() * 1000;
    json!({"result":{"status":"ready","origin":s.origin,"user_id":user_id,"name":profile["short_name"].as_str().or(profile["name"].as_str()).unwrap_or("jAccount"),"feed_url":feed,"ics":ics,"planner":planner,"courses":courses,"feedback":feedback,"todo":todo,"announcements":announcements,"warnings":warnings,"range":{"start":start,"end":end},"api_updated_at":if planner.is_some(){json!(updated)}else{Value::Null},"ics_updated_at":if ics.is_empty(){Value::Null}else{json!(updated)}}})
}
