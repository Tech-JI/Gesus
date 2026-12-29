//! Platform-independent preferences, URL normalization, and local browser data.
use anyhow::{bail, Context, Result};
use serde::{Deserialize, Serialize};
use std::{fs, path::Path};
use url::Url;

/// Reuse an existing local profile after the application rename. No data is moved
/// or overwritten; fresh installations use the Gesus data directory.
pub fn profile_dir() -> Result<std::path::PathBuf> {
    for name in ["GESUS_PROFILE", "GC_BROWSER_PROFILE"] {
        if let Ok(path) = std::env::var(name) {
            return Ok(path.into());
        }
    }
    let current = directories::ProjectDirs::from("cn", "TechJI", "Gesus")
        .context("无法定位本机配置目录")?
        .data_local_dir()
        .to_path_buf();
    let legacy = directories::ProjectDirs::from("cn", "TechJI", "GC Browser")
        .context("无法定位旧版配置目录")?
        .data_local_dir()
        .to_path_buf();
    Ok(if !current.exists() && legacy.exists() {
        legacy
    } else {
        current
    })
}

pub const VERSION: &str = env!("GESUS_VERSION");
pub const WIDGETS: &[&str] = &[
    "calendar",
    "upcoming",
    "assignments",
    "notices",
    "dining",
    "card",
    "mail",
    "schedule",
    "planner",
    "degree",
    "activities",
    "links",
    "notes",
    "todos",
    "countdown",
    "focus",
    "bookmarks",
    "downloads",
    "clock",
    "connections",
    "search",
    "reading",
];
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Edge {
    Top,
    Bottom,
    Left,
    Right,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct Dock {
    pub edge: Edge,
    pub visible: bool,
}
impl Default for Dock {
    fn default() -> Self {
        Self {
            edge: Edge::Top,
            visible: true,
        }
    }
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Widget {
    pub id: String,
    pub width: u8,
    #[serde(default)]
    pub height: u8,
    #[serde(default)]
    pub column: u8,
    #[serde(default)]
    pub split: u8,
    pub enabled: bool,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct WebReader {
    pub mode: String,
    pub brightness: u8,
    pub contrast: u8,
    pub sepia: u8,
    pub skip_dark: bool,
    /// Per-host overrides only. Never retain a path, query, credentials or port.
    pub sites: std::collections::BTreeMap<String, bool>,
}
impl Default for WebReader {
    fn default() -> Self {
        Self {
            mode: "auto".into(),
            brightness: 100,
            contrast: 100,
            sepia: 0,
            skip_dark: true,
            sites: Default::default(),
        }
    }
}
impl WebReader {
    fn validate(&mut self) {
        if !matches!(self.mode.as_str(), "auto" | "always" | "off") {
            self.mode = "auto".into();
        }
        self.brightness = self.brightness.clamp(75, 120);
        self.contrast = self.contrast.clamp(75, 125);
        self.sepia = self.sepia.min(60);
        let mut count = 0;
        self.sites.retain(|host, _| {
            if count >= 256
                || host.len() > 253
                || host.is_empty()
                || !Url::parse(&format!("https://{host}/"))
                    .is_ok_and(|u| u.host_str() == Some(host.as_str()))
            {
                return false;
            }
            count += 1;
            true
        });
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct CanvasDesign {
    pub accent: String,
    pub cover: String,
    pub grades: String,
    pub search: bool,
    pub card_tasks: bool,
    pub course_plan: bool,
    pub file_archive: bool,
    pub progress: String,
    pub outer_progress: String,
    pub week_start: String,
    pub group_dates: bool,
}

impl Default for CanvasDesign {
    fn default() -> Self {
        Self {
            accent: "browser".into(),
            cover: "course".into(),
            grades: "always".into(),
            search: true,
            card_tasks: true,
            course_plan: true,
            file_archive: true,
            progress: "ring".into(),
            outer_progress: "off".into(),
            week_start: "monday".into(),
            group_dates: false,
        }
    }
}

impl CanvasDesign {
    fn validate(&mut self) {
        for (value, allowed) in [
            (
                &mut self.accent,
                &["browser", "sage", "apricot", "iris"][..],
            ),
            (&mut self.cover, &["course", "pattern", "compact"]),
            (&mut self.grades, &["always", "hover", "hidden"]),
            (&mut self.outer_progress, &["off", "month", "all"]),
            (&mut self.progress, &["ring", "bar", "text"]),
            (&mut self.week_start, &["monday", "sunday", "rolling"]),
        ] {
            if !allowed.contains(&value.as_str()) {
                *value = allowed[0].into();
            }
        }
    }
}

#[derive(Debug, Default, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum McpBrowserAccess {
    #[default]
    Tabs,
    Read,
    Control,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct Preferences {
    pub schema: u32,
    pub theme: String,
    pub accent_color: String,
    pub appearance_style: String,
    pub background: String,
    pub web_reader: WebReader,
    pub canvas_theme: bool,
    pub canvas_photo: String,
    pub toolbar_buttons: Vec<String>,
    pub search_suggestions: bool,
    pub font_size: u8,
    pub tabs: Dock,
    pub toolbar: Dock,
    pub sidebar: Dock,
    #[serde(default)]
    pub browser_ui_version: u8,
    pub language: String,
    pub show_bookmarks_bar: bool,
    pub download_directory: String,
    pub ask_download_location: bool,
    pub show_download_notice: bool,
    pub bookmark_folders: Vec<String>,
    pub widgets: Vec<Widget>,
    #[serde(default)]
    pub dashboard_version: u8,
    pub quick_links: Vec<String>,
    pub restore_tabs: bool,
    pub mcp_enabled: bool,
    pub mcp_browser_access: McpBrowserAccess,
    pub mcp_campus_access: bool,
    pub auto_update_check: bool,
    pub campus_consent: Option<bool>,
    pub canvas_auto_sync: bool,
    pub canvas_plus: bool,
    pub project_plus: bool,
    pub booking_plus: bool,
    pub booking_rooms: bool,
    pub booking_labs: bool,
    pub booking_library: bool,
    pub booking_only_free: bool,
    pub booking_stars_first: bool,
    pub booking_duration: u16,
    pub canvas_design: CanvasDesign,
    pub canvas_dashboard: bool,
    pub canvas_grades: bool,
    pub media_tools: bool,
    pub card_spending: bool,
    pub mail_unread: bool,
    pub atlas_auto_submit: bool,
    pub quick_login: bool,
    pub quick_login_sites: Vec<String>,
    pub release_repository: String,
    pub search_engine: String,
    pub notes: String,
    pub todos: Vec<Todo>,
    pub activity_filters: ActivityFilters,
    pub notice_filters: NoticeFilters,
    pub schedule_week_view: bool,
    // Preserve older profiles' draft data, outside the live timetable.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub course_drafts: Vec<CourseDraft>,
    /// Opaque account/term/round keys and locally selected section fingerprints.
    pub course_plans: std::collections::BTreeMap<String, Vec<String>>,
    pub dismissed_announcements: Vec<String>,
    pub countdown_date: String,
    pub countdown_title: String,
    pub bookmarks: Vec<Link>,
    pub history: Vec<Link>,
    pub reading: Vec<Link>,
    pub saved_tabs: Vec<String>,
    pub saved_tab_flags: Vec<TabFlags>,
}
#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct TabFlags {
    pub pinned: bool,
    pub muted: bool,
    pub active: bool,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct NoticeFilters {
    pub jwc: bool,
    pub gc: bool,
    pub canvas: bool,
    pub topics: String,
}
impl Default for NoticeFilters {
    fn default() -> Self {
        Self {
            jwc: true,
            gc: true,
            canvas: true,
            topics: String::new(),
        }
    }
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct ActivityFilters {
    pub conflict: ConflictMode,
    pub include: String,
    pub exclude: String,
    pub days: u16,
    pub strict: bool,
    pub open: bool,
}
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ConflictMode {
    Off,
    #[default]
    Warn,
    Hide,
}
impl Default for ActivityFilters {
    fn default() -> Self {
        Self {
            include: String::new(),
            exclude: String::new(),
            conflict: ConflictMode::Warn,
            days: 30,
            strict: false,
            open: false,
        }
    }
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CourseDraft {
    pub id: String,
    pub title: String,
    pub code: String,
    pub term: String,
    pub room: String,
    pub day: u8,
    pub period: String,
    pub weeks: String,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Todo {
    pub id: String,
    pub text: String,
    pub done: bool,
    #[serde(default)]
    pub due_at: Option<String>,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Link {
    pub title: String,
    pub url: String,
    pub time: u64,
    #[serde(default)]
    pub folder: String,
}
fn ensure_drafts(rows: &[CourseDraft]) -> Result<()> {
    if rows.len() > 250
        || rows.iter().any(|x| {
            !(1..=7).contains(&x.day)
                || x.title.trim().is_empty()
                || x.title.len() > 512
                || x.code.len() > 160
                || x.room.len() > 256
                || x.id.len() > 64
                || x.weeks.len() > 180
                || x.term.len() > 16
                || x.period.len() > 10
        })
    {
        bail!("模拟课表数据无效")
    }
    Ok(())
}
impl Default for Preferences {
    fn default() -> Self {
        Self {
            schema: 1,
            theme: "system".into(),
            accent_color: "#275ec5".into(),
            appearance_style: "classic".into(),
            background: "plain".into(),
            web_reader: WebReader::default(),
            canvas_theme: true,
            canvas_photo: String::new(),
            toolbar_buttons: ["forward", "home", "addons", "downloads", "account"]
                .map(String::from)
                .into(),
            search_suggestions: false,
            font_size: 16,
            tabs: Dock::default(),
            toolbar: Dock::default(),
            sidebar: Dock {
                edge: Edge::Left,
                visible: false,
            },
            browser_ui_version: 1,
            language: "zh-CN".into(),
            show_bookmarks_bar: false,
            download_directory: String::new(),
            ask_download_location: false,
            show_download_notice: true,
            bookmark_folders: vec![],
            widgets: [
                ("links", 3),
                ("calendar", 2),
                ("upcoming", 2),
                ("assignments", 2),
                ("notices", 2),
                ("schedule", 2),
                ("dining", 2),
                ("notes", 2),
            ]
            .into_iter()
            .map(|(id, width)| Widget {
                id: id.into(),
                width,
                height: 0,
                column: 0,
                split: 0,
                enabled: true,
            })
            .collect(),
            dashboard_version: 3,
            quick_links: [
                "sjtu-canvas",
                "sjtu-my",
                "gc-mydegree",
                "sjtu-mail",
                "sjtu-library",
                "gc-registration",
                "sjtu-sports",
                "jwb-dining",
                "techji-atlas",
            ]
            .into_iter()
            .map(str::to_owned)
            .collect(),
            restore_tabs: false,
            mcp_enabled: false,
            mcp_browser_access: McpBrowserAccess::Tabs,
            mcp_campus_access: false,
            auto_update_check: true,
            campus_consent: None,
            canvas_auto_sync: true,
            canvas_plus: true,
            project_plus: true,
            booking_plus: true,
            booking_rooms: true,
            booking_labs: true,
            booking_library: true,
            booking_only_free: false,
            booking_stars_first: false,
            booking_duration: 60,
            canvas_design: CanvasDesign::default(),
            canvas_dashboard: true,
            canvas_grades: true,
            media_tools: true,
            card_spending: false,
            mail_unread: false,
            atlas_auto_submit: false,
            quick_login: false,
            quick_login_sites: ["degree", "bpm", "canvas", "academics"]
                .map(String::from)
                .into(),
            release_repository: "Tech-JI/Gesus".into(),
            search_engine: "bing".into(),
            notes: String::new(),
            todos: vec![],
            activity_filters: ActivityFilters::default(),
            notice_filters: NoticeFilters::default(),
            schedule_week_view: false,
            course_drafts: vec![],
            course_plans: Default::default(),
            dismissed_announcements: vec![],
            countdown_date: String::new(),
            countdown_title: String::new(),
            bookmarks: vec![
                Link {
                    title: "Canvas".into(),
                    url: "https://oc.sjtu.edu.cn/".into(),
                    time: 0,
                    folder: String::new(),
                },
                Link {
                    title: "教学信息服务网".into(),
                    url: "https://i.sjtu.edu.cn/".into(),
                    time: 0,
                    folder: String::new(),
                },
            ],
            history: vec![],
            reading: vec![],
            saved_tabs: vec![],
            saved_tab_flags: vec![],
        }
    }
}
impl Preferences {
    pub fn validate(&mut self) -> Result<()> {
        if self.schema > 1 {
            bail!("配置来自较新版本，请先更新浏览器")
        }
        self.font_size = self.font_size.clamp(14, 20);
        if !["light", "dark", "system"].contains(&self.theme.as_str()) {
            self.theme = "system".into();
        }
        if self.accent_color.len() != 7
            || !self.accent_color.starts_with('#')
            || !self.accent_color.as_bytes()[1..]
                .iter()
                .all(u8::is_ascii_hexdigit)
        {
            self.accent_color = "#275ec5".into();
        }
        self.accent_color.make_ascii_lowercase();
        if !matches!(
            self.appearance_style.as_str(),
            "classic" | "soft" | "compact"
        ) {
            self.appearance_style = "classic".into();
        }
        if !matches!(
            self.background.as_str(),
            "plain" | "grid" | "glow" | "waves" | "photo"
        ) {
            self.background = "plain".into();
        }
        self.web_reader.validate();
        self.canvas_design.validate();
        if !matches!(self.booking_duration, 30 | 60 | 90 | 120 | 150 | 180) {
            self.booking_duration = 60;
        }
        if self.canvas_photo.len() > 36 {
            self.canvas_photo.clear();
        }
        let mut buttons = std::collections::HashSet::new();
        self.toolbar_buttons.retain(|v| {
            matches!(
                v.as_str(),
                "forward"
                    | "home"
                    | "addons"
                    | "downloads"
                    | "account"
                    | "bookmarks"
                    | "history"
                    | "reading"
            ) && buttons.insert(v.clone())
        });
        if !matches!(self.search_engine.as_str(), "bing" | "google" | "baidu") {
            self.search_suggestions = false;
            // An invalid saved template must not redirect searches to a
            // different provider or prevent the user from opening settings.
            if custom_search(&self.search_engine).is_none() {
                self.search_engine.clear();
            }
        }
        if !["zh-CN", "en-US"].contains(&self.language.as_str()) {
            self.language = "zh-CN".into();
        }
        if self.browser_ui_version < 1 {
            self.sidebar.visible = false;
            self.browser_ui_version = 1;
        }
        self.quick_login_sites.retain(|id| {
            matches!(
                id.as_str(),
                "degree" | "bpm" | "canvas" | "academics" | "latex" | "atlas" | "other"
            )
        });
        self.quick_login_sites.sort();
        self.quick_login_sites.dedup();
        self.bookmark_folders.sort();
        self.bookmark_folders.dedup();
        self.bookmark_folders.truncate(100);
        if self.download_directory.len() > 4096 {
            bail!("下载目录过长")
        }
        if self.dashboard_version < 2 {
            let order = ["links", "calendar", "upcoming", "assignments", "notes"];
            for id in order {
                if let Some(w) = self.widgets.iter_mut().find(|w| w.id == id) {
                    w.width = if id == "links" { 3 } else { 2 };
                } else if id == "upcoming" {
                    self.widgets.push(Widget {
                        id: id.into(),
                        width: 2,
                        height: 0,
                        column: 0,
                        split: 0,
                        enabled: true,
                    });
                }
            }
            self.widgets
                .sort_by_key(|w| order.iter().position(|id| *id == w.id).unwrap_or(10));
            self.restore_tabs = false;
            self.dashboard_version = 2;
        }
        if self.dashboard_version < 3 {
            // Preserve access to the old notices tab without moving existing widgets.
            if self
                .widgets
                .iter()
                .any(|w| w.id == "assignments" && w.enabled)
                && !self.widgets.iter().any(|w| w.id == "notices")
            {
                self.widgets.push(Widget {
                    id: "notices".into(),
                    width: 2,
                    height: 5,
                    column: 0,
                    split: 0,
                    enabled: true,
                });
            }
            self.dashboard_version = 3;
        }
        self.quick_links.truncate(32);
        self.dismissed_announcements.truncate(1000);
        if self.activity_filters.include.len() > 1000
            || self.activity_filters.exclude.len() > 1000
            || !matches!(self.activity_filters.days, 7 | 14 | 30 | 90)
        {
            bail!("Invalid activity filters")
        }
        if self.notice_filters.topics.len() > 1000 {
            bail!("Invalid notice filters")
        }
        ensure_drafts(&self.course_drafts)?;
        let fingerprint = |s: &String| s.len() == 64 && s.bytes().all(|c| c.is_ascii_hexdigit());
        if self.course_plans.len() > 128
            || self.course_plans.iter().any(|(scope, ids)| {
                !fingerprint(scope) || ids.len() > 60 || !ids.iter().all(fingerprint)
            })
        {
            bail!("Invalid course plan")
        }
        let mut ids = std::collections::HashSet::new();
        self.widgets
            .retain(|w| WIDGETS.contains(&w.id.as_str()) && ids.insert(w.id.clone()));
        for w in &mut self.widgets {
            let (max_width, min, default, max) = match w.id.as_str() {
                "planner" => (2, 2, 4, 7),
                "card" => (2, 3, 3, 7),
                "mail" => (2, 2, 3, 5),
                "links" => (3, 2, 2, 5),
                "calendar" => (3, 3, 3, 5),
                "assignments" => (3, 5, 5, 14),
                "notices" => (3, 3, 5, 12),
                "notes" => (3, 3, 5, 14),
                "upcoming" => (3, 3, 3, 8),
                "search" => (3, 2, 2, 3),
                "dining" => (3, 3, 5, 7),
                "activities" | "schedule" | "degree" => (3, 4, 5, 12),
                "connections" => (2, 3, 3, 6),
                "clock" | "focus" | "countdown" => (2, 3, 4, 6),
                _ => (3, 3, 4, 12),
            };
            w.width = w.width.clamp(1, max_width);
            w.column = w.column.min(match w.width {
                1 => 5,
                2 => 4,
                _ => 1,
            });
            w.split = if w.id == "assignments" && w.split != 0 {
                w.split.clamp(16, 52)
            } else {
                0
            };
            w.height = if w.height == 0 {
                default
            } else {
                w.height.clamp(min, max)
            };
        }
        self.history.retain(|link| {
            !link.url.starts_with("tab:")
                && !link.url.to_ascii_lowercase().contains("://tab:")
                && campus_login(&link.url).is_none()
                && !link.title.contains("otp_hint=")
                && !link.title.contains("answer_id=")
        });
        self.history.truncate(1000);
        let flags = std::mem::take(&mut self.saved_tab_flags);
        (self.saved_tabs, self.saved_tab_flags) = std::mem::take(&mut self.saved_tabs)
            .into_iter()
            .enumerate()
            .filter(|(_, url)| allowed_url(url) && campus_login(url).is_none())
            .take(50)
            .map(|(i, url)| (url, flags.get(i).copied().unwrap_or_default()))
            .unzip();
        if self.notes.len() > 1_000_000 || self.todos.len() > 2000 {
            bail!("本机配置过大")
        }
        if !self.release_repository.is_empty() && !valid_repository(&self.release_repository) {
            bail!("仓库格式应为 owner/repository")
        }
        Ok(())
    }
    pub fn load(path: &Path) -> Result<Self> {
        if !path.exists() {
            return Ok(Self::default());
        }
        let mut value: Self =
            serde_json::from_slice(&fs::read(path)?).context("无法读取本机配置，原文件已保留")?;
        if value.dashboard_version < 3 || value.browser_ui_version < 1 {
            let backup = path.with_file_name(format!(
                "preferences.before-ui-migration-{}.json",
                std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .unwrap_or_default()
                    .as_millis()
            ));
            if !backup.exists() {
                fs::copy(path, &backup).context("无法备份原首页布局")?;
            }
        }
        value.validate()?;
        Ok(value)
    }
    pub fn save(&mut self, path: &Path) -> Result<()> {
        self.validate()?;
        if let Some(p) = path.parent() {
            fs::create_dir_all(p)?;
        }
        let tmp = path.with_extension("json.new");
        fs::write(&tmp, serde_json::to_vec_pretty(self)?)?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&tmp, fs::Permissions::from_mode(0o600))?;
        }
        // std::fs::rename replaces an existing file on supported desktop platforms.
        fs::rename(tmp, path)?;
        Ok(())
    }
}
pub fn valid_repository(value: &str) -> bool {
    let parts: Vec<_> = value.split('/').collect();
    parts.len() == 2
        && parts.iter().all(|p| {
            !p.is_empty()
                && p.len() <= 100
                && p.chars()
                    .all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c))
        })
}
#[derive(Debug, PartialEq, Eq)]
pub enum CampusLogin {
    Canvas,
    Callback,
    JAccount,
    Atlas,
}

pub fn campus_login(value: &str) -> Option<CampusLogin> {
    let url = Url::parse(value).ok()?;
    if url.scheme() != "https" || url.port().is_some() {
        return None;
    }
    let path = url.path().trim_end_matches('/');
    match url.host_str()? {
        "atlas.gcers.org" if path == "/callback" => Some(CampusLogin::Atlas),
        "wj.sjtu.edu.cn"
            if url.query_pairs().any(|(k, _)| {
                matches!(k.as_ref(), "otp_hint" | "code" | "access_token" | "ticket")
            }) =>
        {
            Some(CampusLogin::Atlas)
        }
        "oc.sjtu.edu.cn" if path == "/login/oauth2/callback" => Some(CampusLogin::Callback),
        "oc.sjtu.edu.cn" if path == "/login" || path.starts_with("/login/") => {
            Some(CampusLogin::Canvas)
        }
        "jaccount.sjtu.edu.cn"
            if path.starts_with("/oauth2/") || path.starts_with("/jaccount/") =>
        {
            Some(CampusLogin::JAccount)
        }
        _ => None,
    }
}

pub fn tab_address(value: &str) -> &str {
    if let Some((address, _)) = value.split_once(['?', '#']) {
        if matches!(
            campus_login(value),
            Some(CampusLogin::Callback | CampusLogin::Atlas)
        ) || value.contains("otp_hint")
            && matches!(
                Url::parse(value)
                    .ok()
                    .and_then(|v| v.host_str().map(String::from))
                    .as_deref(),
                Some("wj.sjtu.edu.cn" | "jaccount.sjtu.edu.cn")
            )
        {
            return address;
        }
    }
    value
}

pub fn allowed_url(value: &str) -> bool {
    Url::parse(value)
        .map(|u| {
            ["http", "https"].contains(&u.scheme())
                && u.host_str().is_some()
                && !(u.host_str() == Some("tab") && value.to_ascii_lowercase().contains("://tab:"))
                && u.username().is_empty()
                && u.password().is_none()
        })
        .unwrap_or(false)
}
pub fn is_extensions_url(value: &str) -> bool {
    Url::parse(value).is_ok_and(|u| {
        u.scheme() == "chrome"
            && u.host_str() == Some("extensions")
            && u.username().is_empty()
            && u.password().is_none()
            && u.port().is_none()
    })
}
pub fn normalize_url(value: &str, search: &str) -> Result<String> {
    let s = value.trim();
    if s.is_empty() {
        bail!("请输入网址")
    }
    if is_extensions_url(s) {
        let mut parsed = Url::parse(s)?;
        if parsed.path().is_empty() {
            parsed.set_path("/");
        }
        return Ok(parsed.into());
    }
    if s.starts_with("tab:") || s.starts_with("http://tab:") || s.starts_with("https://tab:") {
        bail!("内部拖拽标记不是网页地址");
    }
    if let Some(route) = s.strip_prefix("gc://") {
        if !matches!(
            route.split('/').next(),
            Some(
                "home"
                    | "campus"
                    | "settings"
                    | "automation"
                    | "calendar"
                    | "bookmarks"
                    | "history"
                    | "downloads"
                    | "reading"
            )
        ) {
            bail!("未知的浏览器页面")
        }
        return Ok(s.into());
    }
    if allowed_url(s) {
        return Ok(s.into());
    }
    if s.contains("://")
        || s.starts_with("javascript:")
        || s.starts_with("file:")
        || s.starts_with("data:")
    {
        bail!("此地址不能作为普通网页打开")
    }
    if !s.contains(char::is_whitespace) && (s.contains('.') || s.starts_with("localhost")) {
        let u = format!("https://{s}");
        if allowed_url(&u) {
            return Ok(u);
        }
    }
    search_url(s, search)
}

// Keep this grammar in sync with customSearch in desktop/src/suggestions.ts.
// Accept one query key and a literal %s. No credentials, fixed parameters,
// fragments, escapes or placeholders in the authority or path.
fn custom_search(template: &str) -> Option<(Url, &str)> {
    if template.len() > 2048 {
        return None;
    }
    let (base, key) = template.strip_suffix("=%s")?.split_once('?')?;
    let endpoint = base.strip_prefix("https://")?;
    if endpoint.starts_with('/')
        || !endpoint
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b".:~/_-[]".contains(&b))
        || key.is_empty()
        || !key
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"._~-".contains(&b))
        || !allowed_url(base)
    {
        return None;
    }
    Some((Url::parse(base).ok()?, key))
}

pub fn valid_search_engine(engine: &str) -> bool {
    matches!(engine, "bing" | "google" | "baidu") || custom_search(engine).is_some()
}

/// Selections and suggested terms must always be searched, even if they look like URLs.
pub fn search_url(s: &str, search: &str) -> Result<String> {
    let (mut u, key) = match search {
        "google" => (Url::parse("https://www.google.com/search")?, "q"),
        "baidu" => (Url::parse("https://www.baidu.com/s")?, "wd"),
        "bing" => (Url::parse("https://www.bing.com/search")?, "q"),
        _ => custom_search(search)
            .context("请先在设置中选择有效的搜索引擎 / Choose a valid search engine in Settings")?,
    };
    u.query_pairs_mut().append_pair(key, s);
    Ok(u.into())
}
pub fn is_campus_url(s: &str) -> bool {
    Url::parse(s)
        .ok()
        .and_then(|u| {
            u.host_str()
                .map(|h| h == "sjtu.edu.cn" || h.ends_with(".sjtu.edu.cn"))
        })
        .unwrap_or(false)
}
pub fn release_version(value: &str) -> Result<semver::Version> {
    let mut parsed = semver::Version::parse(value.strip_prefix('v').unwrap_or(value))?;
    let pre = parsed.pre.as_str();
    for stage in ["alpha", "beta", "rc"] {
        if let Some(number) = pre
            .strip_prefix(stage)
            .filter(|s| !s.is_empty() && s.bytes().all(|c| c.is_ascii_digit()))
        {
            let number = number.trim_start_matches('0');
            let number = if number.is_empty() { "0" } else { number };
            parsed.pre = semver::Prerelease::new(&format!("{stage}.{number}"))?;
            break;
        }
    }
    Ok(parsed)
}
pub fn newer_release(current: &str, tag: &str) -> Result<bool> {
    Ok(release_version(tag)?
        .cmp_precedence(&release_version(current)?)
        .is_gt())
}
pub fn preview_channel(current: &str) -> bool {
    release_version(current).is_ok_and(|v| !v.pre.is_empty() && !v.pre.as_str().starts_with("dev"))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn built_ins_migrate_without_enabling_automatic_sign_in() {
        let mut p: Preferences = serde_json::from_str("{}").unwrap();
        p.validate().unwrap();
        assert!(
            p.canvas_plus
                && p.canvas_dashboard
                && p.canvas_grades
                && p.canvas_theme
                && p.media_tools
        );
        assert!(!p.quick_login && !p.search_suggestions);
        assert!(p.canvas_photo.is_empty());
        assert_eq!(
            p.quick_login_sites,
            ["academics", "bpm", "canvas", "degree"]
        );
        p.quick_login = true;
        p.quick_login_sites = ["latex", "atlas", "bpm", "bpm", "unknown"]
            .map(String::from)
            .into();
        p.validate().unwrap();
        let restored: Preferences =
            serde_json::from_value(serde_json::to_value(p).unwrap()).unwrap();
        assert!(restored.quick_login);
        assert_eq!(restored.quick_login_sites, ["atlas", "bpm", "latex"]);
    }

    #[test]
    fn canvas_plus_keeps_the_two_previous_choices() {
        for (dashboard, grades) in [(false, true), (true, false), (false, false)] {
            let mut p: Preferences = serde_json::from_value(serde_json::json!({
                "canvas_dashboard":dashboard, "canvas_grades":grades
            }))
            .unwrap();
            p.validate().unwrap();
            p.canvas_plus = false;
            p.canvas_design.progress = "bar".into();
            p.canvas_design.outer_progress = "month".into();
            p.validate().unwrap();
            let stored: Preferences =
                serde_json::from_value(serde_json::to_value(p).unwrap()).unwrap();
            assert!(!stored.canvas_plus);
            assert_eq!(
                (stored.canvas_dashboard, stored.canvas_grades),
                (dashboard, grades)
            );
            assert_eq!(stored.canvas_design.progress, "bar");
            assert_eq!(stored.canvas_design.outer_progress, "month");
            assert_eq!(stored.web_reader, WebReader::default());
        }
    }

    #[test]
    fn appearance_and_site_rules_accept_only_supported_values() {
        let mut p: Preferences = serde_json::from_value(serde_json::json!({
            "accent_color":"#fff;display:none", "appearance_style":"tiny", "background":"url(foo)",
            "toolbar_buttons":["back", "history", "history", "home", "custom"],
            "canvas_design":{"accent":"url(foo)", "grades":"public", "cover":"photo", "week_start":"friday", "outer_progress":"year"},
            "web_reader":{"mode":"unknown", "brightness":253, "contrast":0, "sepia":99,
                "sites":{"news.example.org":false, "bar.org/path":true,"name@example.org":true, "example.org:88":false,"":false}}
        })).unwrap();
        p.validate().unwrap();
        assert_eq!(p.accent_color, "#275ec5");
        assert_eq!(p.appearance_style, "classic");
        assert_eq!(p.background, "plain");
        assert_eq!(p.toolbar_buttons, ["history", "home"]);
        assert_eq!(p.canvas_design, CanvasDesign::default());
        let reader = p.web_reader;
        assert_eq!(reader.mode, "auto");
        assert_eq!(
            (reader.brightness, reader.contrast, reader.sepia),
            (120, 75, 60)
        );
        assert_eq!(
            reader.sites,
            [("news.example.org".to_string(), false)].into()
        );
    }

    #[test]
    fn normalizes_and_rejects_unsafe_schemes() {
        assert_eq!(
            normalize_url("oc.sjtu.edu.cn", "bing").unwrap(),
            "https://oc.sjtu.edu.cn"
        );
        assert!(normalize_url("javascript:alert(1)", "bing").is_err());
        for marker in ["tab:1", "tab:123", "http://tab:1/", "https://tab:12/"] {
            assert!(normalize_url(marker, "bing").is_err(), "{marker}");
        }
        assert_eq!(
            normalize_url("chrome://extensions", "bing").unwrap(),
            "chrome://extensions/"
        );
        assert!(normalize_url("file:///etc/passwd", "bing").is_err());
        assert!(normalize_url("https://name:password@example.com", "bing").is_err());
        assert!(normalize_url("课程 查询", "bing")
            .unwrap()
            .starts_with("https://www.bing.com/search?q="));
    }
    #[test]
    fn custom_search_is_explicit_and_never_uses_builtin_suggestions() {
        let template = "https://search.example.org/lookup?term=%s";
        let mut prefs = Preferences {
            search_engine: template.into(),
            search_suggestions: true,
            ..Default::default()
        };
        prefs.validate().unwrap();
        assert!(!prefs.search_suggestions);
        assert_eq!(prefs.search_engine, template);
        assert_eq!(
            normalize_url("课程 & x=1#2", template).unwrap(),
            "https://search.example.org/lookup?term=%E8%AF%BE%E7%A8%8B+%26+x%3D1%232"
        );
        // Text selected in a context menu is always a query, even a URL.
        assert_eq!(
            search_url("https://example.org/", "https://search.test?q=%s").unwrap(),
            "https://search.test/?q=https%3A%2F%2Fexample.org%2F"
        );
        for invalid in [
            "custom",
            "http://example.org/?q=%s",
            "https://me@example.org/?q=%s",
            "https://example.org/?x=fixed&q=%s",
            "https://example.org/?q=%s&x=%s",
            "https://example.org/?q=%s#ref",
            "https://example.org/%s?q=%s",
            "https://example.org/?=%s",
            "https://example.org/?q=prefix%s",
            "https:///example.org/?q=%s",
            "https://tab:1/?q=%s",
        ] {
            assert!(!valid_search_engine(invalid), "{invalid}");
            assert!(search_url("private", invalid).is_err());
            prefs.search_engine = invalid.into();
            prefs.search_suggestions = true;
            prefs.validate().unwrap();
            assert!(!prefs.search_suggestions);
            assert!(normalize_url("private", &prefs.search_engine).is_err());
        }
    }
    #[test]
    fn domain_matching_is_not_a_substring() {
        assert!(is_campus_url("https://oc.sjtu.edu.cn/"));
        assert!(!is_campus_url("https://sjtu.edu.cn.attacker.test/"));
        assert!(!is_campus_url("https://not-sjtu.edu.cn/"));
    }
    #[test]
    fn retains_expanded_shortcut_selection() {
        let mut prefs = Preferences::default();
        prefs
            .quick_links
            .extend(["sjtu-pan", "sjtu-map", "sjtu-latex", "sjtu-shuiyuan"].map(String::from));
        let selected = prefs.quick_links.clone();
        prefs.validate().unwrap();
        assert_eq!(prefs.quick_links, selected);
    }
    #[test]
    fn course_plans_are_optional_and_only_store_bounded_fingerprints() {
        let mut old = serde_json::to_value(Preferences::default()).unwrap();
        old.as_object_mut().unwrap().remove("course_plans");
        let mut prefs: Preferences = serde_json::from_value(old).unwrap();
        assert!(prefs.course_plans.is_empty());
        let scope = "a".repeat(64);
        prefs
            .course_plans
            .insert(scope.clone(), vec!["b".repeat(64)]);
        prefs.validate().unwrap();
        prefs
            .course_plans
            .insert(scope.clone(), vec!["c".repeat(64); 61]);
        assert!(prefs.validate().is_err());
        prefs.course_plans.insert(scope, vec!["raw-section".into()]);
        assert!(prefs.validate().is_err());
    }
    #[test]
    fn timetable_preferences_preserve_existing_drafts_only() {
        let mut p = Preferences::default();
        assert!(!p.schedule_week_view);
        assert!(serde_json::to_value(&p)
            .unwrap()
            .get("course_drafts")
            .is_none());
        p.schedule_week_view = true;
        let mut saved = serde_json::to_value(&p).unwrap();
        saved["course_drafts"] = serde_json::json!([{
            "id":"legacy", "title":"Old plan", "code":"E101", "term":"2026-3",
            "day":1, "room":"A", "period":"1-2", "weeks":"1-8"
        }]);
        let mut restored: Preferences = serde_json::from_value(saved).unwrap();
        restored.validate().unwrap();
        assert!(restored.schedule_week_view);
        assert_eq!(restored.course_drafts[0].title, "Old plan");
        assert_eq!(
            serde_json::to_value(restored).unwrap()["course_drafts"][0]["id"],
            "legacy"
        );
    }
    #[test]
    fn split_notices_once_for_existing_task_users() {
        let mut p = Preferences {
            dashboard_version: 2,
            ..Default::default()
        };
        p.widgets.retain(|w| w.id != "notices");
        let ids: Vec<_> = p.widgets.iter().map(|w| w.id.clone()).collect();
        let mut hidden = p.clone();
        hidden
            .widgets
            .iter_mut()
            .find(|w| w.id == "assignments")
            .unwrap()
            .enabled = false;
        hidden.validate().unwrap();
        assert!(!hidden.widgets.iter().any(|w| w.id == "notices"));
        p.validate().unwrap();
        assert_eq!(p.widgets.len(), ids.len() + 1);
        assert_eq!(p.widgets.last().unwrap().id, "notices");
        assert!(p.widgets.iter().zip(&ids).all(|(w, id)| w.id == *id));
        p.widgets.pop();
        p.validate().unwrap();
        assert_eq!(p.widgets.len(), ids.len());
    }
    #[test]
    fn optional_student_widgets_have_independent_sizes() {
        let mut p = Preferences::default();
        p.validate().unwrap();
        assert!(!p
            .widgets
            .iter()
            .any(|w| matches!(w.id.as_str(), "card" | "mail")));
        for (height, card, mail) in [(0, 3, 3), (1, 3, 2), (12, 7, 5)] {
            p.widgets = ["card", "mail"]
                .map(|id| Widget {
                    id: id.into(),
                    width: 3,
                    height,
                    column: 0,
                    split: 0,
                    enabled: true,
                })
                .to_vec();
            p.validate().unwrap();
            assert_eq!(p.widgets.len(), 2);
            assert_eq!((p.widgets[0].width, p.widgets[0].height), (2, card));
            assert_eq!((p.widgets[1].width, p.widgets[1].height), (2, mail));
        }
    }
    #[test]
    fn sanitizes_widget_state() {
        let mut p = Preferences {
            widgets: vec![
                Widget {
                    id: "notes".into(),
                    width: 99,
                    height: 0,
                    column: 0,
                    split: 0,
                    enabled: true,
                },
                Widget {
                    id: "notes".into(),
                    width: 1,
                    height: 0,
                    column: 0,
                    split: 0,
                    enabled: true,
                },
                Widget {
                    id: "unknown".into(),
                    width: 1,
                    height: 0,
                    column: 0,
                    split: 0,
                    enabled: true,
                },
            ],
            ..Preferences::default()
        };
        p.validate().unwrap();
        assert_eq!(p.widgets.len(), 1);
        assert_eq!(p.widgets[0].width, 3);
        assert_eq!(p.widgets[0].height, 5);
        assert!(!p.mcp_enabled);
        assert_eq!(p.mcp_browser_access, McpBrowserAccess::Tabs);
        assert!(!p.mcp_campus_access);
    }
    #[test]
    fn session_flags_follow_valid_urls_and_support_legacy_profiles() {
        let mut p:Preferences = serde_json::from_str(r#"{"saved_tabs":["file:///tmp/skip","https://example.org/","https://example.com/"],"saved_tab_flags":[{},{"muted":true}]}"#).unwrap();
        p.validate().unwrap();
        assert_eq!(p.saved_tabs.len(), 2);
        assert!(p.saved_tab_flags[0].muted);
        assert!(!p.saved_tab_flags[1].muted);
        assert!(normalize_url("gc://unknown", "bing").is_err());
    }
    #[test]
    fn atlas_handoffs_hide_query_parameters() {
        for url in [
            "https://atlas.gcers.org/callback?action=login&account=demo",
            "https://wj.sjtu.edu.cn/q/example?otp_hint=12345678",
            "https://wj.sjtu.edu.cn/login/callback?code=example&state=test",
            "https://jaccount.sjtu.edu.cn/jaccount/jalogin?next=otp_hint%3D12345678",
        ] {
            assert!(!tab_address(url).contains('?'));
        }
        assert_eq!(
            tab_address("https://wj.sjtu.edu.cn/q/demo?topic=a"),
            "https://wj.sjtu.edu.cn/q/demo?topic=a"
        );
    }
    #[test]
    fn session_restore_skips_campus_login_redirects_and_keeps_course_flags() {
        let callback = "https://oc.sjtu.edu.cn/login/oauth2/callback?code=example&state=test";
        let course = "https://oc.sjtu.edu.cn/courses/42?view=assignments#week";
        let login = "https://jaccount.sjtu.edu.cn/jaccount/jalogin?sid=example";
        assert_eq!(campus_login(callback), Some(CampusLogin::Callback));
        assert_eq!(
            tab_address(callback),
            "https://oc.sjtu.edu.cn/login/oauth2/callback"
        );
        assert_eq!(tab_address(course), course);
        assert_eq!(campus_login(login), Some(CampusLogin::JAccount));
        assert_eq!(
            campus_login("https://oc.sjtu.edu.cn/login/openid_connect"),
            Some(CampusLogin::Canvas)
        );
        assert_eq!(
            campus_login("https://oc.sjtu.edu.cn.example.org/login/oauth2/callback"),
            None
        );
        let mut p: Preferences = serde_json::from_value(serde_json::json!({
            "history": ([callback, course, login].map(|url| serde_json::json!({"url":url,"title":"Tab","time":1}))),
            "saved_tabs": [callback,course,login],
            "saved_tab_flags": [{},{"pinned":true},{}]
        })).unwrap();
        p.validate().unwrap();
        assert_eq!(p.history.len(), 1);
        assert_eq!(p.history[0].url, course);
        assert_eq!(p.saved_tabs, [course]);
        assert!(p.saved_tab_flags[0].pinned);
    }
    #[test]
    fn updates_compare_versions() {
        assert!(newer_release("0.0.1-beta2", "v0.0.1-beta10").unwrap());
        assert!(!newer_release("0.0.1-beta10", "v0.0.1-beta2").unwrap());
        assert!(newer_release("0.0.1-beta10", "v0.0.1-rc1").unwrap());
        assert!(newer_release("0.0.1-rc1", "v0.0.1").unwrap());
        assert_eq!(
            release_version("v0.0.1-beta2").unwrap(),
            release_version("0.0.1-beta.2").unwrap()
        );
        assert!(preview_channel("0.0.1-beta2"));
        assert!(!preview_channel("0.0.1"));
        assert!(!preview_channel("0.0.0-dev"));

        assert!(newer_release("0.1.9", "v0.1.10").unwrap());
        assert!(!newer_release("0.2.0", "v0.1.10").unwrap());
        assert!(!valid_repository("../../secrets"));
        assert!(valid_repository("Tech-JI/Gesus"));
    }
}
