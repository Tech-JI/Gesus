//! Keep browser commands separate from CEF's built-in editor commands.
use super::*;
use sys::cef_menu_id_t::*;

const OPEN_TAB: i32 = MENU_ID_USER_FIRST as i32;
const OPEN_WINDOW: i32 = OPEN_TAB + 1;
const INSPECT: i32 = OPEN_TAB + 2;
const SAVE_LINK: i32 = OPEN_TAB + 3;
const COPY_LINK: i32 = OPEN_TAB + 4;
const OPEN_MEDIA: i32 = OPEN_TAB + 5;
const SAVE_MEDIA: i32 = OPEN_TAB + 6;
const COPY_MEDIA: i32 = OPEN_TAB + 7;
const COPY_IMAGE: i32 = OPEN_TAB + 8;
const IMAGE_QR: i32 = OPEN_TAB + 9;
const IMAGE_SEARCH: i32 = OPEN_TAB + 10;
const SAVE_PAGE: i32 = OPEN_TAB + 11;
const PAGE_QR: i32 = OPEN_TAB + 12;
const SEARCH_SELECTION: i32 = OPEN_TAB + 13;
const PASTE_GO: i32 = OPEN_TAB + 14;
const SEARCH_SETTINGS: i32 = OPEN_TAB + 15;

thread_local! {
    // Keep the clipboard alive while we own the selection (in particular on Linux).
    static CLIPBOARD: RefCell<Option<arboard::Clipboard>> = const { RefCell::new(None) };
    static SAVE_REQUESTS: RefCell<Vec<SaveRequest>> = const { RefCell::new(Vec::new()) };
}
#[cfg(all(target_os = "macos", debug_assertions))]
thread_local! {
    pub(in crate::engine) static TEST_LINK_ITEM: std::cell::Cell<Option<usize>> = const { std::cell::Cell::new(None) };
    static MENU: RefCell<Json> = const { RefCell::new(Json::Null) };
    static TEST_CLIPBOARD: RefCell<Json> = const { RefCell::new(Json::Null) };
}

#[cfg(all(target_os = "macos", debug_assertions))]
pub(in crate::engine) fn test_menu() -> Json {
    json!({"items":MENU.with_borrow(Clone::clone),"clipboard":TEST_CLIPBOARD.with_borrow(Clone::clone)})
}

fn clipboard<T>(
    operation: impl FnOnce(&mut arboard::Clipboard) -> Result<T, arboard::Error>,
) -> Option<T> {
    CLIPBOARD.with_borrow_mut(|clipboard| {
        if clipboard.is_none() {
            *clipboard = arboard::Clipboard::new().ok();
        }
        operation(clipboard.as_mut()?).ok()
    })
}
fn paste_text() -> Option<String> {
    #[cfg(all(target_os = "macos", debug_assertions))]
    if crate::mac::background_test() {
        return TEST_CLIPBOARD.with_borrow(|data| data["text"].as_str().map(str::to_string));
    }
    clipboard(|c| c.get_text())
}

fn shell_event(browser_id: i32, event: &str, detail: &str) {
    with_engine(|e| {
        let Some(window) = e.browser_window(browser_id) else {
            return;
        };
        if !e.select_window(window) {
            return;
        }
        if let Some(frame) = e
            .shell
            .as_ref()
            .and_then(|v| v.browser())
            .and_then(|b| b.main_frame())
        {
            let script = format!(
                "window.dispatchEvent(new CustomEvent('gesus:{event}',{{detail:{}}}))",
                json!(detail)
            );
            frame.execute_java_script(Some(&CefString::from(script.as_str())), None, 0);
        }
    });
}

fn report_failure(browser_id: i32) {
    let mut english = false;
    with_engine(|e| english = e.prefs.language == "en-US");
    shell_event(
        browser_id,
        "notice",
        if english {
            "Unable to use this resource. Try opening the original."
        } else {
            "无法读取此资源，请尝试打开原图或源文件。"
        },
    );
}

