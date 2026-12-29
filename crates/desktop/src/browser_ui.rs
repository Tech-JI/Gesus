use super::*;
use std::{
    collections::VecDeque,
    fs,
    path::{Path, PathBuf},
    process::Command as Process,
};

pub(super) enum HistoryEdit {
    Visit,
    Title(usize),
}

// Only keep positions, never a second copy of the user's browsing records.
// One edit corresponds to one preference revision. Any other change (including
// deletion) resets the log, so a stale reader gets a complete snapshot.
#[derive(Default)]
pub(super) struct HistoryEdits(VecDeque<HistoryEdit>);

impl HistoryEdits {
    const LIMIT: usize = 64;

    pub(super) fn record(&mut self, edit: HistoryEdit) {
        if self.0.len() == Self::LIMIT {
            self.0.pop_front();
        }
        self.0.push_back(edit);
    }

    pub(super) fn patch(&self, history: &[Link], count: u64) -> Option<Json> {
        let count = usize::try_from(count).ok()?;
        if count == 0 || count > self.0.len() {
            return None;
        }
        let (mut prefix, mut inserted) = (0, 0);
        for change in self.0.iter().skip(self.0.len() - count) {
            match change {
                HistoryEdit::Visit => {
                    inserted += 1;
                    prefix += 1;
                }
                HistoryEdit::Title(index) => prefix = prefix.max(index + 1),
            }
        }
        // A visit shifts every older title one place to the right. Replace
        // the affected prefix and reuse the rest up to the current list size.
        (prefix <= Self::LIMIT && prefix < history.len()).then(|| {
            json!({"entries": &history[..prefix], "skip": prefix - inserted, "length": history.len()})
        })
    }
}

fn remove_visits(history: &mut Vec<Link>, params: &Json) -> Result<(), String> {
    match strarg(params, "action") {
        "clear" => history.clear(),
        "range" => {
            let from = params["from"].as_u64().ok_or("Invalid start")?;
            let until = params["until"]
                .as_u64()
                .filter(|end| *end > from)
                .ok_or("Invalid end")?;
            history.retain(|l| !(from..until).contains(&l.time));
        }
        "batch" => {
            let mut indices = std::collections::BTreeSet::new();
            for visit in params["selection"].as_array().ok_or("Missing visits")? {
                let index = visit["index"].as_u64().ok_or("Invalid index")? as usize;
                if !history
                    .get(index)
                    .is_some_and(|l| visit["url"] == l.url && visit["time"] == l.time)
                {
                    return Err("记录已变化，请重新选择 / History changed".into());
                }
                indices.insert(index);
            }
            for index in indices.into_iter().rev() {
                history.remove(index);
            }
        }
        "delete" => {
            if let Some(index) = history.iter().position(|l| {
                l.url == strarg(params, "url")
                    && params["time"].as_u64().is_none_or(|t| t == l.time)
            }) {
                history.remove(index);
            }
        }
        _ => return Err("Unknown history action".into()),
    }
    Ok(())
}

// Only inspect the committed top-level entry in the tab's own request context.
// Never take a domain from the renderer or report another page's certificate.
fn site_info(tab: &Tab) -> Option<Json> {
    if tab.crashed || tab.loading || !gesus_core::allowed_url(&tab.url) {
        return None;
    }
    let host = tab.browser()?.host()?;
    let entry = host.visible_navigation_entry()?;
    let url = CefString::from(&entry.url());
    if url.to_string() != tab.url {
        return None;
    }
    let context = host.request_context()?;
    let permission = |kind| match context.content_setting(Some(&url), Some(&url), kind) {
        ContentSettingValues::ALLOW => "allow",
        ContentSettingValues::BLOCK => "block",
        ContentSettingValues::ASK => "ask",
        _ => "default",
    };
    let certificate = entry.sslstatus().and_then(|ssl| {
        let cert = ssl.x509_certificate()?;
        let tls = match ssl.sslversion() {
            SslVersion::TLS1_3 => "TLS 1.3",
            SslVersion::TLS1_2 => "TLS 1.2",
            SslVersion::QUIC => "QUIC",
            _ => "HTTPS",
        };
        Some(json!({
            "tls": tls,
            "subject": cert.subject().map(|v| CefString::from(&v.display_name()).to_string()),
            "issuer": cert.issuer().map(|v| CefString::from(&v.display_name()).to_string()),
            "flags": ssl.cert_status().get_raw(),
        }))
    });
    Some(json!({
        "origin": reqwest::Url::parse(&tab.url).ok()?.origin().ascii_serialization(),
        "certificate": certificate,
        "permissions": {
            "camera": permission(ContentSettingTypes::MEDIASTREAM_CAMERA),
            "microphone": permission(ContentSettingTypes::MEDIASTREAM_MIC),
            "notifications": permission(ContentSettingTypes::NOTIFICATIONS),
            "popups": permission(ContentSettingTypes::POPUPS),
        }
    }))
}

