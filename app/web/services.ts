import { request } from "./bridge";
import { planner } from "./planner";

const read = async (url: string, body?: string): Promise<string> =>
  (await request("read", { url, body })).text;
const json = async (url: string, body?: string) =>
  JSON.parse(await read(url, body));
const html = async (url: string) =>
  new DOMParser().parseFromString(await read(url), "text/html");
const label = (el?: Element | null) => el?.textContent?.trim() || "";
const field = (el: ParentNode, selector: string) =>
  label(el.querySelector(selector));
const list = (el: ParentNode, selector: string) =>
  Array.from(el.querySelectorAll(selector));

export async function academic(method: string) {
  if (method === "academicCalendar.refresh") {
    const base = "https://gc.sjtu.edu.cn/cn/academic-calendar/";
    const links = [...(await html(base)).links].flatMap((a) => {
      const url = new URL(a.getAttribute("href") || "", base);
      const match = url.pathname.match(
        /^\/wp-content\/uploads\/20\d\d\/\d\d\/[^/]*?(20\d\d)[-_](20\d\d)[^/]*\.pdf$/i,
      );
      return url.origin === new URL(base).origin &&
        match &&
        +match[1] + 1 === +match[2]
        ? [{ year: +match[1], source: url.href }]
        : [];
    });
    const latest = links.sort((a, b) => b.year - a.year)[0];
    if (!latest) throw Error("calendar");
    return { ...latest, pdf: await read(latest.source), listed: true };
  }
  const base = "https://www.sjtu.edu.cn";
  const index = await html(base + "/tg/index.html");
  const links = [...index.links].filter(
    (a) =>
      /^上海交通大学关于20\d\d年(放假及调课安排|寒假工作安排)的通知$/.test(
        a.title,
      ) && /^\/tg\/20\d{6}\/\d+\.html$/.test(a.getAttribute("href") || ""),
  );
  if (!links.length) throw Error("notices");
  const notices = await Promise.all(
    links.slice(0, 5).map(async (a) => {
      const source = base + a.getAttribute("href"),
        doc = await html(source);
      const text = (selector: string) =>
        field(doc, selector).replace(/\s/g, "");
      if (!text("#ivs_title").startsWith(a.title)) throw Error();
      return {
        title: a.title,
        source,
        published: text("#ivs_date"),
        body: text(".Article_content"),
      };
    }),
  );
  return { notices };
}
async function notices(gc: boolean) {
  const base = gc
    ? "https://gc.sjtu.edu.cn/cn/news/"
    : "https://jwc.sjtu.edu.cn/xwtg/tztg.htm";
  const doc = await html(base),
    rows = list(doc, gc ? "article.et_pb_post" : ".Newslist li").slice(0, 60);
  const items = rows.flatMap((row) => {
    const a = row.querySelector(gc ? ".entry-title a" : ".wz a");
    const href = a?.getAttribute("href") || "",
      title = label(a);
    const match = gc
      ? href.match(
          /^https:\/\/gc\.sjtu\.edu\.cn\/cn\/(?:[\w-]+\/)+(\d{4}-\d\d-\d\d)\/(\d+)\/$/,
        )
      : href.match(
          /^\.\.\/(?:content\.jsp\?urltype=news\.NewsContentUrl&wbtreeid=\d+&wbnewsid=|info\/\d+\/)(\d+)(?:\.htm)?$/,
        );
    if (!match || !title) return [];
    return [
      {
        title,
        id: match.at(-1),
        url: new URL(href, base).href,
        text: field(row, gc ? ".post-content p" : ".wz p").slice(0, 350),
        at: gc
          ? match[1]
          : field(row, ".sj p").replace(".", "-") +
            "-" +
            field(row, ".sj h2").padStart(2, "0"),
      },
    ];
  });
  if (!items.length) throw Error("unavailable");
  return { items, partial: items.length !== rows.length };
}
async function activities() {
  const doc = await html("https://events.gc.sjtu.edu.cn/");
  const items = list(doc, "article.sjtu-card").flatMap((row) => {
    const id = row
      .querySelector("a[href^='/activities/']")
      ?.getAttribute("href")
      ?.split("/")[2];
    const name = field(row, ".sjtu-card-title");
    if (!id || !/^\d+$/.test(id) || !name) return [];
    const [sponsor = "", place = ""] = list(
      row,
      ".sjtu-card-line:not(.sjtu-card-time,.sjtu-card-cap)",
    ).map(label);
    const pair = field(row, ".sjtu-card-cap").match(/(\d+)\s*\/\s*(\d+)/);
    const status = field(row, "[id^='student-activity-status-']");
    return [
      {
        source: "gc",
        id,
        name,
        sponsor,
        place,
        time: [field(row, ".sjtu-card-time .tnum"), null],
        window: [null, null],
        capacity: pair ? +pair[2] : null,
        taken: pair ? +pair[1] : null,
        registration: /已结束|已截止|确认中/.test(status)
          ? "closed"
          : /报名中|可报名/.test(status)
            ? "open"
            : status === "已满"
              ? "full"
              : "info",
      },
    ];
  });
  if (
    !items.length &&
    !doc.querySelector("#student-activity-empty:not(.hidden)")
  )
    throw Error("unavailable");
  return { items, partial: false };
}
async function transcript() {
  const get = async (path: string) =>
    (await json("https://dektcjd.sjtu.edu.cn/" + path)).entities[0];
  const labor = await get("student/education/labor");
  const [lecture, practice, honor] = await Promise.all(
    [
      "student/education/noLabor",
      "voluntaryPracticeInfo/getInfo",
      "personalHonor/getHonor",
    ].map((x) => get(x).catch(() => ({}))),
  );
  return {
    hours: parseFloat(labor.totalLaborEducationTime),
    count: labor.totalLaborEducationCount,
    records: (labor.studentLaborEducationDtos || []).map((r: any) => ({
      title: r.activityName,
      category: r.laborTypeDetail,
      date: r.activeStartTime,
      hours: parseFloat(r.duration),
    })),
    sections: {
      lectures: lecture.totalLectureCount,
      culture: lecture.totalCulturalActivityCount,
      volunteer: practice.totalVoluntaryCount,
      practice: practice.totalSocialPracticeCount,
      scholarships: honor.totalScholarshipNo,
      awards: honor.totalKechuangAwardNo,
    },
  };
}