fn copy_text(browser_id: i32, text: &str) {
    #[cfg(all(target_os = "macos", debug_assertions))]
    if crate::mac::background_test() {
        TEST_CLIPBOARD.replace(json!({"text":text}));
        return;
    }
    if clipboard(|c| c.set_text(text.to_owned())).is_none() {
        report_failure(browser_id)
    }
}
fn copy_bitmap(image: &Image) -> Option<()> {
    let (mut w, mut h) = (0, 0);
    let pixels = image.as_bitmap(
        1.,
        ColorType::RGBA_8888,
        AlphaType::POSTMULTIPLIED,
        Some(&mut w),
        Some(&mut h),
    )?;
    let width = usize::try_from(w).ok()?;
    let height = usize::try_from(h).ok()?;
    let length = width.checked_mul(height)?.checked_mul(4)?;
    if length == 0 || length > 128 * 1024 * 1024 || pixels.size() != length {
        return None;
    }
    let mut data = vec![0_u8; length];
    if pixels.data(Some(&mut data), 0) != length {
        return None;
    }
    #[cfg(all(target_os = "macos", debug_assertions))]
    if crate::mac::background_test() {
        TEST_CLIPBOARD.replace(json!({"width":width,"height":height,"rgba":&data[..4]}));
        return Some(());
    }
    clipboard(|c| {
        c.set_image(arboard::ImageData {
            width,
            height,
            bytes: std::borrow::Cow::Owned(data),
        })
    })
}

wrap_download_image_callback! {

    struct CopyPicture {
        browser_id: i32,
    }
    impl DownloadImageCallback {
        fn on_download_image_finished(
            &self,
            _url: Option<&CefString>,
            _status: i32,
            image: Option<&mut Image>,
        ) {
            if image.as_deref().and_then(copy_bitmap).is_none() {
                report_failure(self.browser_id);
            }
        }
    }
}

struct SaveRequest {
    browser: i32,
    url: String,
    title: Option<String>,
    start: Instant,
}

fn html_name(title: &str, url: &str) -> String {
    let mut stem = String::new();
    // Never use a URL (potentially including a query) as a file name.
    if !title.contains("://") {
        for ch in title.chars() {
            if stem.len() + ch.len_utf8() > 180 {
                break;
            }
            if ch.is_control() || matches!(ch, '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}') {
                continue;
            }
            stem.push(if "/\\:*?\"<>|".contains(ch) { '-' } else { ch });
        }
    }
    let mut stem = stem.trim_matches([' ', '.', '-']).to_owned();
    if stem.to_ascii_lowercase().ends_with(".html") {
        stem.truncate(stem.len() - 5);
    }
    if stem.is_empty() {
        stem = reqwest::Url::parse(url)
            .ok()
            .and_then(|url| url.domain().map(str::to_owned))
            .unwrap_or_else(|| "page".into());
        stem.truncate(stem.len().min(180));
    }
    let base = stem
        .split('.')
        .next()
        .unwrap_or_default()
        .to_ascii_uppercase();
    if matches!(base.as_str(), "AUX" | "CON" | "NUL" | "PRN")
        || (base.len() == 4
            && (base.starts_with("COM") || base.starts_with("LPT"))
            && base.as_bytes()[3].is_ascii_digit())
    {
        stem.insert(0, '_');
    }
    format!("{stem}.html")
}

