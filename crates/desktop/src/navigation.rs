use super::*;
#[path = "canvas_redirect.rs"]
mod canvas_redirect;

pub(super) fn internal_drag_url(value: &str) -> bool {
    value.starts_with("tab:")
        || reqwest::Url::parse(value)
            .ok()
            .is_some_and(|url| url.host_str() == Some("tab") && url.port().is_some())
}

#[path = "context_menu.rs"]
mod context_menu;
pub(super) use context_menu::{consume_save, finish_hit, save_as, PageMenu};
#[cfg(all(target_os = "macos", debug_assertions))]
pub(super) use context_menu::{test_menu, TEST_LINK_ITEM};

// A direct attachment never commits a page. Bing search links may first
// commit a small HTML redirector, which otherwise stays open after the save.
pub(super) fn download_landing(address: &str) -> bool {
    matches!(address, "" | "about:blank")
        || reqwest::Url::parse(address).is_ok_and(|url| {
            url.scheme() == "https"
                && url.port().is_none()
                && matches!(
                    url.host_str(),
                    Some("bing.com" | "www.bing.com" | "cn.bing.com")
                )
                && url.path().trim_end_matches('/') == "/ck/a"
        })
}

fn route_link(
    browser: Option<&mut Browser>,
    url: &str,
    new_window: bool,
    background: bool,
) -> bool {
    if !gesus_core::allowed_url(url) {
        return false;
    }
    let Some(browser) = browser else {
        return false;
    };
    let mut owner = None;
    with_engine(|e| {
        owner = e
            .browser_window(browser.identifier())
            .or(Some(e.focused_window))
    });
    if let Some(owner) = owner {
        let mut task = OpenLink::new(
            owner,
            browser.identifier(),
            url.to_owned(),
            new_window,
            background,
        );
        post_task(ThreadId::UI, Some(&mut task));
        true
    } else {
        false
    }
}

wrap_task! {
    struct OpenLink {
        window: u32,
        source: i32,
        url: String,
        new_window: bool,
        background: bool,
    }
    impl Task {
        fn execute(&self) {
            with_engine(|e| {
                if !e.select_window(self.window) {
                    return;
                }
                if !self.new_window {
                    let opener = e.download_opener(self.source);
                    if let Ok(id) = e.open_tab(&self.url, self.background) {
                        e.tabs.get_mut(&id).unwrap().download_opener = opener;
                    }
                } else if e.bridge.private {
                    if let Err(err) = crate::privacy::launch(&e.prefs, Some(&self.url)) {
                        eprintln!("Cannot open private window: {err}");
                    }
                } else {
                    e.new_window(Some(self.url.clone()), None, None);
                }
            });
        }
    }
}

pub(super) fn layout_login(frame: &Frame, prefs: &Preferences) {
    let url = CefString::from(&frame.url()).to_string();
    if url.split(['?', '#']).next() == Some("https://jaccount.sjtu.edu.cn/jaccount/jalogin") {
        let options = json!({"en": prefs.language == "en-US", "theme": prefs.theme,
            "accent":prefs.accent_color,"style":prefs.appearance_style});
        let script = format!(
            "({})({options},{},{})",
            include_str!("login.js"),
            json!(include_str!("login.css")),
            crate::appearance::palette()
        );
        frame.execute_java_script(Some(&CefString::from(script.as_str())), None, 0);
    }
}

pub(super) fn upgrade_lecture_requests(frame: &Frame) {
    if frame.is_main() == 0
        || !CefString::from(&frame.url())
            .to_string()
            .starts_with("https://v.sjtu.edu.cn/jy-application-resourcemanage-ui/")
    {
        return;
    }
    frame.execute_java_script(Some(&CefString::from(include_str!("lecture.js"))), None, 0);
}

