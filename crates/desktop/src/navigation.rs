use super::*;

pub(super) fn internal_drag_url(value: &str) -> bool {
    value.starts_with("tab:")
        || reqwest::Url::parse(value)
            .ok()
            .is_some_and(|url| url.host_str() == Some("tab") && url.port().is_some())
}
const OPEN_TAB: i32 = sys::cef_menu_id_t::MENU_ID_USER_FIRST as i32;
const OPEN_WINDOW: i32 = OPEN_TAB + 1;
const INSPECT: i32 = OPEN_TAB + 2;

#[cfg(all(target_os = "macos", debug_assertions))]
thread_local! {
    pub(super) static TEST_LINK_ITEM: std::cell::Cell<Option<usize>> = const { std::cell::Cell::new(None) };
}

fn web_link(params: &ContextMenuParams) -> Option<String> {
    let url = CefString::from(&params.link_url()).to_string();
    gesus_core::allowed_url(&url).then_some(url)
}

fn populate_menu(menu: &MenuModel, params: &ContextMenuParams, english: bool) {
    use sys::cef_menu_id_t::*;
    let label = |zh: &str, en: &str| CefString::from(if english { en } else { zh });
    let page_items = [
        (MENU_ID_BACK, "后退"),
        (MENU_ID_FORWARD, "前进"),
        (MENU_ID_PRINT, "打印…"),
        (MENU_ID_VIEW_SOURCE, "查看网页源代码"),
    ];
    if web_link(params).is_some() {
        if (0..menu.count()).all(|i| {
            menu.type_at(i) == MenuItemType::SEPARATOR
                || page_items
                    .iter()
                    .any(|(id, _)| menu.command_id_at(i) == *id as i32)
        }) {
            menu.clear();
        }
        if menu.count() > 0 {
            menu.insert_separator_at(0);
        }
        menu.insert_item_at(
            0,
            OPEN_TAB,
            Some(&label("在新标签页中打开链接", "Open link in new tab")),
        );
        menu.insert_item_at(
            1,
            OPEN_WINDOW,
            Some(&label("在新窗口中打开链接", "Open link in new window")),
        );
    } else {
        let reload = MENU_ID_RELOAD as i32;
        let forward = menu.index_of(MENU_ID_FORWARD as i32);
        if forward >= 0 && menu.index_of(reload) < 0 {
            menu.insert_item_at(forward as usize + 1, reload, Some(&label("刷新", "Reload")));
        }
    }
    if !english {
        for (id, title) in page_items {
            if menu.index_of(id as i32) >= 0 {
                menu.set_label(id as i32, Some(&CefString::from(title)));
            }
        }
    }
    if menu.count() > 0 {
        menu.add_separator();
    }
    menu.add_item(INSPECT, Some(&label("检查", "Inspect")));
}

wrap_context_menu_handler! {
    pub(super) struct PageMenu;
    impl ContextMenuHandler {
        fn on_before_context_menu(
            &self,
            browser: Option<&mut Browser>,
            _frame: Option<&mut Frame>,
            params: Option<&mut ContextMenuParams>,
            model: Option<&mut MenuModel>,
        ) {
            let (Some(browser), Some(params), Some(menu)) = (browser, params, model) else {
                return;
            };
            with_engine(|e| {
                if e.tabs
                    .values()
                    .filter_map(Tab::browser)
                    .any(|b| b.identifier() == browser.identifier())
                {
                    populate_menu(menu, params, e.prefs.language == "en-US");
                }
            });
        }

        #[cfg(all(target_os = "macos", debug_assertions))]
        fn run_context_menu(
            &self,
            _browser: Option<&mut Browser>,
            _frame: Option<&mut Frame>,
            _params: Option<&mut ContextMenuParams>,
            model: Option<&mut MenuModel>,
            callback: Option<&mut RunContextMenuCallback>,
        ) -> i32 {
            if crate::mac::background_test() {
                let item = TEST_LINK_ITEM.take();
                let Some(cb) = callback else { return 1 };
                let command = model.zip(item).and_then(|(menu, i)| {
                    (i < menu.count() && menu.is_enabled_at(i) != 0).then(|| menu.command_id_at(i))
                });
                if let Some(id @ (OPEN_TAB | OPEN_WINDOW)) = command {
                    cb.cont(id, EventFlags::default());
                } else {
                    cb.cancel();
                }
                return 1;
            }
            0
        }

        fn on_context_menu_command(
            &self,
            browser: Option<&mut Browser>,
            _frame: Option<&mut Frame>,
            params: Option<&mut ContextMenuParams>,
            command: i32,
            _flags: EventFlags,
        ) -> i32 {
            let (Some(browser), Some(params)) = (browser, params) else {
                return 0;
            };
            match command {
                OPEN_TAB | OPEN_WINDOW => {
                    if let Some(url) = web_link(params) {
                        route_link(Some(browser), &url, command == OPEN_WINDOW);
                    }
                }
                INSPECT => {
                    if let Some(host) = browser.host() {
                        let mut client = NativeClientTools::new();
                        host.show_dev_tools(
                            None,
                            Some(&mut client),
                            Some(&BrowserSettings::default()),
                            Some(&Point {
                                x: params.xcoord(),
                                y: params.ycoord(),
                            }),
                        );
                    }
                }
                _ => return 0,
            }
            1
        }
    }
}

fn route_link(browser: Option<&mut Browser>, url: &str, new_window: bool) -> bool {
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
        let mut task = OpenLink::new(owner, url.to_owned(), new_window);
        post_task(ThreadId::UI, Some(&mut task));
        true
    } else {
        false
    }
}

wrap_task! {
    struct OpenLink {
        window: u32,
        url: String,
        new_window: bool,
    }
    impl Task {
        fn execute(&self) {
            with_engine(|e| {
                if !e.select_window(self.window) {
                    return;
                }
                if !self.new_window {
                    let _ = e.create_tab(&self.url);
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
        let options = json!({"en": prefs.language == "en-US", "theme": prefs.theme});
        let script = format!(
            "({})({options},{})",
            include_str!("login.js"),
            json!(include_str!("login.css"))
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
            if frame.is_some_and(|frame| frame.is_main() != 0) && campus_login(&url).is_some() {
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
                ) as i32;
            }
            0
        }
    }
}

pub(super) fn chrome_popup(browser: Option<&mut Browser>, url: Option<&CefString>) -> i32 {
    let chrome = browser
        .as_ref()
        .and_then(|b| b.host())
        .is_some_and(|h| h.runtime_style() == RuntimeStyle::CHROME);
    if chrome {
        route_link(
            browser,
            &url.map(ToString::to_string).unwrap_or_default(),
            false,
        ) as i32
    } else {
        0
    }
}