// Only the matching download should ask for a destination. A redirect changes
// the final URL but not original_url. Expire cancelled or rejected requests.
pub(in crate::engine) fn save_as(browser: &Browser, url: &str, page: bool) {
    if let Some(host) = browser.host() {
        let title = page.then(|| {
            host.visible_navigation_entry()
                .filter(|e| CefString::from(&e.url()).to_string() == url)
                .map(|e| CefString::from(&e.title()).to_string())
                .unwrap_or_default()
        });
        SAVE_REQUESTS.with_borrow_mut(|pending| {
            pending.retain(|request| request.start.elapsed() < Duration::from_secs(60));
            if pending.len() >= 16 {
                pending.remove(0);
            }
            pending.push(SaveRequest {
                browser: browser.identifier(),
                url: url.to_string(),
                title,
                start: Instant::now(),
            });
        });
        host.start_download(Some(&CefString::from(url)));
    }
}
pub(in crate::engine) fn consume_save(
    browser: Option<&Browser>,
    item: &DownloadItem,
    suggested: &mut String,
) -> bool {
    let Some(browser) = browser else { return false };
    let original = CefString::from(&item.original_url()).to_string();
    let final_url = CefString::from(&item.url()).to_string();
    SAVE_REQUESTS.with_borrow_mut(|pending| {
        pending.retain(|request| request.start.elapsed() < Duration::from_secs(60));
        let index = pending.iter().position(|request| {
            request.browser == browser.identifier()
                && (request.url == original || request.url == final_url)
        });
        if let Some(index) = index {
            let request = pending.remove(index);
            if let Some(title) = request.title {
                let mime = CefString::from(&item.mime_type()).to_string();
                let disposition = CefString::from(&item.content_disposition()).to_string();
                if mime.eq_ignore_ascii_case("text/html")
                    && !disposition.to_ascii_lowercase().starts_with("attachment")
                {
                    *suggested = html_name(&title, &request.url);
                }
            }
            #[cfg(all(target_os = "macos", debug_assertions))]
            if crate::mac::background_test() {
                return false;
            }
            return true;
        }
        false
    })
}

fn web_link(params: &ContextMenuParams) -> Option<String> {
    let url = CefString::from(&params.link_url()).to_string();
    gesus_core::allowed_url(&url).then_some(url)
}

fn bing_preview(url: &str) -> bool {
    reqwest::Url::parse(url).is_ok_and(|url| {
        matches!(
            url.host_str(),
            Some("www.bing.com" | "cn.bing.com" | "bing.com")
        ) && url.path().trim_end_matches('/') == "/images/search"
    })
}
fn allowed_media(url: &str, page: &str) -> bool {
    gesus_core::allowed_url(url)
        || (url.len() <= 8 * 1024 * 1024 && url.starts_with("data:image/"))
        || url.strip_prefix("blob:").is_some_and(|inner| {
            gesus_core::allowed_url(inner)
                && reqwest::Url::parse(inner)
                    .ok()
                    .zip(reqwest::Url::parse(page).ok())
                    .is_some_and(|(a, b)| a.origin() == b.origin())
        })
}

fn is_address(r: &Rect, p: &ContextMenuParams) -> bool {
    (r.x..r.x + r.width).contains(&p.xcoord()) && (r.y..r.y + r.height).contains(&p.ycoord())
}

