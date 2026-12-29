use super::*;
use reqwest::Url;
mod atlas;
pub(crate) mod prepaint;
pub(super) use atlas::AtlasFlow;
mod project;
mod reader;
mod status;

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
        "bpm.gc.sjtu.edu.cn" | "i.gc.sjtu.edu.cn" => Some("bpm"),
        "oc.sjtu.edu.cn" => Some("canvas"),
        "i.sjtu.edu.cn" => Some("academics"),
        "latex.sjtu.edu.cn" | "latex-en.sjtu.edu.cn" => Some("latex"),
        "atlas.gcers.org" => Some("atlas"),
        "jaccount.sjtu.edu.cn" => None,
        host if host.ends_with(".sjtu.edu.cn") => Some("other"),
        _ => None,
    }
}

fn run(frame: &Frame, script: &str) {
    frame.execute_java_script(Some(&CefString::from(script)), None, 0);
}

fn canvas(frame: &Frame, engine: &Engine) {
    let prefs = &engine.prefs;
    let share_photo = prefs.canvas_plus
        && prefs.canvas_theme
        && prefs.background == "photo"
        && !engine.photo.id.is_empty()
        && prefs.canvas_photo == engine.photo.id;
    let options = json!({
        "design": prefs.canvas_design,
        "dashboard": prefs.canvas_plus && prefs.canvas_dashboard && prefs.campus_consent == Some(true),
        "archive": prefs.canvas_plus && prefs.canvas_design.file_archive && engine.campus_enabled(),
        "grades": prefs.canvas_plus && prefs.canvas_grades,
        "en": prefs.language == "en-US",
        "theme": prefs.theme,
        "site": prefs.canvas_plus && prefs.canvas_theme,
        "accent": prefs.accent_color,
        "style": prefs.appearance_style,
        "background": prefs.background,
        "photo": share_photo.then_some(&engine.photo.data),
    });
    run(
        frame,
        &format!(
            "({})({options},{},{},{},{},{},{})",
            include_str!("canvas/canvas.js"),
            include_str!("canvas/grades.js"),
            include_str!("canvas/dashboard.js"),
            json!(include_str!("canvas/canvas.css")),
            crate::appearance::palette(),
            json!(include_str!("canvas/site.css")),
            include_str!("canvas/archive.js")
        ),
    );
}

// The booking sites navigate without replacing the document. Route checks also run on each client-side navigation.
fn booking_enabled(url: &Url, p: &Preferences) -> Option<bool> {
    login_site(url)?;
    let enabled = match url.host_str()? {
        "booking.gc.sjtu.edu.cn" => p.booking_rooms,
        "labbooking.gc.sjtu.edu.cn" => p.booking_labs,
        "libseat.sjtu.edu.cn" => p.booking_library,
        _ => return None,
    };
    Some(p.booking_plus && enabled)
}

