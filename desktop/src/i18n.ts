let language = "zh-CN";
export const locale = () => language;
export const tr = (zh: string, en: string) => (locale() === "en-US" ? en : zh);
export function setLanguage(value: string) {
  language = value === "en-US" ? value : "zh-CN";
  document.documentElement.lang = language;
}

// Campus deadlines use Shanghai civil time. History and the browser clock
// follow the device, independently of the interface language.
export function timeFormat(
  zone: "campus" | "device",
  options: Intl.DateTimeFormatOptions = {},
) {
  return new Intl.DateTimeFormat(locale(), {
    ...options,
    timeZone: zone === "campus" ? "Asia/Shanghai" : undefined,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
}

const en: Record<string, string> = {
  "龙宾楼 / LONGBIN HALL": "LONGBIN HALL",
  组件宽度: "Widget width",
  添加待办: "Add task",
  删除待办: "Delete task",
  新待办: "New task",
  双校历: "Calendar",
  新标签页: "New tab",
  高级接口: "Advanced",
  "正在同步 Canvas 日历与待办…": "Syncing Canvas calendar and tasks…",
  已开始后台同步: "Background sync started",
  "Canvas 同步完成": "Canvas sync complete",
  "Canvas 数据解析超时": "Canvas data processing timed out",
  "Canvas 解析器未能启动": "Could not start the Canvas parser",
  "当前无法连接学校，正在显示本机缓存。":
    "Cannot reach the campus services. Showing cached data.",
  "ICS 暂时无法刷新": "Could not refresh the ICS calendar",
  "ICS 暂时无法刷新，日历沿用上次本机缓存。":
    "Could not refresh the ICS calendar. Showing the last cached calendar.",
  "尚未发现个人 ICS 订阅": "No personal ICS subscription found",
  任务完成状态暂时不可用: "Task completion status is unavailable",
  最近反馈暂时不可用: "Recent feedback is unavailable",
  "ICS 解析失败，已保留任务 API 数据。":
    "Could not read the ICS calendar. Tasks from the API are still available.",
  "已跳过过密的重复日程。": "Skipped events that repeat too frequently.",
  "日程较多，仅显示当前日期前后一年内前 2000 项。":
    "Showing up to 2,000 events within one year before or after today.",
  "部分重复日程已限制展开数量。":
    "Some recurring events have fewer occurrences displayed.",
  "部分日程格式或时区无法识别，已跳过。":
    "Skipped events with unrecognized formats or time zones.",
  请先允许校园服务使用本机登录会话:
    "Allow campus services to use this device’s session first.",
  请在已打开的登录窗口中完成验证:
    "Complete verification in the open sign-in window.",
  无法创建新的登录会话: "Could not start a new sign-in session",
  无法保存校园会话: "Could not save your campus session",
  "无法保存 Canvas 缓存": "Could not save the Canvas cache",
  "无法写入 Canvas 缓存": "Could not write to the Canvas cache",
  "无法编码 Canvas 缓存": "Could not encode the Canvas cache",
  本机浏览器连接失败: "Could not connect to the local browser",
  "请在桌面应用中使用此功能，网页模式只预览本机布局":
    "Use the desktop app for this feature. The web preview only shows your local layout.",
  文件夹名称重复或无效: "Invalid or duplicate folder name",
  "文件夹名称重复或无效，最多 100 个文件夹":
    "Check the folder name. Names must be unique. Up to 100 folders are allowed.",
  文件夹不存在: "Folder not found",
  没有可恢复的标签页: "No tabs to reopen",
  标签页不存在: "Tab not found",
  标签顺序无效: "Invalid tab order",
  标签已关闭: "Tab closed",
  无法打开文件或目录: "Could not open file or folder",
  文件或目录不可用: "File or folder unavailable",
  无法保存下载记录: "Could not save download history",
  下载尚未完成: "Download in progress",
  此下载已结束或浏览器已重启: "This download ended or the browser restarted.",
  "请打开原网站重新下载此文件。":
    "Open the original website to download this file again.",
  "只允许 HTTP 与 HTTPS 网页": "Only HTTP and HTTPS pages are supported.",
  "当前页面尚未就绪，无法打印": "The page is not ready to print.",
  "当前页面尚未就绪，无法打开开发者工具":
    "The page is not ready for developer tools.",
  请打开要保存的网页: "Open a web page to save it.",
  布局文件格式不正确: "Invalid layout file",
  布局文件过大: "Layout file too large",
  布局已导入: "Layout imported",
  本机配置过大: "Local preferences are too large",
  "请先设置发布仓库，格式为 owner/repository":
    "Set a release repository in owner/repository format.",
  发布版本缺失: "Release version missing",
  "Atlas 选课社区": "Atlas",
  "拖动标题调整位置，拖到底部红框移除，拉动边框调整大小。Esc 取消。":
    "Drag a title to move, drop in the red box to remove, or drag an edge to resize. Esc cancels.",
  组件高度: "Widget height",
  编辑待办: "Edit task",
  隐藏通知: "Dismiss locally",
  恢复隐藏的通知: "Restore dismissed announcements",
  添加入口: "Choose shortcuts",
  学习任务: "Study tasks",
  校园通知: "Campus notices",
  "教务处、学院动态和 Canvas 公告":
    "Registrar, college news and Canvas announcements",
  "＋ 添加待办": "+ Add task",
  同步: "Sync",
  同步中: "Syncing",
  今: "Now",
  编辑文件夹: "Edit folder",
  删除文件夹: "Delete folder",
  "删除文件夹后，书签将移至书签栏。":
    "Deleting the folder moves its bookmarks to the bookmarks bar.",
  交我办: "My SJTU",
  交大邮箱: "SJTU Mail",
  校园卡: "Campus card",
  "余额、近期支出和消费明细": "Balance and spending breakdown",
  未读邮件数与收件箱入口: "Unread count and inbox shortcut",
  图书馆选座: "Library seats",
  水源社区: "Shuiyuan",
  交大教务: "Academics",
  课堂实录: "Recordings",
  校园活动: "Events",
  二课成绩单: "Activity record",
  "GC 选课": "GC courses",
  体育预约: "Sports",
  会议室预约: "Book a room",
  食堂拥挤度: "Dining",
  交大云盘: "SJTU Drive",
  校园地图: "Map",
  "导出 HTML": "Export HTML",
  "导入 HTML": "Import HTML",
  文件过大: "File too large",
  已导入书签: "Bookmarks imported",
  没有可导入的新书签: "No new bookmarks to import",
  清空倒计时: "Clear countdown",
  恢复默认入口: "Reset shortcuts",
  "仓库格式应为 owner/repository": "Use owner/repository",
  开始专注: "Start",
  重置: "Reset",
  "25 分钟 · 仅本次会话计时": "25 minutes · This session only",
  最近下载: "Recent downloads",
  天: "days",
  期待的日子: "Event name",
  倒计时日期: "Event date",
  "搜索 ↗": "Search ↗",
  首页搜索: "Home search",
  "这一轮专注完成，休息一下。": "Focus complete. Time for a break.",
  停止加载: "Stop loading",
  新建窗口: "New window",
  新建隐私窗口: "New private window",
  隐私浏览: "Private",
  空白页: "Blank page",
  关闭隐私窗口: "Close private window",
  隐私窗口中不可用: "Unavailable in a private window",
  "本窗口不记录浏览历史，不读取普通窗口的登录状态。":
    "This window does not record history or use your regular sign-ins.",
  "临时 Cookie 和网站存储仅供本窗口使用，关窗后清除。":
    "Temporary cookies and site storage are limited to this window and cleared when it closes.",
  "校园同步、扩展和 MCP 已停用。": "Campus sync, extensions and MCP are off.",
  "下载的文件会保留。网站和网络管理员仍可能看到你的访问。":
    "Files you download remain on disk. Websites and network administrators may still see your activity.",
  移至新窗口: "Move tab to new window",
  加入稍后阅读: "Add to reading list",
  搜索稍后阅读: "Search reading list",
  暂无稍后阅读: "Your reading list is empty",
  没有浏览历史: "No browsing history",
  "在网页菜单中选择“加入稍后阅读”。":
    "Choose Add to reading list in the page menu.",
  "作业、课表、学分与待办": "Assignments, timetable, credits and tasks",
  "教学周、近期安排、食堂与快捷入口":
    "Academic weeks, events, dining and shortcuts",
  扩展程序: "Extensions",
  "Chrome 扩展": "Chrome extensions",
  打开扩展管理: "Manage extensions",
  管理内置扩展: "Manage built-ins",
  "从本地加载 CRX…": "Load local CRX…",
  加载扩展: "Load extension",
  "管理 Chrome 扩展": "Manage Chrome extensions",
  在扩展兼容窗口打开: "Open in extension-compatible window",
  在扩展兼容窗口打开当前网页:
    "Open this page in an extension-compatible window",
  "在扩展管理中打开开发者模式，加载包含 manifest.json 的解压目录。":
    "Turn on Developer mode in the extension manager and load an unpacked directory containing manifest.json.",
  "扩展使用独立的 Gesus 配置，不会读取或修改系统 Chrome 的账号资料。":
    "Extensions use the Gesus profile. Your system Chrome profile is not read or changed.",
  "内容脚本等可直接运行；依赖原生工具栏或窗口接口的扩展，请在扩展兼容窗口中使用。":
    "Content scripts work in regular tabs. Extensions that need native toolbar or window APIs can be used in an extension-compatible window.",

  "学院与 Canvas，一张日历。": "GC and Canvas, one calendar.",
  "个人作业、课程日程与学院安排放在一起，点选日期查看详情。":
    "Assignments, course events and college dates. Select a day to see details.",
  接下来的安排: "Upcoming events",
  "校历当天没有特别安排。": "No college events on this day.",
  "该日期尚未收录学年事件。":
    "This date is outside the available academic calendar.",
  "本学年已无后续事件。": "No more events in this academic year.",
  "● 学院校历": "● College calendar",
  "● Canvas ICS 已订阅": "● Canvas calendar connected",
  "○ Canvas ICS 未接入": "○ Canvas calendar not connected",
  刷新个人日历: "Sync personal calendar",
  "登录后自动接入 →": "Sign in to connect →",
  "学院原始校历 ↗": "Original college calendar ↗",
  上个月: "Previous month",
  下个月: "Next month",
  "ICS 订阅只在本机保存。日历和待办可在离线时查看，完成状态以最近一次 Canvas 查询为准。":
    "Your subscription is stored locally. Calendar and tasks remain available offline; completion reflects the latest Canvas sync.",
  "Canvas 作业请打开原站完成，本机勾选只改变自己添加的任务。":
    "Complete Canvas assignments on Canvas. Local checkboxes only update your own tasks.",
  "选择你需要的信息，添加后可以拖动排列。":
    "Choose the information you need, then drag widgets into place.",
  "拖动组件调整顺序，也可用箭头移动。宽度、隐藏与恢复都保存在本机。":
    "Drag or use the arrows to rearrange widgets. Size and visibility are saved locally.",
  选择布局预设: "Choose a preset",
  学习日: "Study",
  校园总览: "Campus overview",
  专注时刻: "Focus",
  从空白开始: "Start blank",
  "课程、截止日、便签与待办": "Classes, deadlines, notes and tasks",
  "专注计时、便签与稍后阅读": "Focus timer, notes and reading list",
  自己选择每一块内容: "Choose every widget yourself",
  紧凑: "Compact",
  宽: "Wide",
  整行: "Full width",
  "外部工具，连接这里。": "Connect your tools.",
  "浏览器提供接口，由你选择的客户端调用。":
    "Connect the browser to a client of your choice.",
  "MCP 控制接口": "MCP control interface",
  "仅本机连接，默认关闭": "Local connections only · off by default",
  "安装目录中的 gesus-mcp 通过标准输入输出连接当前本机配置。":
    "gesus-mcp in the installation directory connects to this profile over stdio.",
  "请将 command 改为安装后的可执行文件路径。":
    "Set command to the installed executable path.",
  停止并关闭接口: "Stop and disable access",
  最近调用: "Recent tool calls",
  "尚无外部调用。": "No external calls yet.",
  校园账号登录: "Campus sign-in",
  "连接 jAccount": "Connect jAccount",
  校园服务: "Campus services",
  校园服务与隐私: "Campus services and privacy",
  "允许后，在 Gesus 登录交大网站即可同步课表、学分和 Canvas 待办。":
    "Sign in to an SJTU site in Gesus to sync your schedule, credits and Canvas tasks.",
  密码只交给学校: "Sign in directly with SJTU",
  "账号密码和扫码验证由交大统一认证页面处理。Gesus 不保存密码。":
    "SJTU handles password and QR sign-in. Gesus does not save your password.",
  校园数据保存在本机: "Local storage",
  "Gesus 仅使用本浏览器中的校园登录 Cookie 请求学校接口。会话和同步结果缓存在本机，不上传到 Gesus 服务器。":
    "Gesus uses campus session cookies from this browser to contact SJTU services. Sessions and synced data are cached on this device and never uploaded to a Gesus server.",
  "可随时在设置的“隐私与安全”中更改。停用后仍可浏览网页，已有网站登录和本机缓存会保留。":
    "Change this anytime in Privacy and security. Turning it off keeps browsing, website sign-ins and existing local caches available.",
  我已知情并同意启用校园服务:
    "I understand and agree to enable campus services",
  仅浏览网页: "Browse only",
  同意并继续: "Agree and continue",
  停用校园服务: "Turn off campus services",
  "已启用 · 管理授权": "On · Manage consent",
  "未启用 · 查看授权": "Off · Review consent",
  刷新登录页: "Reload sign-in",
  学校登录页面: "SJTU sign-in",
  "由学校验证，Gesus 不保存密码。":
    "SJTU verifies your sign-in. Gesus does not save passwords.",
  "GC 与交大的学期和教学周": "GC and SJTU terms and teaching weeks",
  学院安排和个人日程: "College and personal events",
  "Canvas 与本机待办、圆环进度和最近反馈":
    "Canvas and local tasks, progress rings and feedback",
  "常用校园网站，一步直达": "Your campus websites, one click away",
  留在本机的灵感与备忘: "Ideas and reminders saved on this device",
  "上课时间、地点与原站入口": "Class times, rooms and website link",
  余额与最近同步时间: "Balance and last sync time",
  校内餐饮入口与拥挤度: "Dining links and occupancy",
  "记录、勾选和整理小事": "Keep track of everyday tasks",
  "距离考试、活动或假期还有几天": "Days until an exam, event or break",
  "25 分钟，专注眼前的事情": "Focus on one thing for 25 minutes",
  常用网页与自定义收藏: "Your bookmarked websites",
  查看本次浏览器下载: "Downloaded files",
  本地日期与时间: "Local date and time",
  查看站点会话与同步状态: "Campus sessions and sync status",
  直接从首页打开网页或搜索: "Search or open a website from home",
  保存还没来得及读的页面: "Save pages for later",
  拖拽组件排序: "Drag to reorder",
  向前移动: "Move earlier",
  向后移动: "Move later",
  拖到这里移除: "Drop here to remove",
  松开移除组件: "Release to remove",
  隐藏组件: "Hide widget",
  回到本周: "This week",
  即将发生: "Coming up",
  查看日历: "Open calendar",
  "添加一件小事…": "Add a task…",
  任务名称: "Task name",
  待办设置: "Task settings",
  待办时间范围: "Task period",
  上一个时间段: "Previous period",
  下一个时间段: "Next period",

  显示: "Show",
  最小化: "Minimize",
  最大化: "Maximize",
  放大: "Zoom in",
  缩小: "Zoom out",
  "学院 / Canvas": "GC / Canvas",
  "自动同步 Canvas": "Sync Canvas automatically",
  周日: "Sun",
  周一: "Mon",
  周二: "Tue",
  周三: "Wed",
  周四: "Thu",
  周五: "Fri",
  周六: "Sat",
  新建标签页: "New tab",
  内置扩展: "Built-in extensions",
  重新打开关闭的标签: "Reopen closed tab",
  搜索标签页: "Search tabs",
  标签页: "Tabs",
  浏览器菜单: "Browser menu",
  首页: "Home",
  学院首页: "GC Home",
  校历: "Calendar",
  收藏: "Bookmarks",
  书签: "Bookmarks",
  历史: "History",
  浏览历史: "History",
  下载: "Downloads",
  设置: "Settings",
  退出: "Exit",
  前进: "Forward",
  后退: "Back",
  刷新: "Reload",
  停止: "Stop",
  关闭: "Close",
  新建: "New",
  添加: "Add",
  取消: "Cancel",
  保存: "Save",
  完成: "Done",
  删除: "Delete",
  编辑: "Edit",
  搜索: "Search",
  前往: "Go to",
  全部: "All",
  名称: "Name",
  网址: "URL",
  文件夹: "Folder",
  位置: "Location",
  更改: "Change",
  校园账号: "Campus account",
  登录校园账号: "Sign in to jAccount",
  校园登录状态: "Campus account status",
  重新登录: "Sign in again",
  "Canvas 登录未完成": "Canvas sign-in was not completed",
  "在标签页中打开 Canvas": "Open Canvas in a tab",
  "正在确认 Canvas 登录状态…": "Checking your Canvas session…",
  请在当前标签页完成登录: "Complete sign-in in the current tab",
  "请登录 Canvas 后再同步。": "Sign in to Canvas to sync.",
  立即同步: "Sync now",
  已登录: "Signed in",
  正在同步: "Syncing",
  会话已保存: "Session saved",
  需要登录: "Sign-in required",
  正在登录: "Signing in",
  点击登录校园账号: "Sign in to jAccount",
  "离线，使用本机缓存": "Offline · local cache",
  "已登录 · 会话保存在本机": "Signed in · session saved locally",
  "下次启动会自动恢复。只有登录过期时才需要重新登录。":
    "Your session is restored at startup. Sign in again when it expires.",
  "校园会话保存在这台设备。": "Your campus session stays on this device.",
  外观: "Appearance",
  字体大小: "Font size",
  "调整界面和网页默认字号。网站可指定自己的字号。":
    "Adjust the interface and default web font size. Websites can set their own sizes.",
  启动时: "On startup",
  语言: "Languages",
  高级设置: "Advanced",
  "关于 Gesus": "About Gesus",
  "GC 首页": "GC Home",
  隐私与安全: "Privacy and security",
  浏览器布局: "Browser layout",
  默认搜索: "Search engine",
  主题: "Theme",
  跟随系统: "Use device theme",
  浅色: "Light",
  深色: "Dark",
  浅色蓝: "Light",
  深色灰蓝: "Dark",
  浏览器语言: "Browser language",
  显示书签栏: "Show bookmarks bar",
  启动时恢复网页标签: "Continue where you left off",
  显示可选侧栏: "Show optional sidebar",
  标签栏: "Tab strip",
  工具栏: "Toolbar",
  侧栏: "Side panel",
  上方: "Top",
  下方: "Bottom",
  左侧: "Left",
  右侧: "Right",
  恢复默认栏布局: "Reset browser layout",
  下载位置: "Download location",
  下载前询问每个文件的保存位置:
    "Ask where to save each file before downloading",
  打开下载文件夹: "Open downloads folder",
  下载完成后显示提示: "Show a notification when a download finishes",
  没有下载记录: "Your downloaded files appear here",
  搜索下载内容: "Search downloads",
  正在下载: "Downloading",
  下载中: "Downloading",
  已完成: "Complete",
  已暂停: "Paused",
  已取消: "Canceled",
  下载中断: "Interrupted",
  下载完成: "Downloaded",
  暂停: "Pause",
  继续: "Resume",
  打开文件: "Open file",
  在文件夹中显示: "Show in folder",
  从记录中移除: "Remove from list",
  "移除记录不会删除文件。": "Removing an entry does not delete the file.",
  书签管理器: "Bookmark manager",
  搜索书签: "Search bookmarks",
  书签栏: "Bookmarks bar",
  新建文件夹: "New folder",
  添加书签: "Add bookmark",
  编辑书签: "Edit bookmark",
  已加入书签: "Bookmark added",
  收藏当前页面: "Bookmark this tab",
  其他书签: "Other bookmarks",
  无书签: "No bookmarks yet",
  没有匹配的结果: "No matching results",
  清除历史记录: "Clear browsing history",
  搜索历史记录: "Search history",
  "只移除本机浏览记录，保留网站登录和下载文件。":
    "Remove local browsing history. Website sessions and downloaded files are kept.",
  页面缩放: "Zoom",
  缩放: "Zoom",
  打印: "Print",
  打印当前网页: "Print page",
  在网页中查找: "Find in page",
  全屏: "Full screen",
  密码和自动填充: "Passwords and autofill",
  开发者工具: "Developer tools",
  更多工具: "More tools",
  返回主菜单: "Back to main menu",
  帮助: "Help",
  固定标签页: "Pin tab",
  取消固定: "Unpin tab",
  静音标签页: "Mute tab",
  取消静音: "Unmute tab",
  复制标签页: "Duplicate tab",
  关闭标签页: "Close tab",
  关闭其他标签页: "Close other tabs",
  关闭右侧标签页: "Close tabs to the right",
  稍后阅读: "Reading list",
  复制网址: "Copy link",
  自动检查新版本: "Check for updates automatically",
  检查更新: "Check for updates",
  版本与更新: "Version and updates",
  发布仓库: "Release repository",
  桌面版: "Desktop",
  网页预览: "Preview",
  "当前已是最新版本。": "You are up to date.",
  首页组件: "Home widgets",
  自定义首页: "Customize home",
  完成布局: "Done",
  "添加组件 ＋": "Add widgets",
  组件库: "Widget library",
  打开组件库: "Open widget library",
  布局预设: "Layout presets",
  导出布局: "Export layout",
  导入布局: "Import layout",
  选择首页布局: "Choose a home layout",
  常用: "Shortcuts",
  本机: "Local",
  自动保存: "Saved locally",
  快捷入口: "Quick links",
  自定义入口: "Customize shortcuts",
  自定义快捷入口: "Customize shortcuts",
  双教学周: "Academic weeks",
  近期事项: "Coming up",
  "查看完整日历 →": "Open calendar →",
  "全部日程 →": "All events →",
  "校园信息，就在手边。": "Your campus, at a glance.",
  "你好，": "Hello, ",
  便签: "Notes",
  "想法、备忘、下一件小事…": "Ideas, reminders, what comes next…",
  自动保存在本机: "Saved on this device",
  待办清单: "Tasks",
  今日课程: "Today's classes",
  第二课堂: "Second classroom",
  "近期活动、兴趣筛选与劳动学时":
    "Activity recommendations and labor education hours",
  学分进度: "Credit progress",
  我的课表: "My timetable",
  交大教务个人课表: "Personal SJTU timetable",
  模拟选课: "Course planner",
  "查看本轮已录取课程，按实际时间试排":
    "Review confirmed sections and plan by date",
  教务成绩与专业培养计划: "Grades and program requirements",
  实时拥挤度与昨日分时趋势: "Live occupancy and yesterday’s trend",
  恢复上一布局: "Previous layout",
  撤销上次布局切换: "Undo the last layout change",
  默认布局: "Default layout",
  课表与校园生活: "Classes and campus life",
  食堂: "Dining",
  专注计时: "Focus timer",
  倒计时: "Countdown",
  时钟: "Clock",
  校园连接: "Campus connections",
  "搜索，或输入网址": "Search or enter a URL",
  网址或搜索: "Search or enter a URL",
  日: "Day",
  周: "Week",
  月: "Month",
  今天: "Today",
  进行中: "Ongoing",
  寒假: "Winter break",
  秋季学期: "Fall semester",
  春季学期: "Spring semester",
  夏季学期: "Summer semester",
  春假: "Spring break",
  学院: "GC",
  未收录: "N/A",
  教学周: "Teaching week",
  下一阶段: "Next period starts",
  所选日期: "Selected date",
  学年数据未收录: "Outside the academic calendar",
  暂无本学年数据: "No calendar for this academic year",
  "仅收录 2026–2027 学年": "Only 2026–27 is available",
  "2026–2027 学年 · 离线校历": "2026–27 · Offline calendar",
  "打开完整校历 →": "Open calendar →",
  "教学周按学院校历的周一计算；假期直接显示假期名称。原始校历更新于 2026-12-11，调整安排以学院通知为准。":
    "Teaching weeks start on Monday. Breaks are shown by name. The college calendar was updated on December 11, 2026. Check college announcements for changes.",
  暂时没有近期安排: "No upcoming events",
  待办分类: "Task categories",
  百度: "Baidu",
  暑假: "Summer break",
  尚无任务: "No tasks",
  最近反馈: "Recent feedback",
  通知: "Announcements",
  待完成: "To do",
  课程通知: "Announcements",
  任务日期: "Task date",
  未设截止日: "No due date",
  本机待办: "Local task",
  尚无已同步的成绩反馈: "No synced feedback yet",
  "登录校园账号后，日历和任务会自动同步。":
    "Sign in to sync tasks and calendar.",
  "这段时间没有待完成任务。": "No tasks due in this period.",
  "这段时间还没有已完成的任务。": "No completed tasks in this period.",
  "登录 Canvas 后自动获取个人日历与待办。":
    "Sign in to Canvas to sync your calendar and tasks.",
  "暂无已同步的课程通知。": "No synced announcements yet.",
  "○ ICS 未接入": "○ ICS not connected",
  "● ICS 已接入": "● ICS connected",
  "本机配置 · Chromium": "Local profile · Chromium",
  "网页预览 · 未连接桌面引擎": "UI preview · desktop engine disconnected",
  "正在加载…": "Loading…",
  "正在查询…": "Loading…",
  查询食堂拥挤度: "Check dining occupancy",
  "闵行校区 · 交大校园生活": "Minhang campus · SJTU Campus Life",
  "查看各食堂与楼层的拥挤度。": "Check dining hall and floor occupancy.",
  重试: "Retry",
  名称不能为空: "Enter a name",
  请输入网址: "Enter a URL",
  本机便签: "Local notes",
  "搜索书签、历史或网页": "Search bookmarks, history or the web",
  没有匹配的标签页: "No matching tabs",
  "Agent 与 MCP 接口": "Agent and MCP interface",
  "默认关闭。启用后，外部工具可调用浏览器页面操作。":
    "Off by default. When enabled, external tools can control browser pages.",
  "供需要自动化和调试的用户使用。": "For automation and debugging.",
  设置与布局: "Settings",
  浏览器栏位置: "Bar positions",
};
export function t(value: string) {
  if (language !== "en-US") return value;
  if (Object.hasOwn(en, value)) return en[value];
  if (value.startsWith("Error: ")) return t(value.slice(7));
  return value
    .replace(/^更新检查失败：(.+)$/, "Update check failed. $1")
    .replace(/^(\d+) 项完成，共 (\d+) 项$/, "$1 complete out of $2")
    .replace(/^(.+) 分，满分 (.+) 分$/, "$1 of $2 points")
    .replace(/^(\d{4}) 年 (\d{1,2}) 月$/, (_, y, m) =>
      new Intl.DateTimeFormat("en-US", {
        month: "long",
        year: "numeric",
      }).format(new Date(Number(y), Number(m) - 1, 1)),
    )
    .replace(
      /^(.+) · 第 (\d+) 周$/,
      (_, term, week) => `${en[term] ?? term} · Week ${week}`,
    )
    .replace(/^第\s*(\d+)\s*周$/, "Week $1")
    .replace(/^(\d+)\s*天后$/, (_, n) =>
      n === "1" ? "Tomorrow" : n + " days away",
    )
    .replace(/^至\s*(.+)$/, "Until $1")
    .replace(/^(通知|待完成|已完成)\s+(\d+)$/, (_, s, n) => `${en[s]} ${n}`)
    .replace(/^状态更新\s+(.+)$/, "Updated $1");
}
export function localize(root: HTMLElement) {
  if (language !== "en-US") return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  let next: Node | null;
  while ((next = walker.nextNode())) nodes.push(next as Text);
  for (const node of nodes) {
    if (
      node.parentElement?.closest(
        "[data-user-content],textarea,script,style,pre,code",
      )
    )
      continue;
    const value = node.textContent || "";
    const stripped = value.trim();
    const replacement = t(stripped);
    if (replacement !== stripped)
      node.textContent = value.replace(stripped, replacement);
  }
  for (const el of root.querySelectorAll<HTMLElement>(
    "[title],[aria-label],[placeholder]",
  )) {
    if (el.closest("[data-user-content]")) continue;
    for (const key of ["title", "aria-label", "placeholder"]) {
      const value = el.getAttribute(key);
      if (value) el.setAttribute(key, t(value));
    }
  }
}

export function accountStatus(status?: string) {
  const labels: Record<string, string> = {
    connected: "已登录",
    checking: "正在同步",
    saved: "会话已保存",
    needs_login: "需要登录",
    offline: "离线，使用本机缓存",
    signing_in: "正在登录",
  };
  return t(labels[status || ""] || "点击登录校园账号");
}
export function shortcutLabel(keys: string) {
  if (!navigator.platform.startsWith("Mac")) return keys;
  if (keys === "Ctrl+H") return "⌘Y";
  if (keys === "Ctrl+J") return "⇧⌘J";
  if (keys === "Ctrl+Shift+O") return "⌥⌘B";
  if (keys === "Ctrl+Shift+I") return "⌥⌘I";
  return keys
    .replace("Ctrl+Shift+", "⇧⌘")
    .replace("Ctrl+", "⌘")
    .replace("Shift+", "⇧");
}
