use anyhow::{anyhow, Context, Result};
use serde_json::{json, Value};
use std::{
    fs,
    io::Read,
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc, Arc,
    },
    time::Duration,
};
use tiny_http::{Header, Method, Response, Server, StatusCode};
#[path = "academic_calendar.rs"]
mod academic_calendar;
include!(concat!(env!("OUT_DIR"), "/assets.rs"));
pub struct Command {
    pub method: String,
    pub params: Value,
    pub reply: mpsc::Sender<Value>,
    pub external: bool,
}
#[derive(Clone)]
pub struct Bridge {
    pub private: bool,
    pub url: String,
    pub token: String,
    pub shell_url: String,
    pub profile: PathBuf,
    pub enabled: Arc<AtomicBool>,
    pub stop: Arc<AtomicBool>,
}
pub fn profile_dir() -> Result<PathBuf> {
    gesus_core::profile_dir()
}
fn header(n: &str, v: &str) -> Header {
    Header::from_bytes(n, v).unwrap()
}
fn response(status: u16, data: Vec<u8>, mime: &str) -> Response<std::io::Cursor<Vec<u8>>> {
    Response::from_data(data)
        .with_status_code(StatusCode(status))
        .with_header(header("Content-Type", mime))
        .with_header(header("Cache-Control", "no-store"))
        .with_header(header("X-Content-Type-Options", "nosniff"))
        .with_header(header("X-Frame-Options", "DENY"))
        .with_header(header("Referrer-Policy", "no-referrer"))
}
pub fn start(
    tx: mpsc::Sender<Command>,
    enabled: bool,
    profile: PathBuf,
    private: bool,
) -> Result<Bridge> {
    fs::create_dir_all(&profile)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&profile, fs::Permissions::from_mode(0o700))?;
    }
    let server = Server::http("127.0.0.1:0").map_err(|e| anyhow!(e.to_string()))?;
    let url = format!("http://{}", server.server_addr());
    let token = uuid::Uuid::new_v4().simple().to_string();
    let bridge = Bridge {
        private,
        // Chromium resolves *.localhost to loopback. Give app surfaces their own
        // host so webpage zoom for 127.0.0.1/localhost never rescales the chrome.
        shell_url: format!(
            "http://gesus.localhost:{}/session/{token}/index.html",
            server.server_addr().to_ip().unwrap().port()
        ),
        url,
        token,
        profile,
        enabled: Arc::new(AtomicBool::new(enabled)),
        stop: Arc::new(AtomicBool::new(false)),
    };
    if !private {
        let info =
            json!({"url":bridge.url,"token":bridge.token,"pid":std::process::id(),"protocol":1});
        let file = bridge.profile.join("control.json");
        fs::write(&file, serde_json::to_vec(&info)?)?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&file, fs::Permissions::from_mode(0o600))?;
        }
    }
    let b = bridge.clone();
    std::thread::spawn(move || {
        while !b.stop.load(Ordering::Relaxed) {
            if let Ok(Some(req)) = server.recv_timeout(Duration::from_millis(200)) {
                let tx = tx.clone();
                let b = b.clone();
                std::thread::spawn(move || handle(req, tx, b));
            }
        }
    });
    Ok(bridge)
}
fn handle(mut req: tiny_http::Request, tx: mpsc::Sender<Command>, b: Bridge) {
    let expected = b.url.trim_start_matches("http://");
    let ui_origin = b.shell_url.split("/session/").next().unwrap_or(&b.url);
    let ui_host = ui_origin.trim_start_matches("http://");
    let request_host = req
        .headers()
        .iter()
        .find(|h| h.field.equiv("Host"))
        .map(|h| h.value.as_str())
        .unwrap_or("")
        .to_owned();
    let valid_host = req.headers().iter().any(|h| {
        h.field.equiv("Host") && (h.value.as_str() == expected || h.value.as_str() == ui_host)
    });
    let valid_origin = req
        .headers()
        .iter()
        .filter(|h| h.field.equiv("Origin"))
        .all(|h| h.value.as_str() == b.url || h.value.as_str() == ui_origin);
    if !valid_host || !valid_origin {
        let _ = req.respond(response(403, b"Forbidden".to_vec(), "text/plain"));
        return;
    }
    let path = req.url().split('?').next().unwrap_or("").to_owned();
    let prefix = format!("/session/{}/", b.token);
    if req.method() == &Method::Get && path.starts_with(&prefix) {
        let name = &path[prefix.len()..];
        let name = if name.is_empty() { "index.html" } else { name };
        if let Some(bytes) = asset(name) {
            let mime = if name.ends_with(".html") {
                "text/html; charset=utf-8"
            } else if name.ends_with(".js") {
                "text/javascript"
            } else if name.ends_with(".css") {
                "text/css"
            } else if name.ends_with(".svg") {
                "image/svg+xml"
            } else if name.ends_with(".woff2") {
                "font/woff2"
            } else if name.ends_with(".json") {
                "application/json"
            } else {
                "application/octet-stream"
            };
            let nonce = uuid::Uuid::new_v4().simple().to_string();
            let data = if name == "index.html" {
                String::from_utf8_lossy(bytes)
                    .replace(
                        "</head>",
                        &format!(
                            "<script nonce=\"{nonce}\">window.__GC_BOOT__={};</script></head>",
                            json!({"endpoint":format!("http://{request_host}"),"token":b.token})
                        ),
                    )
                    .into_bytes()
            } else {
                bytes.to_vec()
            };
            let r=response(200,data,mime).with_header(header("Content-Security-Policy",&format!("default-src 'self'; script-src 'self' 'nonce-{nonce}'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https: http:; font-src 'self'; connect-src 'self'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'")));
            let _ = req.respond(r);
            return;
        }
        let _ = req.respond(response(
            404,
            b"Asset not found. Build desktop UI first.".to_vec(),
            "text/plain",
        ));
        return;
    }
    if path != "/api" || req.method() != &Method::Post {
        let _ = req.respond(response(404, b"Not found".to_vec(), "text/plain"));
        return;
    }
    let authorized = req.headers().iter().any(|h| {
        (h.field.equiv("X-GC-Token") && h.value.as_str() == b.token)
            || (h.field.equiv("Authorization") && h.value.as_str() == format!("Bearer {}", b.token))
    });
    if !authorized {
        let _ = req.respond(response(401, b"Unauthorized".to_vec(), "text/plain"));
        return;
    }
    let mut body = String::new();
    let read = req.as_reader().take(1_048_577).read_to_string(&mut body);
    if read.is_err() || body.len() > 1_048_576 {
        let _ = req.respond(response(413, b"Request too large".to_vec(), "text/plain"));
        return;
    }
    let v: Value = match serde_json::from_str(&body) {
        Ok(v) => v,
        Err(_) => {
            let _ = req.respond(response(400, b"Invalid JSON".to_vec(), "text/plain"));
            return;
        }
    };
    let method = v["method"].as_str().unwrap_or("").to_owned();
    let external = v["external"].as_bool().unwrap_or(false);
    if b.private && (external || !crate::privacy::allowed_command(&method, &v["params"])) {
        let _ = req.respond(response(
            403,
            b"Unavailable in a private window".to_vec(),
            "text/plain",
        ));
        return;
    }
    if external && !b.enabled.load(Ordering::Relaxed) {
        let _ = req.respond(response(
            403,
            b"MCP is disabled in browser settings".to_vec(),
            "text/plain",
        ));
        return;
    }
    if !external && !b.private && method.starts_with("academicCalendar.") {
        let result = academic_calendar::query(&b.profile, &method, &v["params"])
            .unwrap_or_else(|_| json!({"error":"Calendar unavailable"}));
        let _ = req.respond(response(
            200,
            serde_json::to_vec(&result).unwrap(),
            "application/json",
        ));
        return;
    }
    if method == "dining.query" && !external {
        let result = read_dining(v["params"]["id"].as_u64());
        let _ = req.respond(response(
            200,
            serde_json::to_vec(&result).unwrap(),
            "application/json",
        ));
        return;
    }
    if method == "updates.check" {
        let repo = v["params"]["repository"].as_str().unwrap_or("");
        let result = check_update(repo);
        let _ = req.respond(response(
            200,
            serde_json::to_vec(&result).unwrap(),
            "application/json",
        ));
        return;
    }
    let (reply, rx) = mpsc::channel();
    if tx
        .send(Command {
            method,
            params: v["params"].clone(),
            reply,
            external,
        })
        .is_err()
    {
        return;
    }
    let result = rx
        .recv_timeout(Duration::from_secs(20))
        .unwrap_or_else(|_| json!({"error":"浏览器操作超时，请检查目标标签页"}));
    let _ = req.respond(response(
        200,
        serde_json::to_vec(&result).unwrap(),
        "application/json",
    ));
}
fn check_update(repo: &str) -> Value {
    if !gesus_core::valid_repository(repo) {
        return json!({"error":"请先设置发布仓库，格式为 owner/repository"});
    }
    let result = (|| -> Result<Value> {
        let client = reqwest::blocking::Client::builder()
            .timeout(Duration::from_secs(12))
            .user_agent(format!("Gesus/{}", gesus_core::VERSION))
            .build()?;
        let response = client
            .get(format!(
                "https://api.github.com/repos/{repo}/releases?per_page=100"
            ))
            .send()?;
        if response.status().as_u16() == 404 {
            return Ok(json!({"unavailable":true}));
        }
        let releases: Vec<Value> = response.error_for_status()?.json()?;
        let preview = gesus_core::preview_channel(gesus_core::VERSION);
        let latest = releases
            .iter()
            .filter(|r| {
                !r["draft"].as_bool().unwrap_or(true)
                    && (preview || !r["prerelease"].as_bool().unwrap_or(true))
            })
            .filter_map(|r| {
                gesus_core::release_version(r["tag_name"].as_str()?)
                    .ok()
                    .map(|v| (v, r))
            })
            .max_by(|a, b| a.0.cmp_precedence(&b.0));
        if let Some((_, release)) = latest {
            let tag = release["tag_name"].as_str().context("发布版本缺失")?;
            Ok(
                json!({"available":gesus_core::newer_release(gesus_core::VERSION,tag)?,"version":tag,"notes":release["body"],"url":release["html_url"],"assets":release["assets"],"channel":if preview{"preview"}else{"stable"}}),
            )
        } else {
            Ok(
                json!({"available":false,"empty":true,"version":gesus_core::VERSION,"channel":if preview{"preview"}else{"stable"}}),
            )
        }
    })();
    result.unwrap_or_else(|e| json!({"error":format!("更新检查失败：{e}")}))
}

