//! Optional search completions. This client is independent of all CEF profiles,
//! including cookies, referrers, history, bookmarks and campus credentials.
use crate::server::Command;
use reqwest::{blocking::Client, redirect::Policy, Url};
use serde_json::{json, Value};
use std::{
    io::Read,
    sync::{
        atomic::{AtomicUsize, Ordering},
        OnceLock,
    },
    time::Duration,
};

const MAX_RESPONSE: u64 = 65536;
static BUSY: AtomicUsize = AtomicUsize::new(0);
static CLIENT: OnceLock<Option<Client>> = OnceLock::new();

fn endpoint(engine: &str, input: &str) -> Option<Url> {
    let q = input.trim();
    if !(2..=80).contains(&q.chars().count())
        || q.to_ascii_lowercase().starts_with("localhost")
        || !q
            .chars()
            .all(|c| c.is_alphanumeric() || matches!(c, ' ' | '-' | '\''))
        || !q.chars().any(char::is_alphabetic)
        || q.split_whitespace()
            .any(|word| word.len() >= 24 && word.is_ascii())
    {
        return None;
    }
    let (base, key) = match engine {
        "google" => (
            "https://suggestqueries.google.com/complete/search?client=firefox",
            "q",
        ),
        "baidu" => ("https://www.baidu.com/sugrec?prod=pc", "wd"),
        "bing" => ("https://www.bing.com/qsonhs.aspx?type=cb", "q"),
        _ => return None,
    };
    let mut url = Url::parse(base).ok()?;
    url.query_pairs_mut().append_pair(key, q);
    Some(url)
}

fn extract(engine: &str, data: &Value) -> Vec<String> {
    let mut out = Vec::new();
    let mut add = |v: &Value| {
        if let Some(q) = v
            .as_str()
            .map(str::trim)
            .filter(|s| !s.is_empty() && s.len() <= 256 && !s.chars().any(char::is_control))
        {
            if out.len() < 6 && !out.iter().any(|s| s == q) {
                out.push(q.to_owned());
            }
        }
    };
    match engine {
        "bing" => {
            for group in data["AS"]["Results"].as_array().into_iter().flatten() {
                if group["Type"] == "AS" {
                    for row in group["Suggests"].as_array().into_iter().flatten() {
                        add(&row["Txt"]);
                    }
                }
            }
        }
        "baidu" => {
            for row in data["g"].as_array().into_iter().flatten() {
                add(&row["q"]);
            }
        }
        "google" => {
            for row in data[1].as_array().into_iter().flatten() {
                add(row);
            }
        }
        _ => {}
    }
    out
}

fn request(url: Url, engine: &str) -> Option<Vec<String>> {
    let client = CLIENT
        .get_or_init(|| {
            Client::builder()
                .timeout(Duration::from_millis(1800))
                .redirect(Policy::none())
                .user_agent(crate::USER_AGENT)
                .build()
                .ok()
        })
        .as_ref()?;
    let response = client.get(url).send().ok()?.error_for_status().ok()?;
    let mut bytes = Vec::new();
    response
        .take(MAX_RESPONSE + 1)
        .read_to_end(&mut bytes)
        .ok()?;
    if bytes.len() as u64 > MAX_RESPONSE {
        return None;
    }
    Some(extract(engine, &serde_json::from_slice(&bytes).ok()?))
}

pub fn complete(command: Command, engine: &str) {
    let url = command.params["query"]
        .as_str()
        .and_then(|q| endpoint(engine, q));
    let Some(url) = url.filter(|_| {
        BUSY.try_update(Ordering::Relaxed, Ordering::Relaxed, |n| {
            (n < 3).then_some(n + 1)
        })
        .is_ok()
    }) else {
        let _ = command.reply.send(json!({"terms":[]}));
        return;
    };
    let engine = engine.to_owned();
    let reply = command.reply.clone();
    if std::thread::Builder::new()
        .name("search-completions".into())
        .spawn(move || {
            let terms = request(url, &engine).unwrap_or_default();
            BUSY.fetch_sub(1, Ordering::Relaxed);
            let _ = reply.send(json!({"terms":terms}));
        })
        .is_err()
    {
        BUSY.fetch_sub(1, Ordering::Relaxed);
        let _ = command.reply.send(json!({"terms":[]}));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_plain_queries_to_configured_engines() {
        for q in [
            "a",
            "127.0.0.1",
            "http://test",
            "jaccount.sjtu.edu.cn",
            "a@example.edu",
            "x=y",
            "123456",
            "localhost",
            "private/file",
            "strange\ninput",
            "abcde01234567890123456789",
        ] {
            assert!(endpoint("bing", q).is_none(), "{q:?}");
        }
        assert!(endpoint("https://invalid/", "hello").is_none());
        let url = endpoint("bing", "龙宾楼").unwrap();
        assert_eq!(url.host_str(), Some("www.bing.com"));
        assert_eq!(url.query_pairs().last().unwrap().1, "龙宾楼");
    }
    #[test]
    fn parse_text_only() {
        assert_eq!(
            extract(
                "bing",
                &json!({"AS":{"Results":[{"Type":"VS","Suggests":[{"Txt":"ad"}]},{"Type":"AS","Suggests":[{"Txt":"bing"},{"Txt":"bing"},{"Txt":3}]}]}})
            ),
            vec!["bing"]
        );
        assert_eq!(
            extract("baidu", &json!({"g":[{"q":" 交大 "},{"q":"x\ry"}]})),
            vec!["交大"]
        );
        assert_eq!(
            extract("google", &json!(["x", ["one", "two", null]])),
            vec!["one", "two"]
        );
        assert!(extract("bing", &Value::Null).is_empty());
    }
}