fn booking(frame: &Frame, url: &Url, p: &Preferences, previous: Option<&Preferences>) {
    match booking_enabled(url, p) {
        None => return,
        Some(false) => {
            if previous.is_none_or(|old| booking_enabled(url, old) == Some(true)) {
                run(frame, "window[Symbol.for('gesus.booking.preload')]?.stop?.();window[Symbol.for('gesus.booking')]?.stop?.()");
            }
            return;
        }
        Some(true) => {}
    }
    run(
        frame,
        &format!(
            "({})({},{})",
            include_str!("booking/preload.js"),
            json!(p.theme),
            p.language == "en-US"
        ),
    );
    let library = url.host_str() == Some("libseat.sjtu.edu.cn");
    let (adapter, styles, site_styles) = if library {
        (
            include_str!("booking/library.js"),
            concat!(
                include_str!("booking/booking.css"),
                "\n",
                include_str!("booking/library.css")
            ),
            include_str!("booking/library-site.css"),
        )
    } else {
        (
            include_str!("booking/page.js"),
            include_str!("booking/booking.css"),
            include_str!("booking/site.css"),
        )
    };
    let options = json!({
        "en":p.language=="en-US","accent":p.accent_color,
        "theme":p.theme, "style":p.appearance_style,
        "background":if p.background=="photo" {"plain"} else {&p.background},
        "minutes":p.booking_duration, "free":p.booking_only_free, "stars":p.booking_stars_first
    });
    run(
        frame,
        &format!(
            "({})({options},{},{},{},{})",
            include_str!("booking/booking.js"),
            adapter,
            crate::appearance::palette(),
            json!(styles),
            json!(site_styles)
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
        e.apply_questionnaire(browser.identifier(), frame, &url);
        let p = &e.prefs;
        if p.media_tools {
            run(frame, include_str!("media/detect.js"));
        }
        project::apply(frame, &url, p, false);
        booking(frame, &url, p, None);
        reader::apply(frame, &url, p, None);
        let Some(site) = login_site(&url) else { return };
        prepaint::release_if_disabled(frame, &url, p);
        if p.quick_login && p.quick_login_sites.iter().any(|s| s == site) {
            let handler = if site == "atlas" {
                include_str!("atlas-login.js")
            } else {
                include_str!("quick-login.js")
            };
            let mode = if site == "atlas" {
                json!(p.atlas_auto_submit)
            } else {
                json!(site)
            };
            run(frame, &format!("({handler})({mode})"));
        }
        if site == "canvas" && e.canvas_enabled() {
            canvas(frame, e);
        }
    });
}

impl Engine {
    fn canvas_enabled(&self) -> bool {
        let p = &self.prefs;
        p.canvas_plus
            && (p.canvas_theme
                || p.canvas_grades
                || ((p.canvas_dashboard || p.canvas_design.file_archive) && self.campus_enabled()))
    }

    pub(super) fn refresh_canvas_addons(&mut self) {
        if self.bridge.private {
            return;
        }
        for id in self.tabs.keys().copied().collect::<Vec<_>>() {
            self.sync_canvas_style(id);
            let Some(frame) = self.tabs[&id].browser().and_then(|b| b.main_frame()) else {
                continue;
            };
            if CefString::from(&frame.url())
                .to_string()
                .starts_with("https://oc.sjtu.edu.cn/")
            {
                canvas(&frame, self);
            }
        }
    }

