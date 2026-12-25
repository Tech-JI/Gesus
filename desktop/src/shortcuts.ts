export const shortcuts = [
  {
    id: "sjtu-canvas",
    label: "Canvas",
    url: "https://oc.sjtu.edu.cn/",
    path: "M28 7a21 21 0 1 1-.1 0",
  },
  {
    id: "sjtu-my",
    label: "交我办",
    url: "https://my.sjtu.edu.cn/",
    path: "M8 12h16v16H8zM32 12h16v16H32zM8 35h16v13H8zM32 35h16v13H32z",
  },
  {
    id: "gc-mydegree",
    label: "MyDegree",
    url: "https://degree.gc.sjtu.edu.cn/student/my_report",
    path: "M3 21 28 9l25 12-25 12zM13 27v12q15 12 30 0V27M51 23v13",
  },
  {
    id: "sjtu-mail",
    label: "交大邮箱",
    url: "https://mail.sjtu.edu.cn/",
    path: "M7 12h42v32H7zM7 14l21 17 21-17M7 43l14-17m28 17L35 26",
  },
  {
    id: "sjtu-library",
    label: "图书馆",
    url: "https://www.lib.sjtu.edu.cn/",
    path: "M5 20 28 8l23 12zM7 45h42M5 50h46M12 25v15m8-15v15m8-15v15m8-15v15m8-15v15",
  },
  {
    id: "gc-registration",
    label: "GC 选课",
    url: "https://coursesel.gc.sjtu.edu.cn/",
    path: "M8 11h40v34H8zM8 21h40M17 6v10M39 6v10M19 32l6 6 12-12",
  },
  {
    id: "sjtu-sports",
    label: "体育预约",
    url: "https://sports.sjtu.edu.cn/",
    path: "M49 28a21 21 0 1 1-42 0 21 21 0 1 1 42 0ZM13 13l30 30M13 43l30-30M7 26q20 2 23 23M26 7q2 20 23 23",
  },
  {
    id: "jwb-dining",
    label: "食堂拥挤度",
    url: "https://campuslife.sjtu.edu.cn/",
    path: "M6 24h44a22 22 0 0 1-44 0ZM18 49h20M17 17c5-5-5-7 0-12M28 17c5-5-5-7 0-12M39 17c5-5-5-7 0-12",
  },
  {
    id: "techji-atlas",
    label: "Atlas 选课社区",
    url: "https://atlas.gcers.org/",
    path: "M5 43 23 9h9l19 34H40L27 20 15 43zM20 36l8-4 8 4M21 46h14",
  },
  {
    id: "sjtu-pan",
    label: "交大云盘",
    url: "https://pan.sjtu.edu.cn/",
    path: "M8 10h40v30H8zM28 40v8M18 48h20M17 20l6 5-6 5m12 0h8",
  },
  {
    id: "sjtu-map",
    label: "校园地图",
    url: "https://map.sjtu.edu.cn/",
    path: "M20 28 6 34v15l15-5 14 5 15-6V28l-13 5M28 38Q4 9 28 6q24 3 0 32ZM33 19a5 5 0 1 1-10 0 5 5 0 1 1 10 0",
  },
] as const;
export const defaultShortcuts = shortcuts.slice(0, 9).map((s) => s.id);
export function shortcutIcon(id: string) {
  const s = shortcuts.find((s) => s.id === id);
  if (!s) return "";
  const petals =
    id === "sjtu-canvas"
      ? Array.from(
          { length: 8 },
          (_, i) =>
            `<g transform="rotate(${i * 45} 28 28)" fill="currentColor" stroke="none"><circle cx="28" cy="15.5" r="3.5"/><circle cx="28" cy="22" r="1.5"/></g>`,
        ).join("")
      : "";
  return `<svg viewBox="0 0 56 56" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="3.3" stroke-linecap="round" stroke-linejoin="round"><path d="${s.path}"/>${petals}</svg>`;
}
