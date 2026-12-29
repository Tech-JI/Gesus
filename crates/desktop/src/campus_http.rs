//! Authenticated campus reads with the same local session as the browser.
use crate::{canvas, credentials::CampusCookie};
use reqwest::{
    blocking::{Client, Response},
    cookie::{CookieStore, Jar},
    header::HeaderValue,
};
use serde_json::{json, Value};
use std::{
    io::Read,
    sync::{mpsc::Sender, Arc, Mutex},
    time::Duration,
};
pub enum FetchEvent {
    Authenticated {
        user_id: String,
        name: Option<String>,
        cookies: Vec<CampusCookie>,
    },
    Finished {
        value: Value,
        cookies: Vec<CampusCookie>,
    },
}

fn same_canvas_resource(origin: &str, url: &reqwest::Url) -> bool {
    url.origin().ascii_serialization() == origin
        && url.username().is_empty()
        && url.password().is_none()
        && (url.path().starts_with("/api/v1/")
            || url.path().starts_with("/feeds/calendars/")
            || url.path() == "/calendar")
}

fn canvas_json<T: serde::de::DeserializeOwned>(text: &str) -> Result<T, ()> {
    let text = text.trim_start();
    serde_json::from_str(text.strip_prefix("while(1);").unwrap_or(text)).map_err(|_| ())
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
        let origin = canvas::origin();
        let redirect_origin = origin.clone();
        let client = Client::builder()
            .cookie_provider(jar.clone())
            .user_agent(crate::USER_AGENT)
            .timeout(Duration::from_secs(9))
            .connect_timeout(Duration::from_secs(5))
            .redirect(reqwest::redirect::Policy::custom(move |attempt| {
                if attempt.previous().len() > 12 {
                    attempt.error("redirect limit")
                } else if same_canvas_resource(&redirect_origin, attempt.url()) {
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
            origin,
        })
    }
    fn get(&mut self, address: &str) -> Result<Response, ()> {
        let url = reqwest::Url::parse(address)
            .or_else(|_| reqwest::Url::parse(&self.origin)?.join(address))
            .map_err(|_| ())?;
        if !same_canvas_resource(&self.origin, &url) {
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
        self.pages(path, limit).map(|(items, _)| items)
    }
    fn pages(&mut self, path: &str, limit: usize) -> Result<(Vec<Value>, bool), ()> {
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
            let data: Vec<Value> = canvas_json(&Self::text(r)?)?;
            result.extend(data);
        }
        Ok((result, next.is_some()))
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
pub fn collect(
    cookies: Vec<CampusCookie>,
    previous: Value,
    params: Value,
    events: Sender<FetchEvent>,
) {
    let (value, cookies) = match Session::new(cookies) {
        Ok(mut session) => {
            let value = collect_inner(&mut session, previous, params, &events);
            let cookies = std::mem::take(&mut *session.jar.updates.lock().unwrap());
            (value, cookies)
        }
        Err(_) => (json!({"result":{"status":"offline"}}), vec![]),
    };
    let _ = events.send(FetchEvent::Finished { value, cookies });
}
fn collect_inner(
    s: &mut Session,
    previous: Value,
    params: Value,
    events: &Sender<FetchEvent>,
) -> Value {
    let response = match s.get("/api/v1/users/self/profile") {
        Ok(r) => r,
        Err(_) => return json!({"result":{"status":"offline"}}),
    };
    if response.status().is_redirection()
        || response.status().as_u16() == 401
        || response.status().as_u16() == 403
        || response.url().origin().ascii_serialization() != s.origin
    {
        return json!({"result":{"status":"needs_login"}});
    }
    if !response.status().is_success() {
        return json!({"result":{"status":"offline"}});
    }
    let profile: Value = match Session::text(response).and_then(|t| canvas_json(&t)) {
        Ok(p) => p,
        Err(_) => return json!({"result":{"status":"needs_login"}}),
    };
    let user_id = match &profile["id"] {
        Value::String(id) if !id.is_empty() => id.clone(),
        Value::Number(id) if id.is_u64() => id.to_string(),
        _ => return json!({"result":{"status":"needs_login"}}),
    };
    let name = profile["short_name"].as_str().or(profile["name"].as_str());
    let cookies = std::mem::take(&mut *s.jar.updates.lock().unwrap());
    if events
        .send(FetchEvent::Authenticated {
            user_id: user_id.clone(),
            name: name.map(str::to_owned),
            cookies,
        })
        .is_err()
    {
        return Value::Null;
    }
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
    let courses_result = s.list("/api/v1/courses?enrollment_state=active&per_page=100", 3);
    let missing = courses_result.is_err();
    let courses = courses_result.unwrap_or_default();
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
    // Keep the college-wide student channel in the first batch on busy accounts.
    let mut active = courses.iter().collect::<Vec<_>>();
    active.sort_by_key(|c| {
        !c["name"]
            .as_str()
            .unwrap_or("")
            .to_ascii_lowercase()
            .contains("undergraduate")
    });
    let ids = active
        .into_iter()
        .filter_map(|c| c["id"].as_u64())
        .take(30)
        .map(|id| format!("context_codes[]=course_{id}"))
        .collect::<Vec<_>>();
    let loaded = if missing || (!courses.is_empty() && ids.is_empty()) {
        Err(())
    } else if ids.is_empty() {
        Ok((vec![], false))
    } else {
        s.pages(
            &format!(
                "/api/v1/announcements?active_only=true&per_page=50&{}",
                ids.join("&")
            ),
            2,
        )
    };
    let updated = crate::credentials::epoch() * 1000;
    let (announcements, status, stamp) = notice_result(
        loaded,
        ids.len() < courses.len(),
        updated,
        &previous,
        &user_id,
    );
    let courses = if missing && same_user && previous["courses"].is_array() {
        previous["courses"].clone()
    } else {
        json!(courses)
    };
    json!({"result":{
        "status":"ready", "origin":s.origin, "user_id":user_id,
        "name":name.unwrap_or("jAccount"), "feed_url":feed, "ics":ics,
        "planner":planner, "courses":courses, "feedback":feedback,
        "todo":todo, "announcements":announcements, "announcement_status":status,"announcements_updated_at":stamp, "warnings":warnings,
        "range":{"start":start,"end":end},
        "api_updated_at":planner.as_ref().map(|_| updated),
        "ics_updated_at":(!ics.is_empty()).then_some(updated)
    }})
}

fn notice_result(
    loaded: Result<(Vec<Value>, bool), ()>,
    limited: bool,
    now: i64,
    previous: &Value,
    user: &str,
) -> (Value, &'static str, Value) {
    match loaded {
        Ok((rows, more)) => (
            json!(rows),
            if limited || more { "partial" } else { "ready" },
            json!(now),
        ),
        Err(_) if previous["user_id"] == user && previous["announcements"].is_array() => (
            previous["announcements"].clone(),
            "failed",
            previous["announcements_updated_at"].clone(),
        ),
        Err(_) => (json!([]), "failed", Value::Null),
    }
}
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn notices_keep_only_same_user_data() {
        let prior = json!({"user_id":"one","announcements":[1],"announcements_updated_at":12});
        assert_eq!(
            notice_result(Err(()), false, 20, &prior, "one"),
            (json!([1]), "failed", json!(12))
        );
        assert_eq!(
            notice_result(Err(()), false, 20, &prior, "two"),
            (json!([]), "failed", Value::Null)
        );
        assert_eq!(
            notice_result(Ok((vec![], false)), false, 20, &prior, "one"),
            (json!([]), "ready", json!(20))
        );
        assert_eq!(
            notice_result(Ok((vec![], true)), false, 20, &prior, "one").1,
            "partial"
        );
    }
    #[test]
    fn sync_cannot_follow_a_sign_in_or_leave_canvas() {
        let origin = "https://oc.sjtu.edu.cn";
        let allowed = |s: &str| same_canvas_resource(origin, &reqwest::Url::parse(s).unwrap());
        assert!(allowed("https://oc.sjtu.edu.cn/api/v1/courses?page=2"));
        assert!(allowed(
            "https://oc.sjtu.edu.cn/feeds/calendars/example.ics"
        ));
        assert!(!allowed("https://oc.sjtu.edu.cn/login/openid_connect"));
        assert!(!allowed("https://jaccount.sjtu.edu.cn/oauth2/authorize"));
        assert!(!allowed("https://i.sjtu.edu.cn/api/v1/courses"));
        assert!(!allowed("http://oc.sjtu.edu.cn/api/v1/courses"));
        assert_eq!(canvas_json::<Vec<u32>>("while(1);[42]"), Ok(vec![42]));
        assert!(canvas_json::<Value>("<html>").is_err());
    }
}