    pub(super) fn update_addons(&mut self, previous: &Preferences) {
        if self.bridge.private {
            return;
        }
        let p = &self.prefs;
        if p.project_plus != previous.project_plus
            || p.web_reader != previous.web_reader
            || p.theme != previous.theme
            || p.accent_color != previous.accent_color
            || p.appearance_style != previous.appearance_style
        {
            reader::refresh(self, previous);
        }
        if p.canvas_plus != previous.canvas_plus
            || p.canvas_design != previous.canvas_design
            || p.canvas_dashboard != previous.canvas_dashboard
            || p.canvas_grades != previous.canvas_grades
            || p.campus_consent != previous.campus_consent
            || p.canvas_theme != previous.canvas_theme
            || p.accent_color != previous.accent_color
            || p.appearance_style != previous.appearance_style
            || p.background != previous.background
            || p.canvas_photo != previous.canvas_photo
            || p.theme != previous.theme
            || p.language != previous.language
        {
            self.refresh_canvas_addons();
        }
        let p = &self.prefs;
        let refresh_project = p.project_plus != previous.project_plus
            || (p.project_plus
                && (p.theme != previous.theme
                    || p.language != previous.language
                    || p.accent_color != previous.accent_color
                    || p.appearance_style != previous.appearance_style));
        let refresh_booking = p.booking_plus != previous.booking_plus
            || p.booking_rooms != previous.booking_rooms
            || p.booking_labs != previous.booking_labs
            || p.booking_library != previous.booking_library
            || p.booking_duration != previous.booking_duration
            || p.booking_only_free != previous.booking_only_free
            || p.booking_stars_first != previous.booking_stars_first
            || p.theme != previous.theme
            || p.language != previous.language
            || p.accent_color != previous.accent_color
            || p.appearance_style != previous.appearance_style
            || p.background != previous.background;
        let stop_login = previous.quick_login
            && (!p.quick_login
                || previous.quick_login_sites != p.quick_login_sites
                || previous.atlas_auto_submit != p.atlas_auto_submit);
        if stop_login {
            for tab in self.tabs.values_mut() {
                tab.atlas_flow = Default::default();
            }
        }
        if !refresh_project
            && !refresh_booking
            && !stop_login
            && p.media_tools == previous.media_tools
        {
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
            if refresh_project {
                project::apply(&frame, &url, p, true);
            }
            if refresh_booking {
                booking(&frame, &url, p, Some(previous));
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
                        include_str!("media/detect.js")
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
                "({})({options}, {}, {}, {}, {})",
                include_str!("media/media.js"),
                include_str!("media/frames.js"),
                include_str!("media/hls.js"),
                include_str!("media/download.js"),
                include_str!("media/bilibili.js")
            )
        } else if matches!(action, "save" | "hls")
            && matches!(p["value"]["format"].as_str(), Some("mp4" | "mkv" | "m4a"))
        {
            let remux = include_str!("../../../../desktop/dist/gesus-remux.js");
            format!("window[Symbol.for('gesus.media')]?.({options}, {remux})")
        } else {
            format!("window[Symbol.for('gesus.media')]?.({options})")
        };
        self.execute_cdp(
            id,
            "Runtime.evaluate",
            json!({
                "expression": expression, "returnByValue": true, "awaitPromise": true,
                "userGesture": matches!(action, "play" | "frames" | "hls" | "save")
            }),
            command.reply,
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn booking_is_limited_to_three_secure_origins_with_independent_switches() {
        let mut p = Preferences::default();
        let room = Url::parse("https://booking.gc.sjtu.edu.cn/web/resource/ROOM/blocks").unwrap();
        let lab = Url::parse("https://labbooking.gc.sjtu.edu.cn/v6/booking/lab").unwrap();
        assert_eq!(booking_enabled(&room, &p), Some(true));
        p.booking_rooms = false;
        assert_eq!(booking_enabled(&room, &p), Some(false));
        assert_eq!(booking_enabled(&lab, &p), Some(true));
        let library = Url::parse("https://libseat.sjtu.edu.cn/#/ic/seatPredetermine/36").unwrap();
        assert_eq!(booking_enabled(&library, &p), Some(true));
        p.booking_library = false;
        assert_eq!(booking_enabled(&library, &p), Some(false));
        assert_eq!(booking_enabled(&lab, &p), Some(true));
        p.booking_library = true;
        p.booking_plus = false;
        assert_eq!(booking_enabled(&library, &p), Some(false));
        assert_eq!(booking_enabled(&lab, &p), Some(false));
        for url in [
            "http://booking.gc.sjtu.edu.cn/",
            "http://libseat.sjtu.edu.cn/",
            "https://libseat.sjtu.edu.cn.test/",
            "https://booking.gc.sjtu.edu.cn.test/",
            "https://labbooking.gc.sjtu.edu.cn:8443/",
            "https://jaccount.sjtu.edu.cn/",
        ] {
            assert_eq!(booking_enabled(&Url::parse(url).unwrap(), &p), None);
        }
    }
    #[test]
    fn only_secure_campus_origins_can_select_a_provider() {
        assert_eq!(
            login_site(&Url::parse("https://atlas.gcers.org/login").unwrap()),
            Some("atlas")
        );
        for address in [
            "https://atlas.gcers.org.evil.org/login",
            "http://atlas.gcers.org/login",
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
            ("i.gc", "bpm"),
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
