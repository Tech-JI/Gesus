import type { CanvasData } from "./canvas-data";
export type Edge = "top" | "bottom" | "left" | "right";
export interface Dock {
  edge: Edge;
  visible: boolean;
}
export interface Widget {
  id: string;
  width: number;
  height?: number;
  column?: number;
  split?: number;
  enabled: boolean;
}
export interface Link {
  title: string;
  url: string;
  time: number;
  folder?: string;
}
export interface Preferences {
  schema: number;
  theme: string;
  accent_color: string;
  appearance_style: string;
  background: string;
  web_reader: {
    mode: "auto" | "always" | "off";
    brightness: number;
    contrast: number;
    sepia: number;
    skip_dark: boolean;
    sites: Record<string, boolean>;
  };
  canvas_theme: boolean;
  canvas_photo: string;
  toolbar_buttons: string[];
  search_suggestions: boolean;
  font_size: number;
  tabs: Dock;
  toolbar: Dock;
  sidebar: Dock;
  browser_ui_version: number;
  language: string;
  show_bookmarks_bar: boolean;
  download_directory: string;
  ask_download_location: boolean;
  show_download_notice: boolean;
  bookmark_folders: string[];
  widgets: Widget[];
  dashboard_version: number;
  quick_links: string[];
  restore_tabs: boolean;
  mcp_enabled: boolean;
  mcp_browser_access: "tabs" | "read" | "control";
  mcp_campus_access: boolean;
  auto_update_check: boolean;
  campus_consent?: boolean | null;
  canvas_auto_sync: boolean;
  canvas_plus: boolean;
  project_plus: boolean;
  booking_plus: boolean;
  booking_rooms: boolean;
  booking_labs: boolean;
  booking_library: boolean;
  booking_only_free: boolean;
  booking_stars_first: boolean;
  booking_duration: number;
  canvas_design: {
    accent: "browser" | "sage" | "apricot" | "iris";
    cover: "course" | "pattern" | "compact";
    grades: "always" | "hover" | "hidden";
    search: boolean;
    card_tasks: boolean;
    course_plan: boolean;
    file_archive: boolean;
    outer_progress: "off" | "month" | "all";
    progress: "ring" | "bar" | "text";
    week_start: "monday" | "sunday" | "rolling";
    group_dates: boolean;
  };
  canvas_dashboard: boolean;
  canvas_grades: boolean;
  media_tools: boolean;
  card_spending: boolean;
  mail_unread: boolean;
  atlas_auto_submit: boolean;
  quick_login: boolean;
  quick_login_sites: string[];
  release_repository: string;
  search_engine: string;
  notes: string;
  activity_filters: import("./activities").Interests;
  notice_filters: import("./notices").NoticeFilters;
  course_plans: Record<string, string[]>;
  schedule_week_view: boolean;
  dismissed_announcements: string[];
  todos: { id: string; text: string; done: boolean; due_at?: string }[];
  countdown_date: string;
  countdown_title: string;
  bookmarks: Link[];
  history: Link[];
  reading: Link[];
  saved_tabs: string[];
}
export interface Tab {
  id: number;
  url: string;
  title: string;
  loading: boolean;
  crashed?: boolean;
  back: boolean;
  forward: boolean;
  revision: number;
  pinned?: boolean;
  muted?: boolean;
  favicon?: string;
  zoom?: number;
}
export interface BrowserState {
  services?: import("./service-summary").ServiceSummary;
  photo_id?: string;
  window_id?: number;
  windows?: {
    id: number;
    tabs: number;
    active: number;
    rect?: { x: number; y: number; width: number; height: number };
    tabbar?: { x: number; y: number; width: number; height: number };
  }[];
  drag_session?: string;
  recently_closed?: string[];
  version: string;
  prefs_revision?: number;
  campus_revision?: number;
  prefs: Preferences;
  tabs: Tab[];
  active: number;
  native: boolean;
  private?: boolean;
  mcp_path?: string | null;
  profile_dir?: string | null;
  campus?: Record<
    string,
    {
      data: CanvasData;
      updated_at: number;
    }
  >;
  auth?: {
    status: string;
    name: string;
    login_open: boolean;
    login_page?: "waiting" | "checking" | "failed";
    revision?: number;
    cookie_count: number;
    saved_at: number | null;
  };
  canvas?: {
    status: string;
    message: string;
    revision: number;
    subscribed: boolean;
    ics_updated_at?: number;
    api_updated_at?: number;
    warnings?: string[];
    range?: { start: string; end: string };
  };
  downloads: {
    id: string;
    name: string;
    url: string;
    received: number;
    total: number;
    speed: number;
    percent: number;
    complete: boolean;
    canceled: boolean;
    interrupted: boolean;
    path?: string;
    reason?: number;
    retryable?: boolean;
    missing?: boolean;
    paused: boolean;
    in_progress: boolean;
  }[];
  events: { time: number; method: string; tab_id: number; denied?: boolean }[];
  find?: { count: number; active: number };
  fullscreen?: boolean;
}
export interface Boot {
  endpoint: string;
  token: string;
}
declare global {
  interface Window {
    __GC_BOOT__: Boot | null;
    __GC_PREVIEW_API__?: typeof import("./native").api;
    __GC_OPEN_POPUP__?: (
      kind: string,
      anchor?: HTMLElement,
      tab_id?: number,
    ) => Promise<void>;
  }
}