fn populate_menu(
    menu: &MenuModel,
    p: &ContextMenuParams,
    web: bool,
    address: bool,
    english: bool,
    private: bool,
) {
    let label = |zh: &str, en: &str| CefString::from(if english { en } else { zh });
    let add = |id: i32, zh: &str, en: &str| {
        menu.add_item(id, Some(&label(zh, en)));
    };
    let separate = || {
        if menu.count() > 0 && menu.type_at(menu.count() - 1) != MenuItemType::SEPARATOR {
            menu.add_separator();
        }
    };
    if p.is_editable() != 0 {
        let flags = p.edit_state_flags().as_ref().0;
        // CEF supplies platform spellcheck entries and a subset of editing
        // commands. Preserve them, including their native enable/disable state.
        use sys::cef_context_menu_edit_state_flags_t as Edit;
        for (id, permission, zh, en) in [
            (MENU_ID_UNDO, Edit::CM_EDITFLAG_CAN_UNDO, "撤销", "Undo"),
            (MENU_ID_REDO, Edit::CM_EDITFLAG_CAN_REDO, "重做", "Redo"),
            (MENU_ID_CUT, Edit::CM_EDITFLAG_CAN_CUT, "剪切", "Cut"),
            (MENU_ID_COPY, Edit::CM_EDITFLAG_CAN_COPY, "复制", "Copy"),
            (MENU_ID_PASTE, Edit::CM_EDITFLAG_CAN_PASTE, "粘贴", "Paste"),
            (
                MENU_ID_PASTE_MATCH_STYLE,
                Edit::CM_EDITFLAG_CAN_PASTE,
                "粘贴并匹配样式",
                "Paste and match style",
            ),
            (
                MENU_ID_DELETE,
                Edit::CM_EDITFLAG_CAN_DELETE,
                "删除",
                "Delete",
            ),
            (
                MENU_ID_SELECT_ALL,
                Edit::CM_EDITFLAG_CAN_SELECT_ALL,
                "全选",
                "Select all",
            ),
        ] {
            if id == MENU_ID_PASTE_MATCH_STYLE {
                if address {
                    // The omnibox is always plain text.
                    if menu.index_of(id as i32) >= 0 {
                        menu.remove(id as i32);
                    }
                    continue;
                }
                if flags & Edit::CM_EDITFLAG_CAN_EDIT_RICHLY.0 == 0 && menu.index_of(id as i32) < 0
                {
                    continue;
                }
            }
            let id = id as i32;
            if menu.index_of(id) < 0 {
                let all = menu.index_of(MENU_ID_SELECT_ALL as i32);
                if id == MENU_ID_DELETE as i32 && all >= 0 {
                    let mut before = all as usize;
                    if before > 0 && menu.type_at(before - 1) == MenuItemType::SEPARATOR {
                        before -= 1;
                    }
                    menu.insert_item_at(before, id, Some(&label(zh, en)));
                } else {
                    add(id, zh, en);
                }
                menu.set_enabled(id, i32::from(flags & permission.0 != 0));
            } else {
                // CEF keeps its startup locale. The browser language can change live.
                menu.set_label(id, Some(&label(zh, en)));
            }
        }
        if address {
            let after = menu.index_of(MENU_ID_PASTE as i32) + 1;
            menu.insert_item_at(
                after as usize,
                PASTE_GO,
                Some(&label("粘贴并前往或搜索", "Paste and go or search")),
            );
            menu.set_enabled(PASTE_GO, menu.is_enabled(MENU_ID_PASTE as i32));
            if !private {
                separate();
                add(SEARCH_SETTINGS, "管理搜索引擎", "Manage search engines");
            }
        }
        if web {
            separate();
            add(INSPECT, "检查", "Inspect");
        }
        return;
    }
    if !web || p.is_custom_menu() != 0 {
        return;
    }
    let page = CefString::from(&p.page_url()).to_string();
    if !gesus_core::allowed_url(&page) {
        return;
    }
    let source = CefString::from(&p.source_url()).to_string();
    let selection = CefString::from(&p.selection_text()).to_string();
    let media = p.media_type();
    let source_ok = allowed_media(&source, &page);
    let linked = web_link(p).is_some();
    let video = media == ContextMenuMediaType::VIDEO;
    let audio = media == ContextMenuMediaType::AUDIO;
    let picture = media == ContextMenuMediaType::IMAGE
        || p.has_image_contents() != 0
        || media == ContextMenuMediaType::CANVAS;
    let fallback = !picture && !video && !audio && selection.is_empty() && bing_preview(&page);
    if linked || picture || ((audio || video) && source_ok) {
        menu.clear();
    }
    if linked {
        add(OPEN_TAB, "在新标签页中打开链接", "Open link in new tab");
        add(OPEN_WINDOW, "在新窗口中打开链接", "Open link in new window");
        add(SAVE_LINK, "链接另存为…", "Save link as…");
        add(COPY_LINK, "复制链接地址", "Copy link address");
    }
    if picture || fallback {
        // Bing's transparent controls produce the generic page menu. Lead
        // with the image actions and retain navigation below for blank areas.
        let mut at = if fallback && !linked {
            if menu.count() != 0 {
                menu.insert_separator_at(0);
            }
            0
        } else {
            separate();
            menu.count()
        };
        let mut image_item = |id, zh, en| {
            menu.insert_item_at(at, id, Some(&label(zh, en)));
            at += 1;
        };
        if gesus_core::allowed_url(&source) || fallback {
            image_item(OPEN_MEDIA, "在新标签页中打开图片", "Open image in new tab");
        }
        image_item(SAVE_MEDIA, "图片另存为…", "Save image as…");
        image_item(COPY_IMAGE, "复制图片", "Copy image");
        if source_ok || fallback {
            image_item(COPY_MEDIA, "复制图片地址", "Copy image address");
        }
        if gesus_core::allowed_url(&source) || fallback {
            image_item(
                IMAGE_QR,
                "为图片创建二维码",
                "Create QR code for this image",
            );
            if !private {
                image_item(
                    IMAGE_SEARCH,
                    "使用 Google 智能镜头搜索图片…",
                    "Search image with Google Lens…",
                );
            }
        }
    } else if (video || audio) && source_ok {
        separate();
        if gesus_core::allowed_url(&source) {
            if video {
                add(OPEN_MEDIA, "在新标签页中打开视频", "Open video in new tab");
            } else {
                add(OPEN_MEDIA, "在新标签页中打开音频", "Open audio in new tab");
            }
        }
        if video {
            add(SAVE_MEDIA, "视频另存为…", "Save video as…");
            add(COPY_MEDIA, "复制视频地址", "Copy video address");
        } else {
            add(SAVE_MEDIA, "音频另存为…", "Save audio as…");
            add(COPY_MEDIA, "复制音频地址", "Copy audio address");
        }
    }
    if !selection.trim().is_empty() {
        if menu.index_of(MENU_ID_COPY as i32) < 0 {
            separate();
            add(MENU_ID_COPY as i32, "复制", "Copy");
        }
        add(SEARCH_SELECTION, "搜索选中的文字", "Search selected text");
    } else if !linked && !picture && !audio && !video {
        let forward = menu.index_of(MENU_ID_FORWARD as i32);
        if forward >= 0 && menu.index_of(MENU_ID_RELOAD as i32) < 0 {
            menu.insert_item_at(
                forward as usize + 1,
                MENU_ID_RELOAD as i32,
                Some(&label("刷新", "Reload")),
            );
        }
        separate();
        add(SAVE_PAGE, "网页另存为…", "Save page as…");
        add(PAGE_QR, "为此页创建二维码", "Create QR code for this page");
    }
    for (id, zh, en) in [
        (MENU_ID_BACK, "后退", "Back"),
        (MENU_ID_FORWARD, "前进", "Forward"),
        (MENU_ID_PRINT, "打印…", "Print…"),
        (MENU_ID_VIEW_SOURCE, "查看网页源代码", "View page source"),
        (MENU_ID_COPY, "复制", "Copy"),
        (MENU_ID_RELOAD, "刷新", "Reload"),
    ] {
        if menu.index_of(id as i32) >= 0 {
            menu.set_label(id as i32, Some(&label(zh, en)));
        }
    }
    separate();
    add(INSPECT, "检查", "Inspect");
}

