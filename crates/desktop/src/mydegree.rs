//! Read the current student's rendered report. No PDF, account actions or arbitrary URLs.
use super::*;
use scraper::{ElementRef, Html, Selector};
const HOST: &str = "degree.gc.sjtu.edu.cn";
const REPORT: &str = "https://degree.gc.sjtu.edu.cn/student/my_report";
fn fields(url: &Url) -> Vec<(String, String)> {
    let mut a: Vec<_> = url
        .query_pairs()
        .map(|(k, v)| (k.into_owned(), v.into_owned()))
        .collect();
    a.sort();
    a
}
fn authorize(entry: &Url, target: &Url) -> bool {
    target.scheme() == "https"
        && target.host_str() == Some(LOGIN)
        && target.port().is_none()
        && target.path() == "/oauth2/authorize"
        && target.username().is_empty()
        && target.password().is_none()
        && fields(entry) == fields(target)
}
fn read_report(s: &Client) -> Result<Value> {
    parse(&text(s.get(REPORT).send()?)?)
}
pub(super) fn report(cookies: &[CampusCookie]) -> Result<Value> {
    let jar = Arc::new(Jar::default());
    for c in cookies
        .iter()
        .filter(|c| c.valid() && [HOST, LOGIN].contains(&c.domain.trim_start_matches('.')))
    {
        jar.add_cookie_str(&c.header(), &Url::parse(&c.url())?);
    }
    let client = Client::builder()
        .cookie_provider(jar)
        .https_only(true)
        .no_proxy()
        .user_agent(crate::USER_AGENT)
        .timeout(Duration::from_secs(5))
        .redirect(reqwest::redirect::Policy::none())
        .build()?;
    if let Ok(v) = read_report(&client) {
        return Ok(v);
    }
    let auth = client
        .get("https://degree.gc.sjtu.edu.cn/jaccountauth")
        .send()?;
    let entry = Url::parse(
        auth.headers()
            .get("location")
            .context("login unavailable")?
            .to_str()?,
    )?;
    ensure!(
        entry.as_str().split('?').next()
            == Some("http://111.186.58.57:5001/proxy/jaccount/oauth2/authorize")
            && entry.query_pairs().all(|(k, _)| matches!(
                k.as_ref(),
                "response_type" | "scope" | "state" | "client_id" | "redirect_uri"
            ))
            && entry
                .query_pairs()
                .any(|(k, v)| k == "redirect_uri"
                    && v == "http://degree.gc.sjtu.edu.cn/jaccountauth/"),
        "unexpected authorization handoff"
    );
    // Isolate this public redirect completely. Never use the authenticated client on HTTP.
    let redirect = Client::builder()
        .no_proxy()
        .timeout(Duration::from_secs(4))
        .redirect(reqwest::redirect::Policy::none())
        .build()?
        .get(entry.clone())
        .send()?;
    let mut url = Url::parse(
        redirect
            .headers()
            .get("location")
            .context("redirect missing")?
            .to_str()?,
    )?;
    ensure!(authorize(&entry, &url), "authorization redirect changed");
    for _ in 0..8 {
        let callback = url.host_str() == Some(HOST) && url.path() == "/jaccountauth/";
        ensure!(
            (callback || url.host_str() == Some(LOGIN))
                && url.port().is_none()
                && url.username().is_empty()
                && url.password().is_none(),
            "invalid destination"
        );
        if callback {
            url.set_scheme("https")
                .map_err(|_| anyhow::anyhow!("invalid scheme"))?;
        }
        let r = client.get(url.clone()).send()?;
        if callback {
            return read_report(&client);
        }
        ensure!(r.status().is_redirection(), "login required");
        url = url.join(
            r.headers()
                .get("location")
                .context("redirect missing")?
                .to_str()?,
        )?;
    }
    anyhow::bail!("login expired")
}
fn selector(s: &str) -> Selector {
    Selector::parse(s).expect("static report selector")
}
fn label(el: ElementRef) -> String {
    el.text()
        .flat_map(|s| s.split_whitespace())
        .collect::<Vec<_>>()
        .join(" ")
}
fn parse(html: &str) -> Result<Value> {
    let doc = Html::parse_document(html);
    let root = doc
        .select(&selector(".student-report"))
        .next()
        .context("missing report")?;
    let field = |prefix: &str| {
        root.select(&selector("td > span.label"))
            .find(|e| label(*e).starts_with(prefix))
            .and_then(|e| ElementRef::wrap(e.parent()?))
            .map(label)
            .and_then(|v| v.split_once(':').map(|(_, n)| n.trim().to_string()))
    };
    let mut groups = vec![];
    for table in root.select(&selector("table.holder")) {
        let name = label(
            table
                .select(&selector(".category_name"))
                .next()
                .context("missing group")?,
        );
        let details = table
            .select(&selector(".credit-details"))
            .next()
            .context("missing credits")?;
        let numbers = details
            .select(&selector("td > span.label"))
            .filter_map(|x| ElementRef::wrap(x.parent()?))
            .map(label)
            .map(|v| {
                v.split_once(':')
                    .and_then(|(_, n)| n.trim().parse::<f64>().ok())
            })
            .collect::<Vec<_>>();
        let (required, counted) = match numbers.as_slice() {
            [Some(r), Some(c)] => (Some(*r), *c),
            [Some(c)] if name == "Not For Credit" => (None, *c),
            _ => anyhow::bail!("unexpected credit format"),
        };
        let issues = details
            .select(&selector("li"))
            .map(label)
            .collect::<Vec<_>>();
        let mut courses = vec![];
        for row in table.select(&selector(".row-course")) {
            let cells = row.select(&selector("td")).map(label).collect::<Vec<_>>();
            if let [code, title, credits, grade] = cells.as_slice() {
                courses.push(json!({"code":code,"title":title,"credits":credits,"grade":grade}))
            }
        }
        groups.push(json!({"name":name,"required":required,"counted":counted,"issues":issues,"courses":courses,"sufficient":!details.value().classes().any(|v|v=="not-sufficient")}));
    }
    ensure!(!groups.is_empty(), "no categories");
    Ok(json!({"groups":groups,"updated":field("Update:"),"gpa":field("GPA:")}))
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn report_omits_identity_and_preserves_conditions() {
        let r=parse(r#"<div class="student-report"><table><tr><td><span class="label">ID:</span>PrivateStudent</td></tr></table><table class="holder"><tr><th class="category_name">Core</th></tr><tr><td class="credit-details not-sufficient"><table><tr><td><span class="label">Credit Required:</span>8</td><td><span class="label">In Progress and Earned:</span>.5</td></tr></table><ul><li>Choose one</li></ul></td></tr><tr class="row-course"><td>X</td><td>Test</td><td>.5</td><td>A</td></tr></table></div>"#).unwrap();
        assert!(!r.to_string().contains("PrivateStudent"));
        assert_eq!(r["groups"][0]["counted"], 0.5);
        assert_eq!(r["groups"][0]["courses"][0]["grade"], "A");
        assert_eq!(r["groups"][0]["issues"][0], "Choose one");
    }
    #[test]
    fn handoff_must_preserve_authorization() {
        let a = Url::parse("http://example.test/?state=x").unwrap();
        assert!(!authorize(
            &a,
            &Url::parse("https://jaccount.sjtu.edu.cn/oauth2/authorize?state=y").unwrap()
        ));
        assert!(!authorize(
            &a,
            &Url::parse("https://example.test/oauth2/authorize?state=x").unwrap()
        ));
    }
}