wrap_request_handler! {
    pub(super) struct Navigation;
    impl RequestHandler {
        fn resource_request_handler(
            &self,
            _browser: Option<&mut Browser>,
            _frame: Option<&mut Frame>,
            request: Option<&mut Request>,
            _is_navigation: i32,
            _is_download: i32,
            _request_initiator: Option<&CefString>,
            _disable_default_handling: Option<&mut i32>,
        ) -> Option<ResourceRequestHandler> {
            canvas_redirect::for_request(request)
        }

        fn on_render_process_terminated(
            &self,
            browser: Option<&mut Browser>,
            _status: TerminationStatus,
            _error_code: i32,
            _error_string: Option<&CefString>,
        ) {
            if let Some(browser) = browser {
                with_engine(|e| e.renderer_state(browser.identifier(), true));
            }
        }
        fn on_before_browse(
            &self,
            browser: Option<&mut Browser>,
            frame: Option<&mut Frame>,
            request: Option<&mut Request>,
            _gesture: i32,
            _redirect: i32,
        ) -> i32 {
            let Some(request) = request else { return 0 };
            let url = CefString::from(&request.url()).to_string();
            if internal_drag_url(&url) {
                return 1;
            }
            if let (Some(browser), Some(frame)) = (browser.as_ref(), frame.as_ref()) {
                if frame.is_main() != 0 {
                    with_engine(|e| e.atlas_navigation(browser.identifier(), &url, request));
                }
            }
            if frame.is_some_and(|frame| frame.is_main() != 0) && matches!(campus_login(&url),Some(CampusLogin::JAccount | CampusLogin::Callback | CampusLogin::Canvas)) {
                if let Some(browser) = browser {
                    with_engine(|e| e.login_navigation(browser.identifier()));
                }
            }
            0
        }
        fn on_open_urlfrom_tab(
            &self,
            browser: Option<&mut Browser>,
            _frame: Option<&mut Frame>,
            target: Option<&CefString>,
            disposition: WindowOpenDisposition,
            _gesture: i32,
        ) -> i32 {
            let url = target.map(ToString::to_string).unwrap_or_default();
            if internal_drag_url(&url) {
                return 1;
            }
            if [
                WindowOpenDisposition::NEW_FOREGROUND_TAB,
                WindowOpenDisposition::NEW_BACKGROUND_TAB,
                WindowOpenDisposition::NEW_WINDOW,
            ]
            .contains(&disposition)
            {
                return route_link(
                    browser,
                    &url,
                    disposition == WindowOpenDisposition::NEW_WINDOW,
                    disposition == WindowOpenDisposition::NEW_BACKGROUND_TAB,
                ) as i32;
            }
            0
        }
    }
}

pub(super) fn chrome_popup(
    browser: Option<&mut Browser>,
    url: Option<&CefString>,
    disposition: WindowOpenDisposition,
) -> i32 {
    let chrome = browser
        .as_ref()
        .and_then(|b| b.host())
        .is_some_and(|h| h.runtime_style() == RuntimeStyle::CHROME);
    let background = disposition == WindowOpenDisposition::NEW_BACKGROUND_TAB;
    if chrome || background {
        route_link(
            browser,
            &url.map(ToString::to_string).unwrap_or_default(),
            false,
            background,
        ) as i32
    } else {
        0
    }
}

#[cfg(test)]
mod tests {
    use super::download_landing;

    #[test]
    fn only_blank_tabs_and_known_search_redirects_are_download_landings() {
        for url in [
            "",
            "about:blank",
            "https://www.bing.com/ck/a?!&&p=1",
            "https://cn.bing.com/ck/a/?target=download",
        ] {
            assert!(download_landing(url), "{url}");
        }
        for url in [
            "https://www.bing.com/search?q=file",
            "https://www.bing.com/ck/another",
            "https://www.bing.com.example.org/ck/a",
            "http://www.bing.com/ck/a",
            "https://www.bing.com:8000/ck/a",
            "https://example.org/download",
        ] {
            assert!(!download_landing(url), "{url}");
        }
    }
}