fn handle_media(browser: &mut Browser, command: i32, url: &str, page: &str) {
    let id = browser.identifier();
    if !allowed_media(url, page) {
        report_failure(id);
        return;
    }
    match command {
        OPEN_MEDIA => {
            route_link(Some(browser), url, false, true);
        }
        SAVE_MEDIA => save_as(browser, url, false),
        COPY_MEDIA => copy_text(id, url),
        COPY_IMAGE => {
            let Some(host) = browser.host() else { return };
            let mut callback = CopyPicture::new(id);
            host.download_image(Some(&CefString::from(url)), 0, 0, 0, Some(&mut callback));
        }
        IMAGE_QR if gesus_core::allowed_url(url) => shell_event(id, "qr", url),
        IMAGE_SEARCH if gesus_core::allowed_url(url) => shell_event(id, "lens", url),
        _ => report_failure(id),
    }
}

// Transparent controls can intercept context clicks in image previews. Read
// only the point the user clicked, and only after a media command was chosen.
fn hit_test(browser: &Browser, params: &ContextMenuParams, command: i32) {
    let id = browser.identifier();
    with_engine(|e| {
        let Some(tab) = e
            .tabs
            .values()
            .find(|t| t.browser().is_some_and(|b| b.identifier() == id))
        else {
            return;
        };
        // CEF supplies view DIPs. The DOM hit test expects CSS pixels.
        let zoom = browser.host().map_or(1.0, |h| 1.2_f64.powf(h.zoom_level()));
        let expression = format!(
            "({})({},{})",
            include_str!("image_hit.js"),
            f64::from(params.xcoord()) / zoom,
            f64::from(params.ycoord()) / zoom
        );
        e.read_cdp(
            tab.id,
            "Runtime.evaluate",
            json!({"expression":expression,"returnByValue":true}),
            mpsc::channel().0,
            resources::Read::Image(tab.id, tab.revision, command),
        );
    });
}