pub(super) struct Popup {
    pub view: BrowserView,
    pub overlay: ContentLayer,
    pub kind: String,
    notice_id: Option<String>,
    pub created: Instant,
}

pub(super) fn download_source(raw: &str) -> String {
    if raw.starts_with("data:") {
        return "data:".into();
    }
    let Ok(url) = reqwest::Url::parse(raw) else {
        return String::new();
    };
    if matches!(url.scheme(), "http" | "https") {
        return format!("{}{}", url.origin().ascii_serialization(), url.path());
    }
    if url.scheme() == "blob" {
        return url.origin().ascii_serialization();
    }
    format!("{}:", url.scheme())
}

// The history URL intentionally strips credentials, query parameters and
// fragments. Never retry a reconstructed URL, a redirect or a security block.
pub(super) fn retryable_download(
    original: &str,
    url: &str,
    reason: DownloadInterruptReason,
) -> bool {
    use DownloadInterruptReason as R;
    matches!(
        reason,
        R::NETWORK_FAILED
            | R::NETWORK_TIMEOUT
            | R::NETWORK_DISCONNECTED
            | R::NETWORK_SERVER_DOWN
            | R::SERVER_FAILED
            | R::SERVER_CONTENT_LENGTH_MISMATCH
            | R::FILE_NO_SPACE
            | R::FILE_TRANSIENT_ERROR
    ) && original == url
        && gesus_core::allowed_url(url)
        && download_source(url) == url
}

pub(super) fn load_downloads(profile: &Path) -> Vec<Json> {
    let mut rows: Vec<Json> = fs::read(profile.join("downloads.json"))
        .ok()
        .and_then(|v| serde_json::from_slice(&v).ok())
        .unwrap_or_default();
    for row in &mut rows {
        if row["in_progress"] == true {
            row["in_progress"] = json!(false);
            row["interrupted"] = json!(true);
            row["reason"] = json!(DownloadInterruptReason::USER_SHUTDOWN.get_raw());
            row["paused"] = json!(false);
        }
    }
    rows
}
fn open_local(path: &Path, english: bool) -> Result<(), &'static str> {
    if !path.exists() {
        return Err(if english {
            "File or folder unavailable"
        } else {
            "文件或目录不可用"
        });
    }
    #[cfg(target_os = "linux")]
    let result = Process::new("xdg-open").arg(path).spawn();
    #[cfg(target_os = "macos")]
    let result = Process::new("open").arg(path).spawn();
    #[cfg(target_os = "windows")]
    let result = Process::new("explorer.exe").arg(path).spawn();
    result.map(|_| ()).map_err(|_| {
        if english {
            "Could not open the file or folder"
        } else {
            "无法打开文件或目录"
        }
    })
}
pub(super) fn download_path(
    directory: &str,
    suggested: &str,
    reserved: &std::collections::BTreeSet<PathBuf>,
) -> PathBuf {
    let directory = Path::new(directory);
    let name = Path::new(suggested)
        .file_name()
        .filter(|n| !n.is_empty())
        .unwrap_or_else(|| std::ffi::OsStr::new("download"));
    let original = directory.join(name);
    if !original.exists() && !reserved.contains(&original) {
        return original;
    }
    let stem = Path::new(name)
        .file_stem()
        .unwrap_or(name)
        .to_string_lossy();
    let extension = Path::new(name)
        .extension()
        .map(|e| format!(".{}", e.to_string_lossy()))
        .unwrap_or_default();
    for index in 1..10_000 {
        let candidate = directory.join(format!("{stem} ({index}){extension}"));
        if !candidate.exists() && !reserved.contains(&candidate) {
            return candidate;
        }
    }
    directory.join(format!("{stem}-{}{extension}", uuid::Uuid::new_v4()))
}
// CEF uses integer DIPs. Layout can report half-pixel anchors.
fn popup_bounds(params: &Json, bounds: &Rect, menu: Option<Rect>, edge: gesus_core::Edge) -> Rect {
    use gesus_core::Edge;
    let dip = |key: &str, default: i32| params[key].as_f64().map_or(default, |v| v.round() as i32);
    let width = if params["kind"] == "address" {
        dip("width", 360).clamp(1, bounds.width.max(1))
    } else {
        dip("width", 360).clamp(240, 500).min(bounds.width.max(1))
    };
    let mut height = dip("height", 480).clamp(62, (bounds.height - 8).max(62));
    let (x, y) = if let Some(menu) = menu {
        let available = match edge {
            Edge::Bottom => menu.y + menu.height - 44,
            Edge::Top => bounds.height - menu.y - 8,
            _ => bounds.height - 52,
        };
        height = height.min(available.max(62));
        let x = if edge == Edge::Left {
            menu.x
        } else {
            menu.x + menu.width - width
        };
        let y = if edge == Edge::Bottom {
            menu.y + menu.height - height
        } else {
            menu.y.min(bounds.height - height - 8)
        };
        (x, y)
    } else {
        (bounds.width - width - 8, 90)
    };
    Rect {
        x: dip("x", x).clamp(0, (bounds.width - width).max(0)),
        y: dip("y", y).clamp(0, (bounds.height - height).max(0)),
        width,
        height,
    }
}

