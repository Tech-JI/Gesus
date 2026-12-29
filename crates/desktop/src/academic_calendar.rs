//! Public sources only. Never reuse the authenticated academic client.
use anyhow::{ensure, Context, Result};
use base64::{engine::general_purpose::STANDARD, Engine};
use reqwest::{blocking::Client, redirect::Policy, Url};
use scraper::{Html, Selector};
use serde_json::{json, Value};
use std::{
    fs,
    io::{Read, Write},
    path::Path,
    time::Duration,
};
const GC: &str = "https://gc.sjtu.edu.cn/cn/academic-calendar/";
const JWC: &str = "https://jwc.sjtu.edu.cn/jxxl/bnxlst.htm";

fn discover(body: &str) -> Result<(u32, Url)> {
    let base = Url::parse(GC)?;
    let pattern = regex::Regex::new(
        r"(?i)^/wp-content/uploads/20\d\d/\d\d/[^/]*?(20\d\d)[-_](20\d\d)[^/]*\.pdf$",
    )?;
    let links = Selector::parse("a[href]").unwrap();
    Html::parse_document(body)
        .select(&links)
        .filter_map(|a| {
            let url = base.join(a.value().attr("href")?).ok()?;
            if url.origin() != base.origin()
                || !url.username().is_empty()
                || url.password().is_some()
                || url.query().is_some()
                || url.fragment().is_some()
            {
                return None;
            }
            let cap = pattern.captures(url.path())?;
            let year = cap[1].parse::<u32>().ok()?;
            (cap[2].parse::<u32>().ok()? == year + 1).then_some((year, url))
        })
        .max_by_key(|(year, url)| (*year, url.path().to_owned()))
        .context("No annual calendar")
}

fn get(client: &Client, url: &str, limit: u64) -> Result<Vec<u8>> {
    let mut bytes = Vec::new();
    client
        .get(url)
        .send()?
        .error_for_status()?
        .take(limit + 1)
        .read_to_end(&mut bytes)?;
    ensure!(bytes.len() as u64 <= limit, "Calendar too large");
    Ok(bytes)
}

const INDEX: &str = "https://www.sjtu.edu.cn/tg/index.html";

fn latest_notices(body: &str) -> Vec<(String, String)> {
    let links = Selector::parse("a[href][title]").unwrap();
    let title =
        regex::Regex::new(r"^上海交通大学关于20[0-9]{2}年(放假及调课安排|寒假工作安排)的通知$")
            .unwrap();
    let path = regex::Regex::new(r"^/tg/20[0-9]{6}/[0-9]{4,10}\.html$").unwrap();
    let mut result = std::collections::BTreeMap::new();
    for a in Html::parse_document(body).select(&links) {
        let name = a.value().attr("title").unwrap().trim();
        let href = a.value().attr("href").unwrap();
        if !path.is_match(href) {
            continue;
        }
        if let Some(cap) = title.captures(name) {
            let entry = result
                .entry(cap[1].to_owned())
                .or_insert((String::new(), String::new()));
            if href > entry.0.as_str() {
                *entry = (href.to_owned(), name.to_owned());
            }
        }
    }
    result.into_values().collect()
}
fn notice(client: &Client, path: &str, title: &str) -> Result<Value> {
    let source = format!("https://www.sjtu.edu.cn{path}");
    let page = Html::parse_document(&String::from_utf8(get(client, &source, 500_000)?)?);
    let read = |selector: &str| -> String {
        page.select(&Selector::parse(selector).unwrap())
            .flat_map(|node| node.text())
            .collect::<String>()
            .split_whitespace()
            .collect()
    };
    ensure!(
        read("#ivs_title").starts_with(title),
        "Notice title changed"
    );
    let body = read(".Article_content");
    ensure!(
        body.len() < 12000 && body.contains("特此通知"),
        "Incomplete notice"
    );
    Ok(json!({"source":source,"title":title,"published":read("#ivs_date"),"body":body}))
}

pub(super) fn query(profile: &Path, method: &str, p: &Value) -> Result<Value> {
    let path = profile.join("academic-calendar-v1.json");
    match method {
        "academicCalendar.cache" => Ok(
            json!({"cache":fs::read(path).ok().and_then(|v|serde_json::from_slice::<Value>(&v).ok())}),
        ),
        "academicCalendar.save" => {
            let body = serde_json::to_vec(&p["cache"])?;
            ensure!(body.len() < 128 * 1024, "Invalid cache");
            let mut tmp = tempfile::NamedTempFile::new_in(profile)?;
            tmp.write_all(&body)?;
            tmp.persist(path)?;
            Ok(json!({"saved":true}))
        }
        "academicCalendar.refresh" | "academicCalendar.notices" => {
            ensure!(
                gesus_core::Preferences::load(&profile.join("preferences.json"))?.campus_consent
                    == Some(true),
                "Campus services disabled"
            );
            let client = Client::builder()
                .https_only(true)
                .redirect(Policy::none())
                .timeout(Duration::from_secs(10))
                .build()?;
            if method == "academicCalendar.notices" {
                let body = String::from_utf8(get(&client, INDEX, 500_000)?)?;
                let notices = latest_notices(&body)
                    .into_iter()
                    .map(|(path, title)| notice(&client, &path, &title))
                    .collect::<Result<Vec<_>>>()?;
                return Ok(json!({"notices":notices}));
            }
            let (year, url) = discover(&String::from_utf8(get(&client, GC, 1_000_000)?)?)?;
            let pdf = get(&client, url.as_str(), 4_000_000)?;
            ensure!(pdf.starts_with(b"%PDF-"), "Expected PDF");
            // JWC's index only confirms publication, never infer class days from it.
            let listed = get(&client, JWC, 1_000_000).is_ok_and(|v| {
                String::from_utf8_lossy(&v).contains(&format!("{year}-{}学年校历", year + 1))
            });
            Ok(
                json!({"source":url.as_str(),"year":year,"pdf":STANDARD.encode(pdf),"listed":listed}),
            )
        }
        _ => anyhow::bail!("Unknown calendar command"),
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn annual_notices_are_scoped_and_versioned() {
        let body = r#"<a href="/tg/20261210/228451.html" title="上海交通大学关于2027年放假及调课安排的通知"></a>
    <a href="/tg/20251126/217243.html" title="上海交通大学关于2026年放假及调课安排的通知"></a>
    <a href="//example.org/tg/20271210/123456.html" title="上海交通大学关于2028年放假及调课安排的通知"></a>
    <a href="/tg/20260309/220156.html" title="上海交通大学关于建校130周年校庆放假及调课安排的通知"></a>"#;
        let links = latest_notices(body);
        assert_eq!(links.len(), 1);
        assert_eq!(links[0].0, "/tg/20261210/228451.html");
    }
    #[test]
    fn selects_latest_official_annual_pdf() {
        let body = r#"<a href="/wp-content/uploads/2026/12/ACADEMIC-CALENDAR-2026-2027.pdf"></a>
 <a href="https://gc.sjtu.edu.cn.evil.org/wp-content/uploads/2027/01/2027-2028.pdf"></a>
 <a href="/wp-content/uploads/2027/07/2027-2030.pdf"></a>
 <a href="/wp-content/uploads/2024/10/ACADEMIC-CALENDAR-2024-2025.pdf"></a>"#;
        assert_eq!(discover(body).unwrap().0, 2026);
        assert!(discover("<html>login</html>").is_err());
    }
}