pub(in crate::engine) fn finish_hit(tab: u32, revision: u64, command: i32, source: &str) {
    let mut action = UseHit::new(tab, revision, command, source.to_owned());
    post_task(ThreadId::UI, Some(&mut action));
}

wrap_task! {

    struct UseHit {
        tab: u32,
        revision: u64,
        command: i32,
        source: String,
    }
    impl Task {
        fn execute(&self) {
            let mut target = None;
            with_engine(|e| {
                if let Some(tab) = e
                    .tabs
                    .get(&self.tab)
                    .filter(|tab| tab.revision == self.revision && gesus_core::allowed_url(&tab.url))
                {
                    target = tab.browser().map(|browser| (browser, tab.url.clone()));
                }
            });
            if let Some((mut browser, page)) = target {
                handle_media(&mut browser, self.command, &self.source, &page);
            }
        }
    }
}

wrap_context_menu_handler! {

    pub(in crate::engine) struct PageMenu;
    impl ContextMenuHandler {
        fn on_before_context_menu(
            &self,
            browser: Option<&mut Browser>,
            _frame: Option<&mut Frame>,
            params: Option<&mut ContextMenuParams>,
            model: Option<&mut MenuModel>,
        ) {
            let (Some(browser), Some(p), Some(menu)) = (browser, params, model) else {
                return;
            };
            let id = browser.identifier();
            with_engine(|e| {
                let Some(owner) = e.browser_window(id) else {
                    return;
                };
                if !e.select_window(owner) {
                    return;
                }
                let web = e
                    .tabs
                    .values()
                    .any(|t| t.browser().is_some_and(|b| b.identifier() == id));
                let address = e
                    .shell
                    .as_ref()
                    .and_then(|v| v.browser())
                    .is_some_and(|b| b.identifier() == id)
                    && is_address(&e.address_bar, p);
                populate_menu(
                    menu,
                    p,
                    web,
                    address,
                    e.prefs.language == "en-US",
                    e.bridge.private,
                );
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
            if !crate::mac::background_test() {
                return 0;
            }
            let item = TEST_LINK_ITEM.take();
            let Some(cb) = callback else { return 1 };
            let command=model.and_then(|menu|{
                    MENU.replace(Json::Array((0..menu.count()).map(|i|json!({"label":CefString::from(&menu.label_at(i)).to_string(),"enabled":menu.is_enabled_at(i)!=0})).collect()));
                    item.filter(|i|*i<menu.count() && menu.is_enabled_at(*i)!=0).map(|i|menu.command_id_at(i))
                });
            if let Some(id @ OPEN_TAB..=SEARCH_SETTINGS) = command {
                cb.cont(id, EventFlags::default());
            } else {
                cb.cancel();
            }
            1
        }

        fn on_context_menu_command(
            &self,
            browser: Option<&mut Browser>,
            _frame: Option<&mut Frame>,
            params: Option<&mut ContextMenuParams>,
            command: i32,
            _flags: EventFlags,
        ) -> i32 {
            let (Some(browser), Some(p)) = (browser, params) else {
                return 0;
            };
            let id = browser.identifier();
            let page = CefString::from(&p.page_url()).to_string();
            match command {
                OPEN_TAB | OPEN_WINDOW | SAVE_LINK | COPY_LINK => {
                    if let Some(url) = web_link(p) {
                        match command {
                            SAVE_LINK => save_as(browser, &url, false),
                            COPY_LINK => copy_text(id, &url),
                            _ => {
                                route_link(
                                    Some(browser),
                                    &url,
                                    command == OPEN_WINDOW,
                                    command == OPEN_TAB,
                                );
                            }
                        }
                    }
                }
                SAVE_PAGE if gesus_core::allowed_url(&page) => save_as(browser, &page, true),
                PAGE_QR if gesus_core::allowed_url(&page) => shell_event(id, "qr", &page),
                OPEN_MEDIA..=IMAGE_SEARCH => {
                    let source = CefString::from(&p.source_url()).to_string();
                    if allowed_media(&source, &page) {
                        handle_media(browser, command, &source, &page);
                    } else {
                        hit_test(browser, p, command);
                    }
                }
                SEARCH_SELECTION => {
                    let text = CefString::from(&p.selection_text()).to_string();
                    let mut engine = String::new();
                    with_engine(|e| engine = e.prefs.search_engine.clone());
                    if let Ok(url) =
                        gesus_core::search_url(&text.chars().take(2048).collect::<String>(), &engine)
                    {
                        route_link(Some(browser), &url, false, false);
                    }
                }
                PASTE_GO => {
                    if let Some(text) = paste_text().filter(|v| v.len() <= 65536) {
                        shell_event(id, "paste-go", &text);
                    }
                }
                SEARCH_SETTINGS => shell_event(id, "open", "gc://settings/startup"),
                INSPECT => {
                    if let Some(host) = browser.host() {
                        let mut client = NativeClientTools::new();
                        host.show_dev_tools(
                            None,
                            Some(&mut client),
                            Some(&BrowserSettings::default()),
                            Some(&Point {
                                x: p.xcoord(),
                                y: p.ycoord(),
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

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn saved_html_has_a_safe_title_or_hostname() {
        let url = "https://example.org/?token=secret";
        assert_eq!(html_name("Example Domain", url), "Example Domain.html");
        assert_eq!(html_name(url, url), "example.org.html");
        assert_eq!(html_name("../..", url), "example.org.html");
        assert_eq!(html_name("课程/介绍.HTML", url), "课程-介绍.html");
        assert_eq!(html_name("CON", url), "_CON.html");
        assert_eq!(html_name("a\u{202e}b", url), "ab.html");
        assert!(html_name(&"长".repeat(500), url).len() <= 185);
    }

    #[test]
    fn media_sources_and_preview_hosts_are_bounded() {
        let page = "https://www.bing.com/images/search?view=detailV2";
        assert!(bing_preview(page));
        assert!(!bing_preview(
            "https://www.bing.com.example.org/images/search"
        ));
        assert!(!bing_preview("https://www.bing.com/search"));
        assert!(allowed_media("blob:https://www.bing.com/abc", page));
        assert!(allowed_media("data:image/png;base64,AA", page));
        for u in [
            "blob:https://elsewhere.test/abc",
            "file:///tmp/image.jpg",
            "data:text/html,a",
            "javascript:alert(0)",
            "https://u:p@example.org/",
        ] {
            assert!(!allowed_media(u, page));
        }
    }
}