impl Popup {
    pub(super) fn passive(&self) -> bool {
        self.kind == "address" || self.notice_id.is_some()
    }

    pub(super) fn dismiss(self) {
        let browser = self.view.browser();
        if self.overlay.is_valid() != 0 {
            self.overlay.set_visible(0);
            self.overlay.destroy();
        }
        if let Some(browser) = browser {
            let mut task = CloseTab::new(browser);
            post_task(ThreadId::UI, Some(&mut task));
        }
    }
}

impl Engine {
    pub(super) fn save_downloads(&mut self) {
        if self.bridge.private {
            return;
        }
        self.download_saved_at = Instant::now();
        let path = self.bridge.profile.join("downloads.json");
        let tmp = path.with_extension("json.tmp");
        let result = (|| -> std::io::Result<()> {
            use std::io::Write;
            let mut options = fs::OpenOptions::new();
            options.create(true).truncate(true).write(true);
            #[cfg(unix)]
            {
                use std::os::unix::fs::OpenOptionsExt;
                options.mode(0o600);
            }
            options
                .open(&tmp)?
                .write_all(&serde_json::to_vec(&self.downloads)?)?;
            fs::rename(tmp, path)
        })();
        if result.is_err() {
            eprintln!("无法保存下载记录");
        }
    }
    pub(super) fn close_popup(&mut self) {
        if let Some(popup) = self.popup.take() {
            popup.dismiss();
        }
    }
    pub(super) fn open_popup(&mut self, params: &Json) -> Result<(), String> {
        let kind = strarg(params, "kind");
        let address_list = kind == "address";
        if ![
            "menu",
            "address",
            "account",
            "bookmark",
            "tab",
            "find",
            "tabs",
            "downloads",
            "download-notice",
            "extensions",
            "addons",
        ]
        .contains(&kind)
        {
            return Err("未知面板".into());
        }
        let notice_id = (kind == "download-notice").then(|| strarg(params, "download_id"));
        if let Some(id) = notice_id {
            // A background completion must not replace a menu, prompt or address list.
            if self.overlay
                || self.popup.as_ref().is_some_and(|p| p.notice_id.is_none())
                || !self.prefs.show_download_notice
                || !self
                    .downloads
                    .iter()
                    .any(|d| d["id"] == id && d["complete"] == true)
            {
                return Ok(());
            }
        }
        let passive = address_list || notice_id.is_some();
        let bounds = self
            .shell
            .as_ref()
            .map(|v| v.bounds())
            .ok_or("窗口尚未就绪")?;
        let menu = self
            .popup
            .as_ref()
            .filter(|p| {
                matches!(p.kind.as_str(), "menu" | "extensions" | "addons")
                    && p.overlay.is_valid() != 0
            })
            .map(|p| p.overlay.bounds());
        let rect = popup_bounds(params, &bounds, menu, self.prefs.toolbar.edge);
        // Resizing the same suggestion view preserves keyboard focus while typing.
        if address_list {
            if let Some(list) = self
                .popup
                .as_ref()
                .filter(|p| p.kind == kind && p.overlay.is_valid() != 0)
            {
                list.overlay.set_bounds(Some(&rect));
                return Ok(());
            }
        }
        self.close_popup();
        let mut address = reqwest::Url::parse(&self.bridge.shell_url).map_err(|e| e.to_string())?;
        let tab = params["tab_id"].as_u64().unwrap_or(self.active as u64);
        address
            .query_pairs_mut()
            .append_pair("window", &self.current_window.to_string())
            .append_pair("surface", kind)
            .append_pair("tab", &tab.to_string());
        if let Some(id) = notice_id {
            address.query_pairs_mut().append_pair("download_id", id);
        }
        let mut client = BrowserClient::new();
        let mut delegate = ContentDelegate::new();
        let view = browser_view_create(
            Some(&mut client),
            Some(&CefString::from(address.as_str())),
            Some(&BrowserSettings::default()),
            None,
            self.ui_context.as_mut(),
            Some(&mut delegate),
        )
        .ok_or("无法打开面板")?;
        #[cfg(target_os = "macos")]
        let overlay = {
            if passive {
                view.set_focusable(0);
            }
            self.attach_content(&view)?
        };
        #[cfg(not(target_os = "macos"))]
        let overlay = if passive {
            // Accept clicks without taking keyboard or IME focus.
            self.window
                .as_ref()
                .ok_or("窗口尚未初始化")?
                .add_overlay_view(Some(&mut View::from(&view)), DockingMode::CUSTOM, 0)
                .ok_or("无法打开面板")?
        } else {
            self.attach_content(&view)?
        };
        overlay.set_bounds(Some(&rect));
        overlay.set_visible(1);
        self.popup = Some(Popup {
            view,
            overlay,
            kind: kind.into(),
            notice_id: notice_id.map(str::to_owned),
            created: Instant::now(),
        });
        Ok(())
    }
    pub(super) fn ui_command(&mut self, c: &Command, id: u32) -> bool {
        let mut result = json!({"ok":true});
        match c.method.as_str() {
            "appearance.photo" if !c.external && !self.bridge.private => {
                if let Some(data) = c.params["data"].as_str() {
                    match self.photo.replace(&self.bridge.profile, data) {
                        Ok(()) => {
                            if self.prefs.background == "photo" {
                                self.refresh_canvas_addons();
                            }
                            result = json!({"photo_id":self.photo.id});
                        }
                        Err(error) => result = json!({"error":error.to_string()}),
                    }
                } else {
                    result = json!({"photo_id":self.photo.id,"data":self.photo.data});
                }
            }
            "preferences.patch" if !c.external => {
                let mut value = serde_json::to_value(&self.prefs).unwrap();
                if let (Some(target), Some(patch)) = (value.as_object_mut(), c.params.as_object()) {
                    for (key, value) in patch {
                        if target.contains_key(key)
                            && !matches!(key.as_str(), "history" | "campus_consent")
                        {
                            target.insert(key.clone(), value.clone());
                        }
                    }
                }
                match serde_json::from_value::<Preferences>(value) {
                    Ok(mut prefs) => match prefs.validate() {
                        Ok(()) => {
                            let previous = std::mem::replace(&mut self.prefs, prefs);
                            if let Err(error) = self.save_profile() {
                                self.prefs = previous;
                                result = json!({"error":error});
                            } else {
                                self.preferences_changed(&previous);
                                result = json!({"ok":true,"prefs":self.prefs});
                            }
                        }
                        Err(e) => result = json!({"error":e.to_string()}),
                    },
                    Err(e) => result = json!({"error":e.to_string()}),
                }
            }
            "browser.bookmarks" => {
                let action = strarg(&c.params, "action");
                if action == "save" {
                    let url = gesus_core::normalize_url(
                        strarg(&c.params, "url"),
                        &self.prefs.search_engine,
                    );
                    match url {
                        Ok(url) => {
                            let old = strarg(&c.params, "old_url");
                            self.prefs
                                .bookmarks
                                .retain(|b| b.url != url && (old.is_empty() || b.url != old));
                            let folder = strarg(&c.params, "folder")
                                .chars()
                                .take(100)
                                .collect::<String>();
                            if !folder.is_empty() && !self.prefs.bookmark_folders.contains(&folder)
                            {
                                self.prefs.bookmark_folders.push(folder.clone());
                            }
                            self.prefs.bookmarks.push(Link {
                                title: strarg(&c.params, "title").chars().take(500).collect(),
                                url,
                                folder,
                                time: now(),
                            });
                            self.persist();
                        }
                        Err(e) => result = json!({"error":e.to_string()}),
                    }
                } else if action == "delete" {
                    self.prefs
                        .bookmarks
                        .retain(|b| b.url != strarg(&c.params, "url"));
                    self.persist();
                } else if matches!(action, "folder" | "rename-folder" | "delete-folder") {
                    let folder = strarg(&c.params, "name").trim();
                    let old = strarg(&c.params, "old_name");
                    let deleting = action == "delete-folder";
                    let folders = &mut self.prefs.bookmark_folders;
                    if action != "folder" && !folders.iter().any(|name| name == old) {
                        result = json!({"error":"文件夹不存在"});
                    } else if !deleting
                        && (folder.is_empty()
                            || folder == "*"
                            || folder.chars().count() > 100
                            || folders.iter().any(|name| name == folder && name != old)
                            || (action == "folder" && folders.len() >= 100))
                    {
                        result = json!({"error":"文件夹名称重复或无效，最多 100 个文件夹"});
                    } else {
                        if action != "folder" {
                            folders.retain(|name| name != old);
                            for link in &mut self.prefs.bookmarks {
                                if link.folder == old {
                                    link.folder = if deleting {
                                        String::new()
                                    } else {
                                        folder.to_owned()
                                    };
                                }
                            }
                        }
                        if !deleting {
                            folders.push(folder.to_owned());
                        }
                        self.persist();
                    }
                }
                result["bookmarks"] = json!(self.prefs.bookmarks);
                result["folders"] = json!(self.prefs.bookmark_folders);
            }
            "browser.history" if !c.external => {
                let previous = self.prefs.history.clone();
                match remove_visits(&mut self.prefs.history, &c.params)
                    .and_then(|_| self.save_profile())
                {
                    Ok(()) => result = json!({"ok":true,"history":self.prefs.history}),
                    Err(e) => {
                        self.prefs.history = previous;
                        result = json!({"error":e});
                    }
                }
            }
            "ui.popup.open" if !c.external => {
                if let Err(e) = self.open_popup(&c.params) {
                    result = json!({"error":e});
                }
            }
            "ui.popup.fit" if !c.external && c.params["kind"] == "extensions" => {
                if let (Some(popup), Some(shell)) = (&self.popup, &self.shell) {
                    if popup.kind == "extensions" && popup.overlay.is_valid() != 0 {
                        let anchor = popup.overlay.bounds();
                        let size = json!({"width":anchor.width, "height":c.params["height"]});
                        let rect = popup_bounds(
                            &size,
                            &shell.bounds(),
                            Some(anchor),
                            self.prefs.toolbar.edge,
                        );
                        popup.overlay.set_bounds(Some(&rect));
                    }
                }
            }
            "ui.popup.close" if !c.external => {
                if c.params["kind"].is_null()
                    || self.popup.as_ref().is_some_and(|p| {
                        p.kind == c.params["kind"]
                            && p.notice_id.as_deref() == c.params["download_id"].as_str()
                    })
                {
                    self.close_popup();
                }
            }
            "ui.downloads.choose" if !c.external => {
                if let Some(host) = self
                    .shell
                    .as_ref()
                    .and_then(|v| v.browser())
                    .and_then(|b| b.host())
                {
                    let mut callback = DirectoryPicker::new(c.reply.clone());
                    host.run_file_dialog(
                        FileDialogMode::OPEN_FOLDER,
                        Some(&CefString::from(if self.prefs.language == "en-US" {
                            "Download location"
                        } else {
                            "选择下载位置"
                        })),
                        Some(&CefString::from(self.prefs.download_directory.as_str())),
                        None,
                        Some(&mut callback),
                    );
                    return true;
                }
                result = json!({"error":"窗口尚未就绪"});
            }
            "ui.downloads.open_folder" if !c.external => {
                if let Err(e) = open_local(
                    Path::new(&self.prefs.download_directory),
                    self.prefs.language == "en-US",
                ) {
                    result = json!({"error":e});
                }
            }
            "browser.downloads" => {
                let key = strarg(&c.params, "id");
                let action = strarg(&c.params, "action");
                if ["pause", "resume", "cancel"].contains(&action) {
                    if let Some(DownloadControl {
                        callback: Some(callback),
                        cancel_requested,
                        ..
                    }) = self.download_callbacks.get_mut(key)
                    {
                        match action {
                            "pause" => callback.pause(),
                            "resume" => callback.resume(),
                            _ => {
                                *cancel_requested = true;
                                callback.cancel();
                            }
                        }
                    } else {
                        result = json!({"error":"此下载已结束或浏览器已重启"});
                    }
                } else if action == "retry" && !c.external {
                    let source = self
                        .downloads
                        .iter()
                        .find(|r| {
                            r["id"] == key && r["interrupted"] == true && r["retryable"] == true
                        })
                        .and_then(|r| r["url"].as_str())
                        .filter(|url| gesus_core::allowed_url(url) && download_source(url) == *url);
                    // A web view uses the actual profile (or the isolated private
                    // context). Never send a remote download via the shell.
                    let host = self
                        .tabs
                        .values()
                        .filter(|t| {
                            t.window_id == self.current_window
                                && !t.crashed
                                && !gesus_core::is_extensions_url(&t.url)
                        })
                        .find_map(Tab::browser)
                        .and_then(|b| b.host());
                    if let (Some(url), Some(host)) = (source, host) {
                        host.start_download(Some(&CefString::from(url)));
                    } else {
                        result = json!({"error": if self.prefs.language == "en-US" { "Open the original website to download this file again." } else { "请打开原网站重新下载此文件。" }});
                    }
                } else if action == "remove" {
                    self.downloads
                        .retain(|r| r["id"] != key || r["in_progress"] == true);
                    self.save_downloads();
                } else if ["open", "show"].contains(&action) && !c.external {
                    if let Some(row) = self.downloads.iter_mut().find(|r| r["id"] == key) {
                        let path = PathBuf::from(row["path"].as_str().unwrap_or(""));
                        let en = self.prefs.language == "en-US";
                        // Check only the file the user explicitly opened or
                        // located. A history path can point to a network drive.
                        if row["complete"] == true {
                            row["missing"] = json!(matches!(path.try_exists(), Ok(false)));
                        }
                        let target = if action == "show" {
                            path.parent().unwrap_or(&path)
                        } else {
                            path.as_path()
                        };
                        if action == "open" && row["complete"] != true {
                            result = json!({"error": if en { "Download not complete" } else { "下载尚未完成" }});
                        } else if let Err(e) = open_local(target, en) {
                            result = json!({"error":e});
                        }
                    }
                } else {
                    result = json!({"downloads":self.downloads});
                }
            }
            "browser.zoom" => {
                if let Some(tab) = self
                    .tabs
                    .get_mut(&id)
                    .filter(|t| t.url.starts_with("gc://"))
                {
                    tab.local_zoom = if c.params["reset"] == true {
                        0.0
                    } else {
                        tab.local_zoom + c.params["delta"].as_f64().unwrap_or(0.0)
                    }
                    .clamp(-4.0, 6.0);
                    let _ = c
                        .reply
                        .send(json!({"zoom":(1.2_f64.powf(tab.local_zoom)*100.0).round()}));
                    return true;
                }

                let host = self
                    .tabs
                    .get(&id)
                    .filter(|t| !t.url.starts_with("gc://"))
                    .and_then(Tab::browser)
                    .or_else(|| self.shell.as_ref().and_then(|v| v.browser()))
                    .and_then(|b| b.host());
                if let Some(host) = host {
                    let level = if c.params["reset"] == true {
                        0.0
                    } else {
                        host.zoom_level() + c.params["delta"].as_f64().unwrap_or(0.0)
                    }
                    .clamp(-4.0, 6.0);
                    host.set_zoom_level(level);
                    result = json!({"zoom":(1.2_f64.powf(level)*100.0).round()});
                }
            }
            "ui.site_info" if !c.external && id == self.active => {
                result = self
                    .tabs
                    .get(&id)
                    .and_then(site_info)
                    .unwrap_or_else(|| json!({}));
            }
            "browser.find" => {
                if let Some(host) = self
                    .tabs
                    .get(&id)
                    .filter(|t| !t.url.starts_with("gc://"))
                    .and_then(Tab::browser)
                    .or_else(|| self.shell.as_ref().and_then(|v| v.browser()))
                    .and_then(|b| b.host())
                {
                    if c.params["stop"] == true {
                        host.stop_finding(1);
                        self.find_result = json!({"count":0,"active":0});
                    } else {
                        host.find(
                            Some(&CefString::from(strarg(&c.params, "text"))),
                            (c.params["forward"] != false) as i32,
                            0,
                            (c.params["next"] == true) as i32,
                        );
                    }
                }
            }
            "browser.edit" => {
                if let Some(frame) = self
                    .tabs
                    .get(&id)
                    .and_then(Tab::browser)
                    .and_then(|b| b.focused_frame())
                {
                    match strarg(&c.params, "action") {
                        "cut" => frame.cut(),
                        "copy" => frame.copy(),
                        "paste" => frame.paste(),
                        "select_all" => frame.select_all(),
                        _ => {}
                    }
                }
            }
            "window.fullscreen" => {
                if let Some(window) = &self.window {
                    window.set_fullscreen((window.is_fullscreen() == 0) as i32);
                }
            }
            _ => return false,
        }
        let _ = c.reply.send(result);
        true
    }
}
// cef-rs iterates only mutable list handles. A const copy appears empty,
// making a real selection indistinguishable from pressing Cancel.
pub(super) fn selected_path(paths: Option<&mut CefStringList>) -> Option<String> {
    paths.and_then(|list| CefStringList::from(<*mut _>::from(list)).into_iter().next())
}