async function report() {
  const doc = await html("https://degree.gc.sjtu.edu.cn/student/my_report");
  const root = doc.querySelector(".student-report");
  if (!root) throw Error("needs_login");
  const info = (key: string) =>
    label(
      list(root, "td > span.label").find((el) => label(el).startsWith(key))
        ?.parentElement,
    )
      .split(":")[1]
      ?.trim();
  const groups = list(root, "table.holder").map((table) => {
    const details = table.querySelector(".credit-details")!;
    const amounts = list(details, "td > span.label").map((x) =>
      Number(label(x.parentElement).split(":")[1]),
    );
    const courses = list(table, ".row-course").flatMap((row) => {
      const cells = list(row, "td").map(label);
      const [code, title, credits, grade] = cells;
      return cells.length === 4 ? [{ code, title, credits, grade }] : [];
    });
    return {
      name: field(table, ".category_name"),
      required: amounts.length === 2 ? amounts[0] : null,
      counted: amounts.at(-1),
      issues: list(details, "li").map(label),
      sufficient: !details.classList.contains("not-sufficient"),
      courses,
    };
  });
  if (!groups.length) throw Error("unavailable");
  return { groups, gpa: info("GPA:"), updated: info("Update:") };
}

async function campus(p: any) {
  const jw = "https://i.sjtu.edu.cn";
  switch (p.service) {
    case "schedule": {
      const { year, term } = p;
      const data = await json(
        jw + "/kbcx/xskbcx_cxXsgrkb.html?gnmkdm=N2151",
        new URLSearchParams({
          xnm: year,
          xqm: term,
          kzlx: "ck",
          xsdm: "",
          kclbdm: "",
          kclxdm: "",
        }).toString(),
      );
      return {
        year,
        term,
        classes: data.kbList.map((x: any) => ({
          code: x.kch,
          title: x.kcmc,
          room: x.cdmc,
          teacher: x.xm,
          college: x.kkxymc,
          campus: x.xqmc,
          day: x.xqj,
          period: x.jcs,
          weeks: x.zcd,
          credits: x.xf,
        })),
      };
    }
    case "degree": {
      const grades = [];
      for (let i = 1; i <= 10; i++) {
        const data = await json(
          jw + "/cjcx/cjcx_cxXsgrcj.html?doType=query&gnmkdm=N305005",
          "queryModel.showCount=100&queryModel.currentPage=" +
            i +
            "&xnm=&xqm=&kcbjdm=",
        );
        grades.push(
          ...data.items.map((x: any) => ({
            code: x.kch,
            title: x.kcmc,
            credits: x.xf,
            grade: x.cj,
            points: x.jd,
            year: x.xnm,
            term: x.xqmmc,
          })),
        );
        if (grades.length >= Number(data.totalResult ?? grades.length))
          return { grades };
      }
      throw Error("incomplete");
    }
    case "mydegree":
      return report();
    case "gc_notices":
    case "jwc_notices":
      return notices(p.service === "gc_notices");
    case "gc_events":
      return activities();
    case "second_class":
      return transcript();
    case "registration":
    case "planner":
      return planner(p);
    default:
      throw Error("unavailable");
  }
}

