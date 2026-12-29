//! Read-only activity discovery and second-classroom transcript, with separate sessions.
use super::*;
const ACT: &str = "https://activity.sjtu.edu.cn/api/v1";
const RECORD: &str = "https://dektcjd.sjtu.edu.cn";
struct Portal {
    client: Client,
    start: Instant,
}
impl Portal {
    fn new(cookies: &[CampusCookie]) -> Result<Self> {
        let jar = Arc::new(Jar::default());
        for c in cookies
            .iter()
            .filter(|c| c.valid() && c.domain.trim_start_matches('.') == LOGIN)
        {
            jar.add_cookie_str(&c.header(), &Url::parse(&c.url())?);
        }
        let client = Client::builder()
            .cookie_provider(jar)
            .https_only(true)
            .no_proxy()
            .user_agent(crate::USER_AGENT)
            .redirect(reqwest::redirect::Policy::none())
            .build()?;
        Ok(Self {
            client,
            start: Instant::now(),
        })
    }
    fn send(&self, req: reqwest::blocking::RequestBuilder) -> Result<Response> {
        let remaining = Duration::from_secs(17)
            .checked_sub(self.start.elapsed())
            .context("timeout")?;
        Ok(req.timeout(remaining.min(Duration::from_secs(6))).send()?)
    }
    fn json(&self, req: reqwest::blocking::RequestBuilder) -> Result<Value> {
        Ok(serde_json::from_str(&text(self.send(req)?)?)?)
    }
    fn login(&self, mut url: Url, activity: bool) -> Result<Option<String>> {
        for _ in 0..10 {
            ensure!(
                url.port().is_none() && url.username().is_empty() && url.password().is_none(),
                "invalid redirect"
            );
            if activity && url.origin() == Url::parse(ACT)?.origin() && url.path() == "/auth" {
                return Ok(url
                    .query_pairs()
                    .find(|(k, _)| k == "code")
                    .map(|(_, v)| v.into_owned()));
            }
            let transcript = !activity && url.host_str() == Some("dektcjd.sjtu.edu.cn");
            ensure!(
                url.host_str() == Some(LOGIN) || transcript,
                "unexpected origin"
            );
            if transcript && url.scheme() == "http" {
                url.set_scheme("https")
                    .map_err(|_| anyhow::anyhow!("invalid URL"))?;
            }
            let r = self.send(self.client.get(url.clone()))?;
            if r.status().is_redirection() {
                url = url.join(
                    r.headers()
                        .get("location")
                        .context("missing redirect")?
                        .to_str()?,
                )?;
            } else {
                ensure!(transcript && r.status().is_success(), "login required");
                return Ok(None);
            }
        }
        anyhow::bail!("redirect limit")
    }
    fn recent(&self) -> Result<Value> {
        let login = self.json(self.client.get(format!("{ACT}/login/url")))?;
        let code = self
            .login(
                Url::parse(login["data"].as_str().context("login URL")?)?,
                true,
            )?
            .context("sign in")?;
        let token = self.json(
            self.client
                .get(format!("{ACT}/login/token"))
                .query(&[("code", code)]),
        )?;
        let bearer = token["data"].as_str().context("token")?;
        let page = |index: usize, total: usize| -> Result<Value> {
            let v = self.json(
                self.client
                    .get(format!("{ACT}/activity/list/home"))
                    .bearer_auth(bearer)
                    .query(&[("page", index), ("page_size", 20), ("total", total)]),
            )?;
            ensure!(v["code"] == 200 && v["data"].is_array(), "activity feed");
            Ok(v)
        };
        let first = page(1, 1)?;
        let total = number(&first["total"]).context("activity count")?;
        let last = total.div_ceil(20);
        let mut items = vec![];
        let mut partial = false;
        for n in (1..=last).rev().take(6) {
            let v = if n == 1 {
                first.clone()
            } else {
                match page(n, total) {
                    Ok(v) => v,
                    Err(e) if items.is_empty() => return Err(e),
                    Err(_) => {
                        partial = true;
                        break;
                    }
                }
            };
            for x in v["data"].as_array().unwrap().iter().rev() {
                if let Some(id) = number(&x["id"]) {
                    items.push(json!({"id":id.to_string(),"name":x["name"],"sponsor":x["sponsor"],"place":x["address"],"time":x["activity_time"],"window":x["registration_time"],"capacity":x["person_num"],"taken":x["signed_up_num"]}));
                }
            }
        }
        Ok(json!({"items":items,"partial":partial}))
    }
    fn report(&self) -> Result<Value> {
        self.login(Url::parse(RECORD)?, false)?;
        let read = |path: &str| -> Result<Value> {
            let v = self.json(self.client.get(format!("{RECORD}{path}")))?;
            ensure!(
                v["errno"] == 0 && v["entities"][0].is_object(),
                "transcript"
            );
            Ok(v["entities"][0].clone())
        };
        let labor = read("/student/education/labor")?;
        let mut report = labor_summary(&labor)?;
        let other = read("/student/education/noLabor").unwrap_or_default();
        let practice = read("/voluntaryPracticeInfo/getInfo").unwrap_or_default();
        let honors = read("/personalHonor/getHonor").unwrap_or_default();
        report["sections"] = json!({
           "lectures":other["totalLectureCount"],"culture":other["totalCulturalActivityCount"],
           "volunteer":practice["totalVoluntaryCount"],"practice":practice["totalSocialPracticeCount"],
           "scholarships":honors["totalScholarshipNo"],"awards":honors["totalKechuangAwardNo"]
        });
        Ok(report)
    }
}
fn hours(v: &Value) -> Option<f64> {
    let n = v.as_f64().or_else(|| {
        v.as_str()?
            .trim()
            .trim_end_matches("学时")
            .trim()
            .parse()
            .ok()
    })?;
    (n.is_finite() && n >= 0.).then_some(n)
}
fn labor_summary(v: &Value) -> Result<Value> {
    let total = hours(&v["totalLaborEducationTime"]).context("hours unavailable")?;
    let records=v["studentLaborEducationDtos"].as_array().into_iter().flatten().map(|r|json!({
   "title":r["activityName"],"category":r["laborTypeDetail"],"hours":hours(&r["duration"]),"date":r["activeStartTime"]
 })).collect::<Vec<_>>();
    Ok(json!({"hours":total,"count":v["totalLaborEducationCount"],"records":records}))
}
pub(super) fn get(cookies: &[CampusCookie], service: &str) -> Result<Value> {
    let reader = Portal::new(cookies)?;
    if service == "activities" {
        reader.recent()
    } else {
        reader.report()
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn keeps_official_total_and_omits_identifiers() {
        let v=labor_summary(&json!({"totalLaborEducationTime":"9.5学时","studentLaborEducationDtos":[{"duration":"3学时","userId":"private"}]})).unwrap();
        assert_eq!(v["hours"], 9.5);
        assert_eq!(v["records"][0]["hours"], 3.0);
        assert!(!v.to_string().contains("private"));
        assert!(labor_summary(&json!({})).is_err());
    }
    #[test]
    #[ignore = "requires an explicitly selected signed-in profile"]
    fn live_activity_reads() {
        let path = std::env::var("GESUS_READ_ONLY_PROFILE").unwrap();
        let v = crate::credentials::CredentialVault::load(std::path::Path::new(&path));
        let report =
            get(&v.cookies, "second_class").unwrap_or_else(|_| panic!("transcript unavailable"));
        assert!(report["hours"].is_number());
        let feed =
            get(&v.cookies, "activities").unwrap_or_else(|_| panic!("activity list unavailable"));
        assert!(feed["items"]
            .as_array()
            .is_some_and(|items| !items.is_empty()));
    }
}