wrap_run_file_dialog_callback! {struct DirectoryPicker{reply:Reply}impl RunFileDialogCallback{
 fn on_file_dialog_dismissed(&self,paths:Option<&mut CefStringList>){
  let selected=selected_path(paths);
  if let Some(path)=selected {with_engine(|e|{e.prefs.download_directory=path.clone();e.persist();});let _=self.reply.send(json!({"ok":true,"path":path}));}
  else{let _=self.reply.send(json!({"canceled":true}));}
 }
}}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn history_edits_track_shifting_titles_and_fall_back_for_old_snapshots() {
        let history = vec![
            Link {
                url: "https://example.invalid/".into(),
                title: "Same address".into(),
                time: 0,
                folder: String::new(),
            };
            1000
        ];
        let mut edits = HistoryEdits::default();
        edits.record(HistoryEdit::Title(3));
        edits.record(HistoryEdit::Visit);
        edits.record(HistoryEdit::Title(0));
        edits.record(HistoryEdit::Visit);
        let full = edits.patch(&history, 4).unwrap();
        assert_eq!(full["entries"].as_array().unwrap().len(), 6);
        assert_eq!(full["skip"], 4);
        let recent = edits.patch(&history, 2).unwrap();
        assert_eq!(recent["entries"].as_array().unwrap().len(), 2);
        assert_eq!(recent["skip"], 1);
        assert!(edits.patch(&history[..6], 4).is_none());
        assert!(edits.patch(&history, 5).is_none());
        edits.record(HistoryEdit::Title(900));
        assert!(edits.patch(&history, 1).is_none());
        for _ in 0..=HistoryEdits::LIMIT {
            edits.record(HistoryEdit::Visit);
        }
        assert!(edits
            .patch(&history, HistoryEdits::LIMIT as u64 + 1)
            .is_none());
        assert!(edits.patch(&history, 1).is_some());
    }

    #[test]
    fn panels_keep_fractional_anchors_and_menu_edges() {
        use gesus_core::Edge;
        let window = Rect {
            width: 720,
            height: 480,
            ..Default::default()
        };
        let opts = json!({"x":243.5,"y":72.25,"width":400,"height":62});
        let panel = popup_bounds(&opts, &window, None, Edge::Right);
        assert_eq!(
            (panel.x, panel.y, panel.width, panel.height),
            (244, 72, 400, 62)
        );
        let menu = Rect {
            x: 400,
            y: 86,
            width: 312,
            height: 386,
        };
        let find = json!({"width":430,"height":62});
        let row = popup_bounds(&find, &window, Some(menu.clone()), Edge::Top);
        assert_eq!((row.x, row.y), (282, 86));
        let row = popup_bounds(&find, &window, Some(menu), Edge::Bottom);
        assert_eq!((row.x, row.y), (282, 410));
    }

    #[test]
    fn only_direct_unmodified_urls_can_retry_transient_errors() {
        let url = "https://example.org/file";
        let error = DownloadInterruptReason::NETWORK_TIMEOUT;
        assert!(retryable_download(url, url, error));
        for source in [
            "https://example.org/file?sig=sensitive",
            "blob:https://example.org/id",
            "file:///notes",
            "https://u:p@example.org/file",
        ] {
            assert!(!retryable_download(source, source, error));
        }
        assert!(!retryable_download("https://example.org/start", url, error));
        assert!(!retryable_download(
            url,
            url,
            DownloadInterruptReason::FILE_BLOCKED
        ));
    }

    #[test]
    fn downloads_only_keep_the_source_path() {
        assert_eq!(
            download_source("https://example.org:8080/video.mp4?signature=sample#time"),
            "https://example.org:8080/video.mp4"
        );
        assert_eq!(
            download_source("blob:https://example.org/123"),
            "https://example.org"
        );
        assert_eq!(download_source("data:text/plain,example"), "data:");
    }

    #[test]
    fn history_range_is_half_open_and_stale_selection_is_atomic() {
        let mut rows = [30, 20, 10]
            .into_iter()
            .map(|time| Link {
                url: "https://example.org".into(),
                title: String::new(),
                time,
                folder: String::new(),
            })
            .collect::<Vec<_>>();
        let batch = json!({"action":"batch","selection":[{"index":0,"time":30,"url":"https://example.org"},{"index":2,"time":99,"url":"https://example.org"}]});
        assert!(remove_visits(&mut rows, &batch).is_err());
        assert_eq!(rows.len(), 3);
        remove_visits(&mut rows, &json!({"action":"range","from":20,"until":30})).unwrap();
        assert_eq!(
            rows.iter().map(|r| r.time).collect::<Vec<_>>(),
            vec![30, 10]
        );
    }
    #[test]
    fn download_names_preserve_existing_and_concurrent_targets() {
        let folder = tempfile::tempdir().unwrap();
        let dir = folder.path();
        fs::write(dir.join("notes.txt"), "existing").unwrap();
        let mut reserved = std::collections::BTreeSet::new();
        let first = download_path(dir.to_str().unwrap(), "../notes.txt", &reserved);
        assert_eq!(first, dir.join("notes (1).txt"));
        reserved.insert(first);
        assert_eq!(
            download_path(dir.to_str().unwrap(), "notes.txt", &reserved),
            dir.join("notes (2).txt")
        );
        assert_eq!(
            fs::read_to_string(dir.join("notes.txt")).unwrap(),
            "existing"
        );
    }
}
wrap_find_handler! {pub(super) struct Finder;impl FindHandler{
 fn on_find_result(&self,_browser:Option<&mut Browser>,_identifier:i32,count:i32,_rect:Option<&Rect>,active:i32,_final_update:i32){with_engine(|e|e.find_result=json!({"count":count,"active":active}));}
}}
wrap_focus_handler! {
    pub(super) struct Focus;
    impl FocusHandler {
        #[cfg(target_os = "macos")]
        fn on_set_focus(&self, browser: Option<&mut Browser>, source: FocusSource) -> i32 {
            if source != FocusSource::NAVIGATION {
                return 0;
            }
            let allowed = crate::mac::is_active()
                && browser_view_get_for_browser(browser).is_some_and(|view| {
                    view.is_drawn() != 0 && view.window().is_some_and(|w| w.is_active() != 0)
                });
            i32::from(!allowed)
        }
        fn on_got_focus(&self, browser: Option<&mut Browser>) {
            let id = browser.as_ref().map(|b| b.identifier());
            let mut close = false;
            with_engine(|e| {
                if let Some(owner) = id.and_then(|id| e.browser_window(id)) {
                    e.select_window(owner);
                }
                close = e.popup.as_ref().is_some_and(|p| {
                    p.created.elapsed() > Duration::from_millis(180)
                        && p.kind != "find"
                        && p.kind != "address"
                        && p.view.browser().is_some_and(|b| Some(b.identifier()) != id)
                });
            });
            if close {
                let mut task = DismissPopup::new(self_current_window(), None);
                post_task(ThreadId::UI, Some(&mut task));
            }
        }
    }
}
wrap_task! {
    pub(super) struct DismissPopup {
        id: u32,
        browser: Option<i32>,
    }
    impl Task {
        fn execute(&self) {
            with_engine(|e| {
                let previous = e.current_window;
                if e.select_window(self.id) {
                    // The user may already have opened a replacement panel.
                    if self.browser.is_none_or(|id| e.popup.as_ref().and_then(|p|p.view.browser()).is_some_and(|b| b.identifier() == id)) {
                        e.close_popup();
                    }
                    e.select_window(previous);
                }
            });
        }
    }
}