async function dining(id?: number) {
  const v = await json(
    "https://campuslife.sjtu.edu.cn/api/jczs/" + (id ? "sub?id=" + id : "main"),
  );
  if (v.code !== 0) throw Error();
  if (!id) return v.data.filter((x: any) => x.campus === "Minhang");
  return {
    ...v.data,
    subs: v.data.subs.map((x: any) => ({
      name: x.name,
      isOpen: x.isOpen,
      closeDesc: x.closeDesc,
      yesterday: x.ydaRates?.slice(0, 360),
      latest: x.curRates?.at(-1),
    })),
  };
}
async function atlas(p: any) {
  if (p.directory) {
    const doc = await html(
      "https://gc.sjtu.edu.cn/academics/courses/courses-by-number/",
    );
    return [...doc.links].flatMap((a) => {
      const id = a
        .getAttribute("href")
        ?.match(
          /^(?:https:\/\/gc\.sjtu\.edu\.cn)?\/academics\/courses\/courses-by-number\/course-info\/\?id=(\d+)$/,
        )?.[1];
      return id ? [{ id: +id, code: label(a).split(" - ")[0].trim() }] : [];
    });
  }
  const data = await json(
    "https://atlas.gcers.org/api/courses/?code=" + encodeURIComponent(p.code),
  );
  return { ...data, next: !!data.next };
}
export async function query(method: string, p: any) {
  const result = await (method === "dining.query"
    ? dining(p.id)
    : method === "ui.atlas"
      ? atlas(p)
      : campus(p));
  return { result, checked: Date.now() };
}

export async function card() {
  const get = (part: string) =>
    html(
      "https://weixin.sjtu.edu.cn/xxzx/sjtu-net/ecard/ecard" + part + ".php",
    );
  const unavailable = (error: Error) => ({
    status: error.message === "needs_login" ? "needs_login" : "unavailable",
  });
  const balance = await get("balance")
    .then((doc) => {
      const rows = list(doc, "strong")
        .map(
          (el) =>
            label(el)
              .replace(/\s/g, "")
              .match(
                /^(?:校园卡|当前|卡内|卡上|电子钱包|卡)?余额[:：]?[¥￥]?(-?\d{1,7}(?:\.\d{1,2})?)元$/,
              )?.[1],
        )
        .filter(Boolean);
      if (rows.length !== 1) throw Error();
      return {
        status: "ready",
        balanceCents: Math.round(Number(rows[0]) * 100),
      };
    })
    .catch(unavailable);
  const bill = await get("bill")
    .then((doc) => {
      const tables = list(doc, "table").filter((table) =>
        /消费日期.*地点.*交易.*卡余额/.test(
          list(table, "th").map(label).join(""),
        ),
      );
      if (tables.length !== 1) throw Error();
      const days = new Map<string, number>(),
        shops = new Map<string, number>();
      let totalCents = 0,
        count = 0,
        skipped = 0;
      for (const row of list(tables[0], "tr")) {
        const cells = list(row, "td");
        if (cells.length !== 3) continue;
        const day = label(cells[0]).slice(0, 10),
          amount = label(cells[1]).replace(/[\s元¥￥]/g, "");
        if (
          !/^\d{4}-\d\d-\d\d$/.test(day) ||
          !/^[-+]?\d{1,7}(\.\d{1,2})?$/.test(amount)
        ) {
          skipped++;
          continue;
        }
        const cents = Math.round(-Number(amount) * 100);
        if (cents <= 0) continue;
        totalCents += cents;
        count++;
        days.set(day, (days.get(day) || 0) + cents);
        const shop = Array.from(cells[0].childNodes)
          .map((x) => x.textContent?.trim())
          .find(
            (x) => x && x.length <= 48 && /\p{L}/u.test(x) && !/[<>@]/.test(x),
          );
        if (shop) shops.set(shop, (shops.get(shop) || 0) + cents);
      }
      return {
        status: count ? "ready" : skipped ? "unavailable" : "empty",
        count,
        totalCents,
        skipped,
        days: [...days].map(([day, cents]) => ({ day, cents })),
        merchants: [...shops].map(([name, cents]) => ({ name, cents })),
      };
    })
    .catch(unavailable);
  return { balance, bill };
}
