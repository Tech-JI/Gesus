import { initialInterests } from "./activities.ts";
import { defaultShortcuts, shortcuts } from "./shortcuts.ts";
import type { Preferences, Widget, Edge } from "./types";
export const availableWidget = (id: string) => Object.hasOwn(catalog, id);
export const catalog: Record<
  string,
  { title: string; description: string; defaultWidth: number }
> = {
  upcoming: {
    title: "近期事项",
    description: "学院安排和个人日程",
    defaultWidth: 2,
  },
  calendar: {
    title: "双教学周",
    description: "GC 与交大的学期和教学周",
    defaultWidth: 2,
  },
  assignments: {
    title: "学习任务",
    description: "Canvas 与本机待办、圆环进度和最近反馈",
    defaultWidth: 2,
  },
  notices: {
    title: "校园通知",
    description: "教务处、学院动态和 Canvas 公告",
    defaultWidth: 2,
  },
  schedule: {
    title: "我的课表",
    description: "交大教务个人课表",
    defaultWidth: 2,
  },
  planner: {
    title: "模拟选课",
    description: "查看本轮已录取课程，按实际时间试排",
    defaultWidth: 1,
  },
  degree: {
    title: "学分进度",
    description: "教务成绩与专业培养计划",
    defaultWidth: 2,
  },
  activities: {
    title: "第二课堂",
    description: "近期活动、兴趣筛选与劳动学时",
    defaultWidth: 2,
  },
  card: {
    title: "校园卡",
    description: "余额、近期支出和消费明细",
    defaultWidth: 1,
  },
  mail: {
    title: "交大邮箱",
    description: "未读邮件数与收件箱入口",
    defaultWidth: 1,
  },
  dining: {
    title: "食堂",
    description: "实时拥挤度与昨日分时趋势",
    defaultWidth: 2,
  },
  links: {
    title: "快捷入口",
    description: "常用校园网站，一步直达",
    defaultWidth: 3,
  },
  notes: {
    title: "便签",
    description: "留在本机的灵感与备忘",
    defaultWidth: 2,
  },
  todos: {
    title: "待办清单",
    description: "记录、勾选和整理小事",
    defaultWidth: 1,
  },
  countdown: {
    title: "倒计时",
    description: "距离考试、活动或假期还有几天",
    defaultWidth: 1,
  },
  focus: {
    title: "专注计时",
    description: "25 分钟，专注眼前的事情",
    defaultWidth: 1,
  },
  bookmarks: {
    title: "收藏",
    description: "常用网页与自定义收藏",
    defaultWidth: 1,
  },
  downloads: {
    title: "最近下载",
    description: "查看本次浏览器下载",
    defaultWidth: 1,
  },
  clock: { title: "时钟", description: "本地日期与时间", defaultWidth: 1 },
  connections: {
    title: "校园连接",
    description: "查看站点会话与同步状态",
    defaultWidth: 1,
  },
  search: {
    title: "搜索",
    description: "直接从首页打开网页或搜索",
    defaultWidth: 2,
  },
  reading: {
    title: "稍后阅读",
    description: "保存还没来得及读的页面",
    defaultWidth: 1,
  },
};
// Height is measured in grid rows, including the inter-row gutter.
// Keep these ranges aligned with Preferences::validate in gesus-core.
export function limits(id: string) {
  const [width, min, normal, max] =
    (
      {
        activities: [3, 4, 5, 12],
        connections: [2, 3, 3, 6],
        card: [2, 3, 3, 7],
        mail: [2, 2, 3, 5],
        dining: [3, 3, 5, 7],
        schedule: [3, 4, 5, 12],
        planner: [2, 2, 4, 7],
        degree: [3, 4, 5, 12],
        links: [3, 2, 2, 5],
        calendar: [3, 3, 3, 5],
        upcoming: [3, 3, 3, 8],
        assignments: [3, 5, 5, 14],
        notices: [3, 3, 5, 12],
        notes: [3, 3, 5, 14],
        search: [3, 2, 2, 3],
      } as Record<string, number[]>
    )[id] ??
    (["clock", "focus", "countdown"].includes(id)
      ? [2, 3, 4, 6]
      : [3, 3, 4, 12]);
  return { width, min, normal, max };
}
export function sizeWidget(w: Partial<Widget> & { id: string }): Widget {
  const l = limits(w.id);
  return {
    id: w.id,
    width: Math.min(l.width, Math.max(1, Math.round(Number(w.width) || 1))),
    height: Math.min(
      l.max,
      Math.max(l.min, Math.round(Number(w.height) || l.normal)),
    ),
    ...(Number.isInteger(w.column) && w.column! > 0
      ? { column: Math.min(5, w.column!) }
      : {}),
    ...(w.id === "assignments" && Number.isInteger(w.split) && w.split!
      ? { split: Math.min(52, Math.max(16, w.split!)) }
      : {}),
    enabled: w.enabled !== false,
  };
}
export const defaultButtons = [
  "forward",
  "home",
  "addons",
  "downloads",
  "account",
];
export const toolbarButtons = [
  ...defaultButtons,
  "history",
  "bookmarks",
  "reading",
];
export const defaultAppearance = {
  theme: "system",
  accent_color: "#275ec5",
  appearance_style: "classic",
  background: "plain",
  canvas_theme: true,
  canvas_photo: "",
};
export const canvasDefaults: Preferences["canvas_design"] = {
  accent: "browser",
  cover: "course",
  grades: "always",
  search: true,
  card_tasks: true,
  course_plan: true,
  file_archive: true,
  outer_progress: "off",
  progress: "ring",
  week_start: "monday",
  group_dates: false,
};
export function defaults(): Preferences {
  return {
    schema: 1,
    ...defaultAppearance,
    toolbar_buttons: [...defaultButtons],
    search_suggestions: false,
    font_size: 16,
    tabs: { edge: "top", visible: true },
    toolbar: { edge: "top", visible: true },
    sidebar: { edge: "left", visible: false },
    browser_ui_version: 1,
    language: "zh-CN",
    show_bookmarks_bar: false,
    download_directory: "",
    ask_download_location: false,
    show_download_notice: true,
    bookmark_folders: [],
    widgets: [
      "links",
      "calendar",
      "upcoming",
      "assignments",
      "notices",
      "schedule",
      "dining",
      "notes",
    ].map((id) => ({ id, width: catalog[id].defaultWidth, enabled: true })),
    dashboard_version: 3,
    quick_links: [...defaultShortcuts],
    restore_tabs: false,
    mcp_enabled: false,
    mcp_browser_access: "tabs",
    mcp_campus_access: false,
    auto_update_check: true,
    canvas_auto_sync: true,
    web_reader: {
      mode: "auto",
      brightness: 100,
      contrast: 100,
      sepia: 0,
      skip_dark: true,
      sites: {},
    },
    canvas_plus: true,
    project_plus: true,
    booking_plus: true,
    booking_rooms: true,
    booking_labs: true,
    booking_library: true,
    booking_only_free: false,
    booking_stars_first: false,
    booking_duration: 60,
    canvas_design: { ...canvasDefaults },
    canvas_dashboard: true,
    canvas_grades: true,
    media_tools: true,
    card_spending: false,
    mail_unread: false,
    atlas_auto_submit: false,
    quick_login: false,
    quick_login_sites: ["degree", "bpm", "canvas", "academics"],
    release_repository: "Tech-JI/Gesus",
    search_engine: "bing",
    notes: "",
    activity_filters: { ...initialInterests },
    notice_filters: { jwc: true, gc: true, canvas: true, topics: "" },
    schedule_week_view: false,
    course_plans: {},
    dismissed_announcements: [],
    todos: [],
    countdown_date: "",
    countdown_title: "",
    bookmarks: [
      { title: "Canvas", url: "https://oc.sjtu.edu.cn/", time: 0 },
      { title: "教学信息服务网", url: "https://i.sjtu.edu.cn/", time: 0 },
    ],
    history: [],
    reading: [],
    saved_tabs: [],
  };
}
export function reorder(
  widgets: Widget[],
  source: string,
  target: string,
): Widget[] {
  if (source === target) return widgets;
  const from = widgets.findIndex((w) => w.id === source),
    to = widgets.findIndex((w) => w.id === target);
  if (from < 0 || to < 0) return widgets;
  const result = [...widgets];
  const [item] = result.splice(from, 1);
  result.splice(to, 0, item);
  return result;
}
export function sanitizeLayout(
  value: unknown,
): Pick<Preferences, "theme" | "tabs" | "toolbar" | "sidebar" | "widgets"> &
  Partial<
    Pick<
      Preferences,
      | "quick_links"
      | "font_size"
      | "accent_color"
      | "appearance_style"
      | "background"
      | "toolbar_buttons"
    >
  > {
  const d = defaults();
  if (!value || typeof value !== "object") throw Error("布局文件格式不正确");
  const v = value as Record<string, unknown>;
  const widgets: Widget[] = [];
  const seen = new Set<string>();
  if (Array.isArray(v.widgets))
    for (const raw of v.widgets) {
      const w = raw as Partial<Widget>;
      if (
        w &&
        typeof w.id === "string" &&
        availableWidget(w.id) &&
        !seen.has(w.id)
      ) {
        seen.add(w.id);
        widgets.push(sizeWidget({ ...w, id: w.id }));
      }
    }
  function dock(key: "tabs" | "toolbar" | "sidebar") {
    const raw = v[key] as { edge?: Edge; visible?: boolean } | undefined;
    return {
      edge:
        raw && ["top", "bottom", "left", "right"].includes(raw.edge || "")
          ? raw.edge!
          : d[key].edge,
      visible: typeof raw?.visible === "boolean" ? raw.visible : d[key].visible,
    };
  }
  return {
    ...(typeof v.accent_color === "string" &&
    /^#[a-f0-9]{6}$/i.test(v.accent_color)
      ? { accent_color: v.accent_color.toLowerCase() }
      : {}),
    ...(typeof v.appearance_style === "string" &&
    ["classic", "soft", "compact"].includes(v.appearance_style)
      ? { appearance_style: v.appearance_style }
      : {}),
    ...(typeof v.background === "string" &&
    ["plain", "grid", "glow", "waves"].includes(v.background)
      ? { background: v.background }
      : {}),
    ...(Array.isArray(v.toolbar_buttons)
      ? {
          toolbar_buttons: [
            ...new Set(
              v.toolbar_buttons.filter((id) => toolbarButtons.includes(id)),
            ),
          ],
        }
      : {}),
    theme: ["light", "dark", "system"].includes(String(v.theme))
      ? String(v.theme)
      : d.theme,
    ...(typeof v.font_size === "number" && Number.isInteger(v.font_size)
      ? { font_size: Math.max(14, Math.min(20, v.font_size)) }
      : {}),
    ...(Array.isArray(v.quick_links)
      ? {
          quick_links: [
            ...new Set(
              v.quick_links.filter((id) => shortcuts.some((s) => s.id === id)),
            ),
          ],
        }
      : {}),
    tabs: dock("tabs"),
    toolbar: dock("toolbar"),
    sidebar: dock("sidebar"),
    widgets:
      widgets.length || (Array.isArray(v.widgets) && !v.widgets.length)
        ? widgets
        : d.widgets,
  };
}
