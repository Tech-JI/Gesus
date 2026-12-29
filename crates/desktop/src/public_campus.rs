//! Fixed anonymous sources. No browser session, redirect or user-provided URL.
use anyhow::{ensure, Result};
use scraper::{Html, Selector};
use serde_json::{json, Value};
use std::{io::Read, time::Duration};

pub fn read(service: &str) -> Value {
    fetch(service)
        .map(|v| json!({"result":v}))
        .unwrap_or_else(|_| json!({"error":"Public feed unavailable"}))
}
fn fetch(service: &str) -> Result<Value> {
    let url = match service {
        "gc_events" => "https://events.gc.sjtu.edu.cn/",
        "gc_notices" => "https://gc.sjtu.edu.cn/cn/news/",
        "jwc_notices" => "https://jwc.sjtu.edu.cn/xwtg/tztg.htm",
        _ => anyhow::bail!("unknown source"),
    };
    let mut html = String::new();
    let response = reqwest::blocking::Client::builder()
        .https_only(true)
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(8))
        .user_agent(crate::USER_AGENT)
        .build()?
        .get(url)
        .header("Accept-Language", "zh-CN")
        .send()?;
    ensure!(response.status().is_success(), "response");
    response.take(2_097_153).read_to_string(&mut html)?;
    ensure!(html.len() <= 2_097_152, "page too large");
    let doc = Html::parse_document(&html);
    match service {
        "gc_events" => gc_events(&doc),
        _ => notices(&doc, service == "gc_notices"),
    }
}
fn selector(css: &str) -> Selector {
    Selector::parse(css).unwrap()
}
fn gc_events(doc: &Html) -> Result<Value> {
    let mut items = vec![];
    let mut partial = false;
    let link = selector("a[href^='/activities/']");
    let title = selector(".sjtu-card-title");
    let line = selector(".sjtu-card-line");
    let time = selector(".sjtu-card-time .tnum");
    let status = selector("[id^='student-activity-status-']");
    let cap = selector(".sjtu-card-cap");
    let digits = regex::Regex::new(r"(\d+)\s*/\s*(\d+)")?;
    for card in doc.select(&selector("article.sjtu-card")).take(100) {
        let field = |s: &Selector| {
            card.select(s)
                .next()
                .map(|e| e.text().collect::<String>().trim().to_string())
                .unwrap_or_default()
        };
        let id = card
            .select(&link)
            .next()
            .and_then(|e| e.attr("href"))
            .and_then(|p| p.strip_prefix("/activities/"))
            .unwrap_or("");
        let name = field(&title);
        if id.is_empty()
            || id.len() > 30
            || !id.bytes().all(|b| b.is_ascii_digit())
            || name.is_empty()
        {
            partial = true;
            continue;
        }
        let mut lines = card
            .select(&line)
            .filter(|e| {
                !e.value()
                    .classes()
                    .any(|c| matches!(c, "sjtu-card-time" | "sjtu-card-cap"))
            })
            .map(|e| e.text().collect::<String>().trim().to_string());
        let counts = field(&cap);
        let pair = digits.captures(&counts);
        let count = |i: usize| pair.as_ref()?.get(i)?.as_str().parse::<u32>().ok();
        let state = match field(&status).as_str() {
            "已结束" | "报名已截止" | "确认中" => "closed",
            "报名中" | "可报名" => "open",
            "已满" | "名额已满" => "full",
            _ => "info",
        };
        items.push(json!({"source":"gc","id":id,"name":name,"sponsor":lines.next(),"place":lines.next(),"time":[field(&time),null],"window":[null,null],"taken":count(1),"capacity":count(2),"registration":state}));
    }
    ensure!(
        !items.is_empty()
            || (!partial
                && doc
                    .select(&selector("#student-activity-empty:not(.hidden)"))
                    .next()
                    .is_some()),
        "unknown event page"
    );
    Ok(json!({"items":items,"partial":partial}))
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn event_page() {
        let parse = |s: &str| gc_events(&Html::parse_document(s));
        assert!(parse("<html>Login</html>").is_err());
        assert_eq!(
            parse("<div id='student-activity-empty'></div>").unwrap()["items"],
            json!([])
        );
        let rows=parse(r#"<article class="sjtu-card"><a href="/activities/227617947760201728"></a><h2 class="sjtu-card-title">A</h2><div class="sjtu-card-cap">26/60</div></article>"#).unwrap();
        assert_eq!(rows["items"][0]["id"], "227617947760201728");
        assert_eq!(rows["items"][0]["capacity"], 60);
    }
}

fn notices(doc: &Html, gc: bool) -> Result<Value> {
    let (row, anchor, summary) = if gc {
        ("article.et_pb_post", ".entry-title a", ".post-content p")
    } else {
        (".Newslist li", ".wz a", ".wz p")
    };
    let link = selector(anchor);
    let summary = selector(summary);
    let month = selector(".sj p");
    let day = selector(".sj h2");
    let college =
        regex::Regex::new(r"^https://gc\.sjtu\.edu\.cn/cn/(?:[\w-]+/)+(\d{4}-\d\d-\d\d)/(\d+)/$")?;
    let registrar = regex::Regex::new(
        r"^\.\./(?:content\.jsp\?urltype=news\.NewsContentUrl&wbtreeid=\d+&wbnewsid=|info/\d+/)(\d+)(?:\.htm)?$",
    )?;
    let mut rows = vec![];
    let mut partial = false;
    for item in doc.select(&selector(row)).take(60) {
        let field = |s: &Selector| {
            item.select(s)
                .next()
                .map(|e| e.text().collect::<String>().trim().to_string())
                .unwrap_or_default()
        };
        let title = field(&link);
        let href = item
            .select(&link)
            .next()
            .and_then(|a| a.attr("href"))
            .unwrap_or("");
        let record = if gc {
            college
                .captures(href)
                .map(|c| (href.to_owned(), c[1].to_owned(), c[2].to_owned()))
        } else {
            registrar.captures(href).map(|c| {
                (
                    format!("https://jwc.sjtu.edu.cn/{}", &href[3..]),
                    format!("{}-{:0>2}", field(&month).replace('.', "-"), field(&day)),
                    c[1].to_owned(),
                )
            })
        };
        if let Some((url, at, id)) = record.filter(|(_, at, _)| {
            !title.is_empty()
                && at.len() == 10
                && at.bytes().all(|b| b.is_ascii_digit() || b == b'-')
        }) {
            rows.push(json!({"url":url,"at":at,"id":id,"title":title,"text":field(&summary).chars().take(350).collect::<String>()}));
        } else {
            partial = true
        }
    }
    ensure!(!rows.is_empty(), "unrecognized notice list");
    Ok(json!({"items":rows,"partial":partial}))
}

#[cfg(test)]
mod notice_tests {
    use super::*;
    #[test]
    fn restrict_article_links() {
        let parse = |url: &str| {
            notices(
                &Html::parse_document(&format!(
                    r#"<article class="et_pb_post"><h4 class="entry-title"><a href="{url}">A</a></h4></article>"#
                )),
                true,
            )
        };
        assert!(parse("https://gc.sjtu.edu.cn/cn/spotlight-zh/2026-12-29/169088/").is_ok());
        assert!(parse("https://example.com/cn/spotlight-zh/2026-12-29/169088/").is_err());
        assert!(parse("javascript:alert(1)").is_err());
    }
}