pub(crate) fn read_dining(id: Option<u64>) -> Value {
    if id.is_some_and(|id| !(100..=800).contains(&id) || id % 100 != 0) {
        return json!({"error":"食堂编号无效"});
    }
    let result = (|| -> Result<Value, &'static str> {
        let client = reqwest::blocking::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_secs(8))
            .build()
            .map_err(|_| "unavailable")?;
        let endpoint = id
            .map(|id| format!("sub?id={id}"))
            .unwrap_or_else(|| "main".into());
        let r = client
            .get(format!(
                "https://campuslife.sjtu.edu.cn/api/jczs/{endpoint}"
            ))
            .send()
            .map_err(|e| {
                if e.is_timeout() {
                    "timeout"
                } else if e.is_connect() {
                    "offline"
                } else {
                    "unavailable"
                }
            })?;
        if !r.status().is_success() {
            return Err("unavailable");
        }
        let mut text = String::new();
        r.take(2_097_153)
            .read_to_string(&mut text)
            .map_err(|_| "unavailable")?;
        if text.len() > 2_097_152 {
            return Err("unavailable");
        }
        let data: Value = serde_json::from_str(&text).map_err(|_| "unavailable")?;
        if data["code"] != 0 {
            return Err("unavailable");
        }
        let result = if id.is_none() {
            json!(data["data"].as_array().ok_or("unavailable")?.iter().filter(|h|h["campus"]=="Minhang").map(|h|json!({"id":h["id"],"name":h["name"],"isOpen":h["isOpen"],"rate":h["rate"],"note":h["note"]})).collect::<Vec<_>>())
        } else {
            let d = &data["data"];
            json!({"scheduleStatus":d["scheduleStatus"],"scheduleDesc":d["scheduleDesc"],"subs":d["subs"].as_array().ok_or("unavailable")?.iter().map(|s|json!({"name":s["name"],"isOpen":s["isOpen"],"closeDesc":s["closeDesc"],"yesterday":s["ydaRates"].as_array().map(|rates|rates.iter().take(360).map(|p|json!({"time":p["time"],"rate":p["rate"]})).collect::<Vec<_>>()),"latest":s["curRates"].as_array().and_then(|rates|rates.last())})).collect::<Vec<_>>()})
        };
        Ok(
            json!({"result":result,"checked":std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default().as_millis() as u64}),
        )
    })();
    result.unwrap_or_else(
        |status| json!({"error":"当前无法获取食堂数据，请稍后重试。","status":status}),
    )
}
