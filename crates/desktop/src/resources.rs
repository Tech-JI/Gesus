//! Serve only named resources Chromium already knows about in this document.
use super::*;
use std::hash::{DefaultHasher, Hash, Hasher};
pub(super) enum Read {
    Standard,
    AddonStatus(u32, u64),
    Prepaint(u32, i32, &'static str),
    Image(u32, u64, i32),
    Enable(u32, Option<String>, usize),
    Tree(u32, Option<String>, usize),
    Content(usize),
}
pub(super) fn complete(e: &mut Engine, p: Pending, success: bool, value: Json) {
    if let Read::Image(tab, revision, command) = p.read {
        let source = value["result"]["value"]
            .as_str()
            .filter(|_| success)
            .unwrap_or_default();
        navigation::finish_hit(tab, revision, command, source);
        return;
    }
    let answer = if !success || !value["exceptionDetails"].is_null() {
        json!({"error":value["message"].as_str().unwrap_or("页面不可用或内容已过期，请重新读取页面。")})
    } else {
        match p.read {
            Read::Image(..) => unreachable!(),
            Read::Prepaint(id, bid, mode) => {
                if let (Some(tab), Some(identifier)) = (
                    e.tabs
                        .get_mut(&id)
                        .filter(|t| t.browser().is_some_and(|b| b.identifier() == bid)),
                    value["identifier"].as_str(),
                ) {
                    tab.prepaint = Some(addons::prepaint::Script {
                        mode,
                        identifier: identifier.to_owned(),
                    });
                    e.sync_canvas_style(id);
                }
                return;
            }
            Read::AddonStatus(id, revision) => {
                let report = &value["result"]["value"];
                if e.tabs.get(&id).is_some_and(|tab| {
                    e.is_active_tab(tab)
                        && tab.revision == revision
                        && report["href"].as_str() == Some(tab.url.as_str())
                }) {
                    json!({"result":report["statuses"]})
                } else {
                    json!({"error":"stale document"})
                }
            }
            Read::Enable(tab, key, offset) => {
                e.read_cdp(
                    tab,
                    "Page.getResourceTree",
                    json!({}),
                    p.reply,
                    Read::Tree(tab, key, offset),
                );
                return;
            }
            Read::Standard => {
                if value["result"]["value"].is_null() {
                    json!({"result":value})
                } else {
                    json!({"result":value["result"]["value"]})
                }
            }
            Read::Content(offset) => {
                let body = value["content"].as_str().unwrap_or_default();
                let part = body.chars().skip(offset).take(65536).collect::<String>();
                let end = offset + part.chars().count();
                json!({"result":{"content":part,"base64":value["base64Encoded"],"offset":offset,"next":(end<body.chars().count()).then_some(end)}})
            }
            Read::Tree(tab, wanted, offset) => {
                let tree = &value["frameTree"];
                let frame = &tree["frame"];
                let origin = frame["url"]
                    .as_str()
                    .and_then(|s| reqwest::Url::parse(s).ok())
                    .map(|u| u.origin());
                let mut list = vec![];
                for r in std::iter::once(frame)
                    .chain(tree["resources"].as_array().into_iter().flatten())
                    .take(1000)
                {
                    let Some(raw) = r["url"].as_str() else {
                        continue;
                    };
                    let Ok(mut url) = reqwest::Url::parse(raw) else {
                        continue;
                    };
                    if !matches!(url.scheme(), "http" | "https")
                        || !url.username().is_empty()
                        || url.password().is_some()
                    {
                        continue;
                    }
                    let mut h = DefaultHasher::new();
                    (tab, &frame["loaderId"], raw).hash(&mut h);
                    let key = format!("{:016x}", h.finish());
                    let readable = origin.as_ref() == Some(&url.origin());
                    if readable && wanted.as_deref() == Some(&key) {
                        e.read_cdp(
                            tab,
                            "Page.getResourceContent",
                            json!({"frameId":frame["id"],"url":raw}),
                            p.reply,
                            Read::Content(offset),
                        );
                        return;
                    }
                    url.set_query(None);
                    url.set_fragment(None);
                    list.push(json!({"ref":key,"url":url.as_str(),"type":r["type"].as_str().unwrap_or("Document"),"mime":r["mimeType"],"readable":readable}));
                }
                if wanted.is_some() {
                    json!({"error":"资源已过期或不属于当前网页来源"})
                } else {
                    json!({"result":{"resources":list}})
                }
            }
        }
    };
    let _ = p.reply.send(answer);
}
