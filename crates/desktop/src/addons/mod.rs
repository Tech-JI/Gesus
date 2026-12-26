use super::*;
use reqwest::Url;

fn login_site(url: &Url) -> Option<&'static str> {
    if url.scheme() != "https"
        || url.port().is_some()
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return None;
    }
    match url.host_str()? {
        "degree.gc.sjtu.edu.cn" => Some("degree"),
        "bpm.gc.sjtu.edu.cn" => Some("bpm"),
        "oc.sjtu.edu.cn" => Some("canvas"),
        "i.sjtu.edu.cn" => Some("academics"),
        "latex.sjtu.edu.cn" | "latex-en.sjtu.edu.cn" => Some("latex"),
        "jaccount.sjtu.edu.cn" => None,
        host if host.ends_with(".sjtu.edu.cn") => Some("other"),
        _ => None,
    }
}

fn run(frame: &Frame, script: &str) {
    frame.execute_java_script(Some(&CefString::from(script)), None, 0);
}

fn canvas(frame: &Frame, prefs: &Preferences) {
    let options = json!({
        "dashboard": prefs.canvas_dashboard && prefs.campus_consent == Some(true),
        "grades": prefs.canvas_grades,
        "en": prefs.language == "en-US",
        "theme": prefs.theme,
    });
    run(
        frame,
        &format!(
            "({})({options},{},{},{})",
            include_str!("canvas.js"),
            include_str!("grades.js"),
            include_str!("dashboard.js"),
            json!(include_str!("canvas.css"))
        ),
    );
}

pub(super) fn start(browser: Option<&mut Browser>, frame: &Frame) {
    if frame.is_main() == 0 {
        return;
    }
    let Some(browser) = browser else { return };
    let Ok(url) = Url::parse(&CefString::from(&frame.url()).to_string()) else {
        return;
    };
    if !matches!(url.scheme(), "http" | "https") {
        return;
    }
    with_engine(|e| {
        if e.bridge.private
            || !e.tabs.values().any(|t| {
                t.browser()
                    .is_some_and(|b| b.identifier() == browser.identifier())
            })
        {
            return;
        }
        let p = &e.prefs;
        if p.media_tools {
            run(frame, include_str!("detect.js"));
        }
        let Some(site) = login_site(&url) else { return };
        if p.quick_login && p.quick_login_sites.iter().any(|s| s == site) {
            run(
                frame,
                &format!("({})({})", include_str!("quick-login.js"), json!(site)),
            );
        }
        if site == "canvas" && (p.canvas_grades || (p.canvas_dashboard && e.campus_enabled())) {
            canvas(frame, p);
        }
    });
}

impl Engine {
    pub(super) fn refresh_canvas_addons(&self) {
        if self.bridge.private {
            return;
        }
        for frame in self
            .tabs
            .values()
            .filter_map(Tab::browser)
            .filter_map(|b| b.main_frame())
        {
            if CefString::from(&frame.url())
                .to_string()
                .starts_with("https://oc.sjtu.edu.cn/")
            {
                canvas(&frame, &self.prefs);
            }
        }
    }

    pub(super) fn update_addons(&self, previous: &Preferences) {
        if self.bridge.private {
            return;
        }
        let p = &self.prefs;
        if p.canvas_dashboard != previous.canvas_dashboard
            || p.canvas_grades != previous.canvas_grades
            || p.theme != previous.theme
            || p.language != previous.language
        {
            self.refresh_canvas_addons();
        }
        let stop_login = previous.quick_login
            && (!p.quick_login || previous.quick_login_sites != p.quick_login_sites);
        if !stop_login && p.media_tools == previous.media_tools {
            return;
        }
        for frame in self
            .tabs
            .values()
            .filter_map(Tab::browser)
            .filter_map(|b| b.main_frame())
        {
            let raw = CefString::from(&frame.url()).to_string();
            let Ok(url) = Url::parse(&raw) else {
                continue;
            };
            if !matches!(url.scheme(), "http" | "https") {
                continue;
            }
            if stop_login && login_site(&url).is_some() {
                run(
                    &frame,
                    "window.dispatchEvent(new Event('gesus:stop-login'))",
                );
            }
            if p.media_tools != previous.media_tools {
                run(
                    &frame,
                    if p.media_tools {
                        include_str!("detect.js")
                    } else {
                        "window.dispatchEvent(new Event('gesus:stop-media'))"
                    },
                );
            }
        }
    }

    pub(super) fn media_command(&mut self, id: u32, command: Command) {
        let p = &command.params;
        let Some(tab) = self.tabs.get(&id).filter(|t| {
            self.prefs.media_tools
                && self.active == id
                && t.window_id == self.current_window
                && gesus_core::allowed_url(&t.url)
                && p["revision"].as_u64() == Some(t.revision)
        }) else {
            let _ = command.reply.send(json!({"error":"inactive"}));
            return;
        };
        let action = strarg(p, "action");
        if action == "download" {
            let raw = strarg(p, "url");
            let host = tab.browser().and_then(|browser| browser.host());
            let Some(host) = host.filter(|_| raw.len() <= 16384 && gesus_core::allowed_url(raw))
            else {
                let _ = command.reply.send(json!({"error":"invalid"}));
                return;
            };
            host.start_download(Some(&CefString::from(raw)));
            let _ = command.reply.send(json!({"ok":true}));
            return;
        }
        let options = json!({"action":action,"id":p["id"],"value":p["value"]});
        let expression = if action == "scan" {
            format!(
                "({})({options}, {}, {})",
                include_str!("media.js"),
                include_str!("frames.js"),
                include_str!("hls.js")
            )
        } else {
            format!("window[Symbol.for('gesus.media')]?.({options})")
        };
        self.execute_cdp(
            id,
            "Runtime.evaluate",
            json!({
                "expression": expression, "returnByValue": true, "awaitPromise": true,
                "userGesture": matches!(action, "play" | "frames" | "hls")
            }),
            command.reply,
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_secure_campus_origins_can_select_a_provider() {
        for address in [
            "https://jaccount.sjtu.edu.cn/",
            "http://oc.sjtu.edu.cn/",
            "https://oc.sjtu.edu.cn:8080/",
            "https://oc.sjtu.edu.cn.attacker.org/",
            "https://notsjtu.edu.cn/",
        ] {
            assert_eq!(login_site(&Url::parse(address).unwrap()), None);
        }
        let mut with_credentials = Url::parse("https://i.sjtu.edu.cn/").unwrap();
        with_credentials.set_username("example").unwrap();
        assert_eq!(login_site(&with_credentials), None);
        for (host, site) in [
            ("degree.gc", "degree"),
            ("bpm.gc", "bpm"),
            ("i", "academics"),
            ("latex", "latex"),
            ("latex-en", "latex"),
            ("oc", "canvas"),
            ("pan", "other"),
        ] {
            assert_eq!(
                login_site(&Url::parse(&format!("https://{host}.sjtu.edu.cn/")).unwrap()),
                Some(site)
            );
        }
    }
}
