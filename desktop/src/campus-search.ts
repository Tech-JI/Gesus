import { shortcuts } from "./shortcuts.ts";
import type { Suggestion } from "./suggestions";

// Keep the destinations in the app. Matching a course or a service never
// initiates a request, including to the destination's favicon service.
export const freeRooms = "https://ids.sjtu.edu.cn/build/gofreeRoomPage";
const gcServices = "https://gc.sjtu.edu.cn/current-students/";
const directory: [string, string, string, string][] = [
  [
    "空闲教室查询",
    "Free classrooms",
    freeRooms,
    "空教室 自习 自修室 闵行教室 ids",
  ],
  [
    "图书馆选座",
    "Library seats",
    "sjtu-library",
    "图书馆 自习 选座 seat library",
  ],
  [
    "课表与成绩",
    "Timetable & grades",
    "sjtu-academics",
    "教务 学生课表 教学班 考试 成绩 教务网 timetable",
  ],
  [
    "Atlas 选课社区",
    "Atlas course reviews",
    "techji-atlas",
    "atlas 课程评价 选课社区 评课 选课",
  ],
  [
    "GC 选课",
    "GC registration",
    "gc-registration",
    "选课 选课系统 registration",
  ],
  [
    "GC 开课表",
    "GC course offerings",
    "https://gc.sjtu.edu.cn/academics/courses/present-course-offerings/",
    "开课 开课表 教学班 课程表 offerings",
  ],
  [
    "校历与教学周",
    "Academic calendar",
    "https://gc.sjtu.edu.cn/cn/academic-calendar/",
    "校历 院历 教学周 假期 调课 calendar",
  ],
  [
    "工导加工平台",
    "Project workshop",
    "https://make.sjtu.edu.cn/",
    "工导 打印 3d打印 激光切割 加工 在线cad make cad",
  ],
  [
    "校园卡 · 流水查询",
    "Campus card transactions",
    "https://card.sjtu.edu.cn/",
    "校园卡 一卡通 消费 消费记录 流水 校园卡消费记录 card",
  ],
  ["交大邮箱", "SJTU mail", "sjtu-mail", "邮箱 邮件 未读邮件 mail email"],
  ["Canvas", "Canvas", "sjtu-canvas", "作业 课程文件 课件 canvas oc"],
  [
    "会议室预约",
    "GC meeting rooms",
    "gc-room-booking",
    "会议室 讨论室 龙宾楼 booking",
  ],
  [
    "实验室预约",
    "GC lab booking",
    "https://labbooking.gc.sjtu.edu.cn/",
    "实验室 lab",
  ],
  [
    "GC 活动报名",
    "GC events",
    "https://events.gc.sjtu.edu.cn/",
    "活动 学院活动 讲座 报名 events",
  ],
  ["第二课堂", "SJTU activities", "sjtu-activities", "二课 活动 第二课堂"],
  [
    "二课成绩单",
    "Activity transcript",
    "sjtu-transcript",
    "二课学时 学时 二课成绩",
  ],
  [
    "交我办 · 校车时刻表",
    "SJTU portal · Shuttle",
    "sjtu-my",
    "校车 班车 乘车 时刻表 shuttle",
  ],
  [
    "交我办 · 宿舍服务",
    "SJTU portal · Dorms",
    "sjtu-my",
    "电费 报修 宿舍 热水 空调",
  ],
  [
    "交我办",
    "SJTU portal",
    "sjtu-my",
    "访客预约 访客 失物招领 快递 校园跑 充值",
  ],
  [
    "GC 在校生服务",
    "GC student services",
    gcServices,
    "写作中心 学业咨询 飞书 writing",
  ],
  [
    "GC 通讯录",
    "GC contacts",
    "https://i.gc.sjtu.edu.cn/contact",
    "办公室 通讯录 老师 contact",
  ],
  [
    "GC 课程目录",
    "GC catalog",
    "https://gc.sjtu.edu.cn/academics/courses/courses-by-number/",
    "课程目录 先修课 课程号 catalog",
  ],
  ["学位进度", "Degree progress", "gc-mydegree", "毕业 学分 培养方案 mydegree"],
  [
    "课程等效查询",
    "Course equivalence",
    "https://i.gc.sjtu.edu.cn/course-equivalence",
    "等效 转学分",
  ],
  ["MyGPA", "MyGPA", "https://i.gc.sjtu.edu.cn/my-gpa-query", "绩点 gpa"],
  [
    "交大教务处",
    "Academic affairs",
    "https://jwc.sjtu.edu.cn/",
    "通知 教务处 教务通知 jwc",
  ],
  ["课堂实录", "Lecture recordings", "sjtu-lectures", "录像 录播 回放 实录"],
  ["校园地图", "Campus map", "sjtu-map", "地图 导航 map"],
  [
    "GC 生存手册",
    "GC survival guide",
    "https://survive.gcers.org/",
    "生存指南 生存手册 新生 survive",
  ],
  [
    "正版软件",
    "Licensed software",
    "https://software.sjtu.edu.cn/",
    "软件 matlab office",
  ],
  ["体育预约", "Sports booking", "sjtu-sports", "体育 场馆 羽毛球"],
  ["交大云盘", "SJTU drive", "sjtu-pan", "云盘 网盘 pan"],
  ["交大 VPN", "SJTU VPN", "https://sslvpn.sjtu.edu.cn/", "vpn 校外访问"],
];
const sites = directory.map(([zh, en, target, tags]) => ({
  zh,
  en,
  url: shortcuts.find((s) => s.id === target)?.url ?? target,
  words: [zh, en, ...tags.split(" ")].map((x) => x.toLowerCase()),
}));
const prefix = /^@(?:校|gc)(?=\s|$)/i;
export const campusOnly = (input: string) => prefix.test(input.trim());
function codeOf(query: string) {
  return /^(?:atlas\s+)?([a-z]{2,7})[\s-]?(\d{3,5}[a-z]{0,2})$/i.exec(query);
}
export function campusRows(input: string, en: boolean): Suggestion[] {
  const local = campusOnly(input);
  const q = input.trim().replace(prefix, "").trim().toLowerCase();
  const row = (title: string, url: string): Suggestion => ({
    value: url,
    url,
    title,
    glyph: "courses",
    detail: (en ? "Campus · " : "校园 · ") + new URL(url).hostname,
  });
  const m = codeOf(q);
  if (m) {
    const code = (m[1] + m[2]).toUpperCase();
    return [
      row(
        code + (en ? " · Atlas reviews" : " · Atlas 课程评价"),
        "https://atlas.gcers.org/courses?code=" + code,
      ),
    ];
  }
  if (!local && (q.length < 2 || q.length > 38)) return [];
  const matches = sites
    .map((s) => ({
      s,
      rank: s.words.includes(q)
        ? 0
        : local && s.words.some((w) => w.startsWith(q))
          ? 1
          : local && s.words.some((w) => w.includes(q))
            ? 2
            : 3,
    }))
    .filter((x) => x.rank < 3)
    .sort((a, b) => a.rank - b.rank);
  if (local && !matches.length)
    return [
      row(
        en ? "No match · Browse GCHome" : "未找到匹配项 · 打开 GCHome 校园导航",
        "https://gcers.org/",
      ),
    ];
  return matches
    .slice(0, local ? 9 : 3)
    .map(({ s }) => row(en ? s.en : s.zh, s.url));
}
