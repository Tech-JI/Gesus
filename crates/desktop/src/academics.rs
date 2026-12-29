//! Read-only student queries. Never persist the response, session, or identifiers.
use crate::credentials::CampusCookie;
use anyhow::{ensure, Context, Result};
use reqwest::{
    blocking::{Client, Response},
    cookie::Jar,
    Url,
};
use serde_json::{json, Value};
use std::{
    io::Read,
    sync::Arc,
    time::{Duration, Instant},
};
#[path = "activity.rs"]
mod activity;
#[path = "mydegree.rs"]
mod mydegree;
#[path = "course_planner.rs"]
pub(crate) mod planner;
const JW: &str = "https://i.sjtu.edu.cn";
const GC: &str = "https://coursesel.gc.sjtu.edu.cn";
const LOGIN: &str = "jaccount.sjtu.edu.cn";
const MAX: u64 = 3_000_000;
struct Reader {
    client: Client,
    start: Instant,
}
impl Reader {
    fn new(cookies: Vec<CampusCookie>, gc: bool) -> Result<Self> {
        let host = if gc {
            "coursesel.gc.sjtu.edu.cn"
        } else {
            "i.sjtu.edu.cn"
        };
        let jar = Arc::new(Jar::default());
        for c in cookies
            .iter()
            .filter(|c| c.valid() && [LOGIN, host].contains(&c.domain.trim_start_matches('.')))
        {
            jar.add_cookie_str(&c.header(), &Url::parse(&c.url())?);
        }
        let client = Client::builder()
            .cookie_provider(jar)
            .user_agent(crate::USER_AGENT)
            .redirect(reqwest::redirect::Policy::none())
            .https_only(true)
            .timeout(Duration::from_secs(6))
            .build()?;
        let me = Self {
            client,
            start: Instant::now(),
        };
        let mut url = Url::parse(if gc {
            GC
        } else {
            "https://i.sjtu.edu.cn/jaccountlogin"
        })?;
        for _ in 0..10 {
            ensure!(
                url.host_str().is_some_and(|h| h == host || h == LOGIN)
                    && url.port().is_none()
                    && url.username().is_empty()
                    && url.password().is_none(),
                "unexpected redirect"
            );
            // Some campus callbacks still advertise HTTP. Never send the code over HTTP.
            if url.scheme() == "http" {
                url.set_scheme("https")
                    .map_err(|_| anyhow::anyhow!("invalid URL"))?;
            }
            let request = me.client.get(url.clone());
            let r = if gc
                && url.host_str() == Some(host)
                && url.query().is_none()
                && matches!(url.path(), "/" | "/welcome.action")
            {
                me.gc_get(request)?
            } else {
                request.timeout(me.remaining()?).send()?
            };
            if gc && (r.status().is_server_error() || r.status().as_u16() == 429) {
                anyhow::bail!("GC service unavailable")
            }
            if r.status().is_redirection() {
                url = url.join(
                    r.headers()
                        .get("location")
                        .context("missing location")?
                        .to_str()?,
                )?;
                continue;
            }
            ensure!(
                url.host_str() == Some(host) && r.status().is_success(),
                "sign in required"
            );
            let page = text(r)?;
            ensure!(
                !page.contains("type=\"password\"") && !page.contains("type='password'"),
                "sign in required"
            );
            if gc && url.path() != "/welcome.action" && page.contains("welcome.action") {
                text(me.gc_get(me.client.get(format!("{GC}/welcome.action")))?)?;
            }
            return Ok(me);
        }
        anyhow::bail!("redirect limit")
    }
    // A transient GC 500 can occur on any individual read. Retry just that GET
    // once, within the same deadline. Never replay a login callback or a limit response.
    fn gc_get(&self, request: reqwest::blocking::RequestBuilder) -> Result<Response> {
        let response = request
            .try_clone()
            .context("GC read")?
            .timeout(self.remaining()?)
            .send()?;
        if matches!(response.status().as_u16(), 500 | 502 | 504)
            && !response.headers().contains_key("retry-after")
        {
            drop(response);
            std::thread::sleep(Duration::from_millis(650));
            return Ok(request.timeout(self.remaining()?).send()?);
        }
        Ok(response)
    }
    fn remaining(&self) -> Result<Duration> {
        Ok(Duration::from_secs(16)
            .checked_sub(self.start.elapsed())
            .context("timeout")?
            .min(Duration::from_secs(6)))
    }
    fn page(&self, u: &str) -> Result<String> {
        text(self.client.get(u).timeout(self.remaining()?).send()?)
    }
    fn query(&self, p: &str, source: &str, form: &[(&str, &str)]) -> Result<Value> {
        // These are the form-based lookup actions used by the student portal.
        let r = self
            .client
            .post(format!("{JW}{p}"))
            .timeout(self.remaining()?)
            .header("Referer", format!("{JW}{source}"))
            .header("X-Requested-With", "XMLHttpRequest")
            .form(form)
            .send()?;
        Ok(serde_json::from_str(&text(r)?)?)
    }
    fn timetable(&self, params: &Value) -> Result<Value> {
        let year = params["year"].as_u64().context("year")?;
        let term = params["term"].as_u64().context("term")?;
        ensure!(
            (2000..=2100).contains(&year) && [3, 12, 16].contains(&term),
            "invalid term"
        );
        let page = "/kbcx/xskbcx_cxXskbcxIndex.html?gnmkdm=N2151";
        let index = self.page(&format!("{JW}{page}"))?;
        ensure!(
            index.contains("xqm") && !index.contains("id=\"validate\""),
            "verification required"
        );
        let v = self.query(
            "/kbcx/xskbcx_cxXsgrkb.html?gnmkdm=N2151",
            page,
            &[
                ("xnm", &year.to_string()),
                ("xqm", &term.to_string()),
                ("kzlx", "ck"),
                ("xsdm", ""),
                ("kclbdm", ""),
                ("kclxdm", ""),
            ],
        )?;
        let rows = v["kbList"].as_array().context("no timetable")?;
        let classes=rows.iter().map(|x|json!({"code":x["kch"],"title":x["kcmc"],"room":x["cdmc"],"teacher":x["xm"],"college":x["kkxymc"],"campus":x["xqmc"],"day":x["xqj"],"period":x["jcs"],"weeks":x["zcd"],"credits":x["xf"]})).collect::<Vec<_>>();
        Ok(json!({"year":year,"term":term,"classes":classes}))
    }
    fn catalog(&self, params: &Value) -> Result<Value> {
        let q = params["search"].as_str().unwrap_or("").trim();
        ensure!(q.len() <= 120, "query too long");
        let start = params["start"].as_u64().unwrap_or(0).min(10000);
        let r = self
            .client
            .get(format!(
                "{GC}/jdji/tpm/findOwnCollegeCourse_JiCourse.action"
            ))
            .header("Referer", format!("{GC}/welcome.action"))
            .header("X-Requested-With", "XMLHttpRequest")
            .query(&[
                ("start", start.to_string()),
                ("limit", "20".into()),
                (
                    "sort",
                    json!([{"property":"courseCode","direction":"ASC"}]).to_string(),
                ),
                ("jsonString", json!({"courseSearch":q}).to_string()),
            ])
            .timeout(self.remaining()?)
            .send()?;
        let data: Value = serde_json::from_str(&text(r)?)?;
        let courses = data["data"]
            .as_array()
            .context("no catalog")?
            .iter()
            .map(|x| json!({"title":x["courseName"],"code":x["courseCode"],"credits":x["credit"]}))
            .collect::<Vec<_>>();
        Ok(json!({"courses":courses,"total":data["total"],"start":start}))
    }
    fn registration(&self) -> Result<Value> {
        let get = |path: &str, query: Option<Value>| -> Result<Value> {
            let mut request = self
                .client
                .get(format!("{GC}/{path}"))
                .header("Referer", format!("{GC}/welcome.action"))
                .header("X-Requested-With", "XMLHttpRequest")
                .timeout(self.remaining()?);
            if let Some(q) = query {
                request = request.query(&[("jsonString", q.to_string())]);
            }
            Ok(serde_json::from_str(&text(request.send()?)?)?)
        };
        let me = get(
            "sys/globalInfoByVersion_Login.action",
            Some(json!({"version":""})),
        )?;
        let id = me["session"]["userId"]
            .as_str()
            .filter(|s| !s.is_empty())
            .context("missing student session")?;
        let turns = get("tpm/findStudentElectTurns_ElectTurn.action", None)?;
        let windows = turns
            .as_array()
            .context("missing rounds")?
            .iter()
            .map(|x| json!({"title":x["electTurnName"],"start":x["beginTime"],"end":x["endTime"]}))
            .collect::<Vec<_>>();
        let history = get(
            "tpm/findAll_ElectResult.action",
            Some(json!({"studentId":id,"electStatuss":["1","2","3","4"]})),
        )?;
        let rows = history["data"].as_array().context("registration log")?;
        let ids = rows
            .iter()
            .filter_map(|x| x["lessonTaskId"].as_str())
            .collect::<Vec<_>>();
        let mut courses = vec![];
        for chunk in ids.chunks(50) {
            let data = get(
                "tpm/findAll_LessonTask.action",
                Some(json!({"lessonTaskIds":chunk})),
            )?;
            for x in data["data"].as_array().context("missing classes")? {
                if !x["lessonTaskId"]
                    .as_str()
                    .is_some_and(|id| chunk.contains(&id))
                {
                    continue;
                }
                courses.push(json!({"title":x["courseName"],"code":x["courseCode"],"room":x["classRoomName"],"credits":x["credit"],"term":x["termName"],"weeks":x["weeks"]}));
            }
        }
        Ok(json!({"windows":windows,"courses":courses}))
    }
    fn degree(&self) -> Result<Value> {
        let page = "/cjcx/cjcx_cxDgXscj.html?gnmkdm=N305005";
        let index = self.page(&format!("{JW}{page}"))?;
        ensure!(
            index.contains("jsxx") && !index.contains("id=\"validate\""),
            "sign in required"
        );
        let mut rows = Vec::new();
        for i in 1..=10 {
            let v = self.query(
                "/cjcx/cjcx_cxXsgrcj.html?doType=query&gnmkdm=N305005",
                page,
                &[
                    ("queryModel.showCount", "100"),
                    ("queryModel.currentPage", &i.to_string()),
                    ("xnm", ""),
                    ("xqm", ""),
                    ("kcbjdm", ""),
                ],
            )?;
            let items = v["items"].as_array().context("no transcript")?;
            rows.extend_from_slice(items);
            let total = number(&v["totalResult"]).unwrap_or(rows.len());
            if rows.len() >= total {
                break;
            }
            ensure!(!items.is_empty() && i < 10, "incomplete transcript");
        }
        let grades=rows.iter().map(|x|json!({"code":x["kch"],"title":x["kcmc"],"credits":x["xf"],"grade":x["cj"],"points":x["jd"],"year":x["xnm"],"term":x["xqmmc"]})).collect::<Vec<_>>();
        let plan = rows.first().and_then(|x| self.plan(x).ok());
        Ok(json!({"grades":grades,"plan":plan}))
    }
    fn plan(&self, x: &Value) -> Result<Value> {
        let page = "/jxzxjhgl/jxzxjhck_cxJxzxjhckIndex.html?gnmkdm=N153540";
        let mut args = vec![
            ("queryModel.showCount", "100"),
            ("queryModel.currentPage", "1"),
        ];
        for k in ["jg_id", "njdm_id", "zyh_id"] {
            args.push((
                k,
                x[k].as_str()
                    .filter(|s| !s.is_empty())
                    .context("missing cohort")?,
            ));
        }
        let v = self.query(
            "/jxzxjhgl/jxzxjhck_cxJxzxjhckIndex.html?doType=query&gnmkdm=N153540",
            page,
            &args,
        )?;
        let plans = v["items"].as_array().context("plan")?;
        ensure!(
            plans.len() == 1 && number(&v["totalResult"]) == Some(1),
            "ambiguous plan"
        );
        let p = &plans[0];
        let id = p["jxzxjhxx_id"].as_str().context("plan id")?;
        ensure!(
            id.chars().all(|x| x.is_ascii_alphanumeric() || x == '-'),
            "invalid id"
        );
        let path =
            format!("/jxzxjhgl/jxzxjhck_cxJxzxjhxdyqIndex.html?gnmkdm=N153540&jxzxjhxx_id={id}");
        let html = self.page(&format!("{JW}{path}"))?;
        let mut groups = vec![];
        for (id, title, required) in requirements(&html).into_iter().take(48) {
            let list = self.query(
                "/jxzxjhgl/jxzxjhxfyq_cxJxzxjhxfyqKcxx.html?gnmkdm=N153540",
                &path,
                &[("xfyqjd_id", &id), ("jdkcsx", "1")],
            );
            let courses=list.ok().and_then(|d|d.as_array().map(|items|items.iter().map(|x|json!({"code":x["KCH"],"title":x["KCMC"],"credits":x["XF"],"type":x["KCXZMC"]})).collect::<Vec<_>>()));
            groups.push(json!({"name":title,"required":required,"courses":courses}));
        }
        Ok(json!({"required":p["zdxf"],"groups":groups}))
    }
}
fn number(value: &Value) -> Option<usize> {
    value
        .as_u64()
        .map(|x| x as usize)
        .or_else(|| value.as_str()?.parse().ok())
}
fn text(r: Response) -> Result<String> {
    ensure!(r.status().is_success(), "bad response");
    let mut page = String::new();
    r.take(MAX + 1).read_to_string(&mut page)?;
    ensure!(page.len() <= MAX as usize, "response too large");
    Ok(page)
}
// The plan embeds repeated JS templates. Parse only primary-program course nodes;
// never run the returned scripts or interpolate them into the shell.
fn requirements(html: &str) -> Vec<(String, String, String)> {
    let re=regex::Regex::new(r"xfyqjd_id='([\w-]+)' leaf='true' sfmjd='1' xdlx='zx'[^\n]{1,180}?yqzdxf='([\d.]+)'\s*>([^<&]{1,180})").unwrap();
    let mut seen = std::collections::HashSet::new();
    re.captures_iter(html)
        .filter(|m| seen.insert(m[1].to_owned()))
        .map(|m| (m[1].to_owned(), m[3].trim().to_owned(), m[2].to_owned()))
        .collect()
}
pub fn read(cookies: Vec<CampusCookie>, params: &Value) -> Value {
    let service = params["service"].as_str().unwrap_or("");
    let gc = matches!(service, "catalog" | "registration");
    if !cookies.iter().any(|c| {
        c.valid()
            && [
                LOGIN,
                if service == "mydegree" {
                    "degree.gc.sjtu.edu.cn"
                } else if gc {
                    "coursesel.gc.sjtu.edu.cn"
                } else {
                    "i.sjtu.edu.cn"
                },
            ]
            .contains(&c.domain.trim_start_matches('.'))
    }) {
        return json!({"error":"请先登录 jAccount","status":"needs_login"});
    }
    let data = if matches!(service, "activities" | "second_class") {
        activity::get(&cookies, service)
    } else if service == "mydegree" {
        mydegree::report(&cookies)
    } else {
        Reader::new(cookies, gc).and_then(|r| match service {
            "registration" => r.registration(),
            "schedule" => r.timetable(params),
            "degree" => r.degree(),
            "catalog" => r.catalog(params),
            _ => anyhow::bail!("unknown service"),
        })
    };
    match data {
        Ok(v) => json!({"result":v}),
        Err(error) => {
            // Report only a category. A transport error can contain a private URL.
            let status = if let Some(http) = error.downcast_ref::<reqwest::Error>() {
                if http.is_timeout() {
                    "timeout"
                } else if http.is_connect() {
                    "offline"
                } else {
                    "unavailable"
                }
            } else {
                match error.to_string().as_str() {
                    "timeout" => "timeout",
                    "sign in required" | "login required" => "needs_login",
                    _ => "unavailable",
                }
            };
            json!({"error":"教务数据暂不可用，请检查校园登录或稍后重试。","status":status})
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn parses_primary_course_groups_once() {
        let row = "xfyqjd_id='g1' leaf='true' sfmjd='1' xdlx='zx'><p yqzdxf='4.5' >Math&nbsp;";
        assert_eq!(
            requirements(&format!("{row}{row}{}", row.replace("zx", "minor"))),
            vec![("g1".into(), "Math".into(), "4.5".into())]
        );
    }
    #[test]
    fn no_credentials_no_query() {
        assert_eq!(
            read(vec![], &json!({"service":"degree"}))["status"],
            "needs_login"
        );
    }
    #[test]
    #[ignore = "requires an explicitly selected, authorized campus profile"]
    fn live_student_reads() {
        let path = std::env::var("GESUS_READ_ONLY_PROFILE").unwrap();
        let vault = crate::credentials::CredentialVault::load(std::path::Path::new(&path));
        for service in ["mydegree", "registration", "schedule", "catalog", "degree"] {
            let v = read(
                vault.cookies.clone(),
                &json!({"service":service,"year":2026,"term":3,"search":"MATH"}),
            );
            let result = &v["result"];
            assert!(result.is_object(), "no response from {service}");
            match service {
                "schedule" => assert!(result["classes"].is_array()),
                "catalog" | "registration" => assert!(result["courses"].is_array()),
                "mydegree" => {
                    let groups = result["groups"].as_array().unwrap();
                    assert!(groups
                        .iter()
                        .any(|g| g["courses"].as_array().is_some_and(|v| !v.is_empty())));
                    assert!(
                        groups.iter().all(|g| (g["required"].is_number()
                            || g["name"] == "Not For Credit")
                            && g["counted"].is_number()),
                        "missing category figures"
                    );
                }
                _ => {
                    assert!(result["grades"].is_array());
                    let groups = result["plan"]["groups"]
                        .as_array()
                        .expect("no matching plan");
                    assert!(!groups.is_empty());
                    assert!(
                        groups.iter().all(|g| g["courses"].is_array()),
                        "partial program"
                    );
                }
            }
            eprintln!("{service} format verified");
        }
    }
}
