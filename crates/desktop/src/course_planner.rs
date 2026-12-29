//! Desktop UI only. The URL, verb, parameters and returned fields are fixed here.
//! Never forward credentials, student IDs, result records or a raw GC response.
use super::{text, CampusCookie, Reader, GC, LOGIN};
use anyhow::{bail, ensure, Context, Result};
use reqwest::{blocking::Client, redirect::Policy, Url};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::BTreeSet;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

enum Lookup<'a> {
    Rounds,
    Preview(&'a str),
    Periods,
    Occupied,
    Calendar(&'a str),
    Results(&'a str),
    Profile,
}

fn identifier(v: &Value) -> Result<&str> {
    v.as_str()
        .filter(|x| !x.trim().is_empty() && x.len() <= 180)
        .context("invalid key")
}

impl Lookup<'_> {
    fn url(&self) -> Result<Url> {
        let (path, params) = match self {
            Self::Rounds => ("tpm/findStudentElectTurns_ElectTurn", None),
            Self::Preview(id) => (
                "tpm/findLessonTasksPreview_ElectTurn",
                Some(json!({"electTurnId":id})),
            ),
            Self::Results(id) => (
                "tpm/findElectResult_ElectTurn",
                Some(json!({"electTurnId":id})),
            ),
            Self::Periods => ("tpm/findSections_LessonCalendar", None),
            Self::Occupied => (
                "tpm/findVirtualLessonCalendar_ElectTurn",
                Some(json!({"lessonTaskIds":"[]","removeLessonTaskIds":"[]"})),
            ),
            Self::Calendar(id) => (
                "tpm/findAll_LessonCalendar",
                Some(json!({"lessonTaskId":id})),
            ),
            Self::Profile => ("sys/globalInfoByVersion_Login", Some(json!({"version":""}))),
        };
        let mut url = Url::parse(&format!("{GC}/{path}.action"))?;
        if !matches!(self, Self::Preview(_) | Self::Profile) {
            url.query_pairs_mut().append_pair(
                "_t",
                &SystemTime::now()
                    .duration_since(UNIX_EPOCH)?
                    .as_millis()
                    .to_string(),
            );
        }
        if let Some(p) = params {
            url.query_pairs_mut()
                .append_pair("jsonString", &p.to_string());
        }
        if matches!(self, Self::Calendar(_)) {
            url.query_pairs_mut()
                .append_pair("start", "0")
                .append_pair("limit", "999")
                .append_pair("sort", r#"[{"property":"lessonDate","direction":"ASC"}]"#);
        }
        Ok(url)
    }
    fn get(&self, reader: &Reader) -> Result<Value> {
        let r = reader.gc_get(
            reader
                .client
                .get(self.url()?)
                .header("Referer", format!("{GC}/welcome.action"))
                .header("Accept", "application/json")
                .header("X-Requested-With", "XMLHttpRequest"),
        )?;
        if r.status().is_redirection() || matches!(r.status().as_u16(), 401 | 403) {
            bail!("sign in required")
        }
        ensure!(r.status().is_success(), "GC service unavailable");
        let body = text(r)?;
        if body.trim_start().starts_with('<') {
            bail!("sign in required")
        }
        Ok(serde_json::from_str(&body)?)
    }
}

const SECTION: &[&str] = &[
    "lessonTaskId",
    "courseId",
    "courseCode",
    "courseName",
    "courseNameEn",
    "termId",
    "termName",
    "lessonClassName",
    "lessonClassShortName",
    "lessonClassCode",
    "section",
    "teacherName",
    "teacherNameEn",
    "teachers",
    "totalCredit",
    "credit",
    "studentNum",
    "studiedStudentNum",
    "maxNum",
    "professionLimit",
];
const MEETING: &[&str] = &[
    "lessonTaskId",
    "termId",
    "lessonDate",
    "sectionBeginTime",
    "sectionEndTime",
    "adjustStatus",
    "shiftLessonDate",
    "classRoomName",
    "classroomName",
];

fn project(row: &Value, fields: &[&str]) -> Value {
    let mut out = json!({});
    for &key in fields {
        let v = &row[key];
        if v.is_number() || v.is_string() || v.is_boolean() {
            out[key] = v.clone();
        }
    }
    out
}
fn list(v: &Value) -> Result<&Vec<Value>> {
    v.as_array().context("missing records")
}
fn axes(v: &Value) -> Result<Value> {
    ensure!(v["success"] == true, "periods unavailable");
    let mut out = json!({});
    for part in ["am", "pm", "em"] {
        if let Some(rows) = v["data"]["sections"][part].as_array() {
            out[part] = Value::Array(
                rows.iter()
                    .map(|row| project(row, &["beginTime", "endTime"]))
                    .collect(),
            );
        }
    }
    Ok(json!({"success":true,"data":{"sections":out}}))
}
fn nonempty(v: &Value) -> Option<&str> {
    v.as_str().filter(|s| !s.is_empty())
}

// GC's studentId and the account userId are different identifiers. Compare
// each only with fields in the same namespace, never return either to the UI.
fn occupied(v: &Value, owner: Option<&str>) -> Result<(Value, Option<String>)> {
    ensure!(v["success"] != false, "calendar unavailable");
    let mut groups = json!({});
    let mut student = None;
    let fields = [SECTION, MEETING].concat();
    for key in ["studied", "draft", "elected", "drop"] {
        let rows = list(&v["data"][key])?;
        for r in rows {
            if let Some(id) = nonempty(&r["studentId"]) {
                ensure!(student.get_or_insert(id) == &id, "mixed calendars");
            }
            if let (Some(user), Some(id)) = (owner, nonempty(&r["userId"])) {
                ensure!(id == user, "session changed");
            }
        }
        groups[key] = Value::Array(rows.iter().map(|row| project(row, &fields)).collect());
    }
    Ok((json!({"data":groups}), student.map(str::to_owned)))
}
// Q15 may include older rounds, groups, unresolved records and duplicates.
// Only publish a task when Q07 assigns it exclusively to studied and all
// matching current-round results agree. A missing query is not zero courses.
fn confirmed(
    results: &Value,
    calendar: &Value,
    student: Option<&str>,
    owner: Option<&str>,
    round: &str,
    tasks: &[Value],
) -> Result<Vec<String>> {
    let term = &tasks.first().context("no tasks")?["termId"];
    let groups = &calendar["data"];
    let studied = list(&groups["studied"])?;
    let mut excluded = BTreeSet::new();
    for key in ["draft", "elected", "drop"] {
        for row in list(&groups[key])? {
            excluded.insert(identifier(&row["lessonTaskId"])?);
        }
    }
    let mut ok = BTreeSet::new();
    let mut students = student;
    let mut users = owner;
    for row in list(results)? {
        if nonempty(&row["electTurnId"]).is_some_and(|id| id != round)
            || nonempty(&row["termId"]).is_some_and(|id| id != term)
            || nonempty(&row["termName"]).is_some_and(|name| name != tasks[0]["termName"])
        {
            continue;
        }
        if let Some(id) = nonempty(&row["studentId"]) {
            ensure!(*students.get_or_insert(id) == id, "mixed students");
        }
        if let Some(id) = nonempty(&row["userId"]) {
            ensure!(*users.get_or_insert(id) == id, "mixed accounts");
        }
        let Some(key) = nonempty(&row["lessonTaskId"]) else {
            continue;
        };
        let Some(on_calendar) = studied
            .iter()
            .find(|r| r["lessonTaskId"] == key && r["termId"] == *term)
        else {
            continue;
        };
        let task = tasks
            .iter()
            .find(|r| r["lessonTaskId"] == key)
            .unwrap_or(on_calendar);
        if row["electStatus"] != "4"
            || nonempty(&row["courseId"]).is_some_and(|id| id != task["courseId"])
            || nonempty(&row["courseCode"]).is_some_and(|code| code != task["courseCode"])
            || !task["ifInWaitList"].is_null()
                && task["ifInWaitList"] != 0
                && task["ifInWaitList"] != "0"
        {
            excluded.insert(key);
        } else {
            ok.insert(key);
        }
    }
    Ok(ok
        .difference(&excluded)
        .map(|key| (*key).to_owned())
        .collect())
}
fn snapshot(reader: &Reader, round: &str) -> Result<Value> {
    let raw = Lookup::Preview(round).get(reader)?;
    let data = &raw["data"];
    if raw["success"] == true && data["lessonTasks"].as_array().is_some_and(Vec::is_empty) {
        return Ok(Value::Null);
    }
    ensure!(
        raw["success"] == true && data["electTurn"]["electTurnId"] == round,
        "invalid round"
    );
    let tasks = list(&data["lessonTasks"])?;
    let term = identifier(&tasks.first().context("empty")?["termId"])?;
    let axis = axes(&Lookup::Periods.get(reader)?)?;
    // A missing profile can still use the planner without restoring another user's plan.
    let profile = Lookup::Profile.get(reader).ok();
    let owner = profile
        .as_ref()
        .and_then(|v| identifier(&v["session"]["userId"]).ok());
    let scope = owner.map(|id| fingerprint(&[id, term, round]));
    let (existing, student) = Lookup::Occupied
        .get(reader)
        .and_then(|v| occupied(&v, owner))
        .unwrap_or_default();
    let enrolled = if existing.is_object() {
        Lookup::Results(round)
            .get(reader)
            .and_then(|v| confirmed(&v, &existing, student.as_deref(), owner, round, tasks))
            .ok()
    } else {
        None
    };
    let mut sections = Vec::new();
    for row in tasks {
        let mut item = project(row, SECTION);
        if let Some(key) = &scope {
            item["token"] = Value::String(fingerprint(&[key, identifier(&row["lessonTaskId"])?]));
        }
        sections.push(item);
    }
    Ok(
        json!({"scope":scope,"confirmed":enrolled,"axis":axis,"occupied":existing,"preview":{"success":true,"data":{"electTurn":{"electTurnId":round},"lessonTasks":sections}}}),
    )
}

fn fingerprint(parts: &[&str]) -> String {
    format!("{:x}", Sha256::digest(json!(parts).to_string().as_bytes()))
}
fn query(reader: &Reader, p: &Value) -> Result<Value> {
    match p["kind"].as_str() {
        Some("rounds") => {
            let rounds = Lookup::Rounds.get(reader)?;
            Ok(Value::Array(
                list(&rounds)?
                    .iter()
                    .map(|r| project(r, &["electTurnId", "electTurnName", "beginTime", "endTime"]))
                    .collect(),
            ))
        }
        Some("preview") => snapshot(reader, identifier(&p["round"])?),
        Some("calendar") => {
            let id = identifier(&p["section"])?;
            let raw = Lookup::Calendar(id).get(reader)?;
            ensure!(raw["success"] == true, "calendar unavailable");
            let rows = list(&raw["data"])?;
            let items = rows.iter().map(|r| project(r, MEETING)).collect::<Vec<_>>();
            Ok(json!({"success":true,"total":raw["total"],"data":items}))
        }
        _ => bail!("unknown lookup"),
    }
}
// A new login for every calendar read can invalidate the previous GC session.
// Share only the HTTP client within the current Gesus account and window group.
// Each command still has its own bounded request deadline.
#[derive(Clone, Default)]
pub(crate) struct Session {
    revision: u64,
    connection: Arc<Mutex<Option<Connection>>>,
}
struct Connection {
    since: Instant,
    client: Client,
}
impl Session {
    // Select the account on the UI thread, before dispatching a blocking
    // lookup. A stale worker can finish only against its original client.
    pub(crate) fn for_revision(&mut self, revision: u64) -> Self {
        if self.revision != revision {
            self.revision = revision;
            self.connection = Default::default();
        }
        self.clone()
    }

    fn lookup(&self, cookies: Vec<CampusCookie>, params: &Value) -> Result<Value> {
        ensure!(
            cookies.iter().any(|c| {
                c.valid()
                    && [LOGIN, "coursesel.gc.sjtu.edu.cn"]
                        .contains(&c.domain.trim_start_matches('.'))
            }),
            "sign in required"
        );
        let mut lock = self
            .connection
            .lock()
            .map_err(|_| anyhow::anyhow!("planner unavailable"))?;
        let reader = match lock.as_ref() {
            Some(c) if c.since.elapsed() < Duration::from_secs(600) => Reader {
                client: c.client.clone(),
                start: Instant::now(),
            },
            _ => {
                *lock = None;
                let r = Reader::new(cookies, true)?;
                *lock = Some(Connection {
                    since: r.start,
                    client: r.client.clone(),
                });
                r
            }
        };
        let value = query(&reader, params);
        if value.is_err() {
            *lock = None;
        }
        value
    }
    pub(crate) fn read(&self, cookies: Vec<CampusCookie>, params: &Value) -> Value {
        match self.lookup(cookies, params) {
            Ok(result) => json!({"result":result}),
            Err(e) if e.to_string() == "sign in required" => json!({"status":"needs_login"}),
            Err(e)
                if e.to_string() == "GC service unavailable" || e.to_string() == "bad response" =>
            {
                json!({"status":"gc_busy"})
            }
            Err(_) => json!({"status":"unavailable"}),
        }
    }
}

// Only course codes and numeric IDs cross the bridge. Never pass through an href.
fn course_directory(html: &str) -> Vec<Value> {
    let doc = scraper::Html::parse_document(html);
    let links = scraper::Selector::parse("a[href]").unwrap();
    doc.select(&links)
        .filter_map(|a| {
            let href = a.value().attr("href")?;
            let path = href.strip_prefix("https://gc.sjtu.edu.cn").unwrap_or(href);
            let id = path
                .strip_prefix("/academics/courses/courses-by-number/course-info/?id=")?
                .parse::<u32>()
                .ok()?;
            let label = a.text().collect::<String>();
            let code = label.split_once(" - ")?.0.trim();
            (id > 0 && !code.is_empty() && code.len() <= 48).then(|| json!({"id":id,"code":code}))
        })
        .take(5000)
        .collect()
}

fn lookup_atlas(p: &Value) -> Result<Value> {
    let client = Client::builder()
        .https_only(true)
        .redirect(Policy::none())
        .timeout(Duration::from_secs(5))
        .build()?;
    if p["directory"] == true {
        let page = text(
            client
                .get("https://gc.sjtu.edu.cn/academics/courses/courses-by-number/")
                .send()?,
        )?;
        return Ok(json!(course_directory(&page)));
    }
    let code = identifier(&p["code"])?;
    ensure!(
        code.len() <= 48
            && code
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b" -_.".contains(&b)),
        "invalid code"
    );
    let body: Value = serde_json::from_str(&text(
        client
            .get("https://atlas.gcers.org/api/courses/")
            .query(&[("code", code)])
            .send()?,
    )?)?;
    let rows = list(&body["results"])?
        .iter()
        .map(|r| project(r, &["id", "course_code", "review_count", "last_offered"]))
        .collect::<Vec<_>>();
    Ok(json!({"results":rows,"count":body["count"],"next":!body["next"].is_null()}))
}
pub(crate) fn atlas(p: &Value) -> Value {
    json!({"result":lookup_atlas(p).ok()})
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn directory_only_projects_official_numeric_course_links() {
        let links = course_directory(
            r#"<li><a href="/academics/courses/courses-by-number/course-info/?id=232">MATH1560J - Honors Calculus II</a></li>
           <a href="https://elsewhere.example/academics/courses/courses-by-number/course-info/?id=232">MATH1560J - Other</a>
           <a href="/academics/courses/courses-by-number/course-info/?id=bad">AI - Other</a>"#,
        );
        assert_eq!(links, vec![json!({"id":232,"code":"MATH1560J"})]);
    }

    #[test]
    fn a_new_account_does_not_queue_behind_the_previous_login() {
        let mut session = Session::default();
        let old = session.for_revision(7);
        // Simulate an in-progress portal request without opening a socket.
        let _request = old.connection.lock().unwrap();
        assert!(session.for_revision(7).connection.try_lock().is_err());
        let current = session.for_revision(8);
        assert!(
            current.connection.try_lock().is_ok(),
            "blocked by a previous account"
        );
        assert!(Arc::ptr_eq(
            &current.connection,
            &session.for_revision(8).connection
        ));
    }
    #[test]
    #[ignore = "requires an explicitly selected campus-enabled desktop profile"]
    fn live_planner_reads() {
        let profile = std::path::PathBuf::from(std::env::var("GESUS_READ_ONLY_PROFILE").unwrap());
        let settings: Value =
            serde_json::from_slice(&std::fs::read(profile.join("preferences.json")).unwrap())
                .unwrap();
        assert!(settings["campus_consent"] == true);
        let cookies = crate::credentials::CredentialVault::load(&profile).cookies;
        let session = Session::default();
        let lookup = |p: Value| {
            let response = session.read(cookies.clone(), &p);
            assert!(
                response["status"].is_null(),
                "{}: {}",
                p["kind"],
                response["status"]
            );
            response["result"].clone()
        };
        let rounds = lookup(json!({"kind":"rounds"}));
        let rows = list(&rounds).unwrap();
        if let Some(turn) = rows.first() {
            let data = lookup(json!({"kind":"preview","round":turn["electTurnId"]}));
            if data.is_null() {
                return;
            }
            let tasks = list(&data["preview"]["data"]["lessonTasks"]).unwrap();
            let studied = list(&data["occupied"]["data"]["studied"]).unwrap();
            let enrolled = list(&data["confirmed"]).unwrap();
            assert!(enrolled
                .iter()
                .all(|key| studied.iter().any(|r| r["lessonTaskId"] == *key)));
            let calendar = lookup(json!({"kind":"calendar","section":tasks[0]["lessonTaskId"]}));
            assert!(calendar["data"].is_array());
        }
    }
    #[test]
    fn gc_queries_are_fixed_and_only_read_current_occupancy() {
        let q = Lookup::Occupied.url().unwrap();
        assert_eq!(q.path(), "/tpm/findVirtualLessonCalendar_ElectTurn.action");
        let args = q.query_pairs().find(|(k, _)| k == "jsonString").unwrap().1;
        assert_eq!(
            serde_json::from_str::<Value>(&args).unwrap(),
            json!({"lessonTaskIds":"[]","removeLessonTaskIds":"[]"})
        );
        let q = Lookup::Calendar("a&url=other").url().unwrap();
        assert_eq!(q.host_str(), Some("coursesel.gc.sjtu.edu.cn"));
        assert_eq!(q.path(), "/tpm/findAll_LessonCalendar.action");
        assert!(!q.query_pairs().any(|(k, _)| k == "url"));
        assert_eq!(
            Session::default().read(vec![], &json!({"kind":"rounds"}))["status"],
            "needs_login"
        );
    }
    #[test]
    fn confirmation_requires_current_round_and_studied_without_pending() {
        let tasks =
            json!([{"termId":"t","termName":"Spring","lessonTaskId":"a","courseCode":"AI"}]);
        let calendar = json!({"data":{"studied":[
            {"lessonTaskId":"a","termId":"t"},{"lessonTaskId":"b","termId":"t"},
            {"lessonTaskId":"c","termId":"t"},{"lessonTaskId":"d","termId":"t"},
            {"lessonTaskId":"e","termId":"t"},{"lessonTaskId":"f","termId":"t"}
        ],"draft":[{"lessonTaskId":"b"}],"elected":[],"drop":[]}});
        let validate = |rows: &Value| {
            confirmed(
                rows,
                &calendar,
                Some("student"),
                Some("account"),
                "round",
                list(&tasks).unwrap(),
            )
        };
        let rows = json!([
            {"lessonTaskId":"a","electTurnId":"round","userId":"account","studentId":"student","electStatus":"4"},
            {"lessonTaskId":"a","electStatus":"4"},
            {"lessonTaskId":"b","electStatus":"4"},
            {"lessonTaskId":"c","electStatus":"4","electTurnId":"old"},
            {"lessonTaskId":"d","electStatus":"4","termId":"other"},
            {"lessonTaskId":"e","electStatus":"4"},{"lessonTaskId":"e","electStatus":"5"},
            {"lessonTaskId":"f","electStatus":"5"},
            {"lessonTaskId":"g","electStatus":"4"}
        ]);
        assert_eq!(validate(&rows).unwrap(), vec!["a"]);
        assert!(
            validate(&json!([{"lessonTaskId":"a","electStatus":"4","courseCode":"other"}]))
                .unwrap()
                .is_empty()
        );
        assert!(validate(&json!([{"userId":"student"}])).is_err());
        assert!(validate(&json!([{"studentId":"account"}])).is_err());
        assert!(validate(&Value::Null).is_err());
        assert_eq!(
            Lookup::Results("round").url().unwrap().path(),
            "/tpm/findElectResult_ElectTurn.action"
        );
    }
    #[test]
    fn private_fields_stay_in_reader() {
        let raw = json!({"data":{"studied":[{"studentId":"person","lessonTaskId":"a","private":"x"}],"draft":[],"drop":[],"elected":[]}});
        assert_eq!(
            occupied(&raw, Some("account")).unwrap().0["data"]["studied"],
            json!([{"lessonTaskId":"a"}])
        );
        let mut mixed = raw.clone();
        mixed["data"]["draft"] = json!([{"studentId":"different"}]);
        assert!(occupied(&mixed, Some("account")).is_err());
        assert_ne!(fingerprint(&["a", "t", "r"]), fingerprint(&["b", "t", "r"]));
    }
}
