// Keep the source text local so cached notices are revalidated on every load.
export type OfficialNotice = {
  source: string;
  published: string;
  title: string;
  body: string;
};
export type Rule = {
  source: string;
  published: string;
  week: number;
  weekday: number;
  resume?: string;
};
const weekdays = "日一二三四五六";
function check(value: unknown): asserts value {
  if (!value) throw Error("Unrecognized teaching notice");
}
function date(y: number, m: number, d: number, w?: string) {
  const value = new Date(Date.UTC(y, m - 1, d));
  check(
    value.getUTCFullYear() === y &&
      value.getUTCMonth() === m - 1 &&
      value.getUTCDate() === d &&
      (!w || weekdays[value.getUTCDay()] === w),
  );
  return value.toISOString().slice(0, 10);
}
export function parseNotice({
  source,
  published,
  title,
  body,
}: OfficialNotice) {
  const path =
    /^https:\/\/www\.sjtu\.edu\.cn\/tg\/(20\d{6})\/(\d{4,10})\.html$/.exec(
      source,
    );
  const stamp = /^\((20\d\d)年(\d+)月(\d+)日\)$/.exec(published);
  const heading =
    /^上海交通大学关于(20\d\d)年(放假及调课安排|寒假工作安排)的通知$/.exec(
      title,
    );
  check(
    path &&
      stamp &&
      heading &&
      body.length < 12000 &&
      body.includes("特此通知"),
  );
  const issued = date(+stamp[1], +stamp[2], +stamp[3]);
  const year = +heading[1],
    winter = heading[2] === "寒假工作安排";
  check(
    path[1] === issued.replaceAll("-", "") &&
      (year === +stamp[1] + 1 || year === +stamp[1]),
  );
  const base = { source, published: issued, week: 0, weekday: 0 };
  const rules = new Map<string, Rule>();
  function add(day: string, rule: Rule) {
    check(!rules.has(day));
    rules.set(day, rule);
  }
  if (winter) {
    const m =
      /学生寒假从(20\d\d)年(\d+)月(\d+)日（周(.)）开始至(\d+)月(\d+)日（周(.)）结束，学生可于[^。]+?报到注册，(\d+)月(\d+)日（周(.)）上课。/.exec(
        body,
      );
    check(m && +m[1] === year && body.includes("另行通知"));
    const first = Date.parse(date(year, +m[2], +m[3], m[4])),
      last = Date.parse(date(year, +m[5], +m[6], m[7]));
    const resume = date(year, +m[8], +m[9], m[10]);
    check(
      last - first >= 7 * 86400000 &&
        last - first <= 65 * 86400000 &&
        Date.parse(resume) === last + 86400000,
    );
    for (let t = first; t <= last; t += 86400000)
      add(new Date(t).toISOString().slice(0, 10), { ...base, resume });
  } else {
    check(body.includes(`我校${year}年`) && body.includes("医学院另行通知"));
    const days = [
      ...body.matchAll(
        /[一二三四五六]、(元旦|清明节|劳动节|端午节|中秋节|国庆节)：(\d+)月(\d+)日（周(.)）(?:至(?:(\d+)月)?(\d+)日（周(.)）)?放假(?:调休)?，共(\d+)天。/g,
      ),
    ];
    check(days.length === 6 && new Set(days.map((m) => m[1])).size === 6);
    for (const m of days) {
      const first = Date.parse(date(year, +m[2], +m[3], m[4]));
      const last = m[6]
        ? Date.parse(date(year, +(m[5] || m[2]), +m[6], m[7]))
        : first;
      check(
        (last - first) / 86400000 + 1 === +m[8] && +m[8] >= 1 && +m[8] <= 10,
      );
      for (let t = first; t <= last; t += 86400000)
        add(new Date(t).toISOString().slice(0, 10), base);
    }
    const shifts = [
      ...body.matchAll(
        /(\d+)月(\d+)日（周(.)）上班，教学安排按(20\d\d)-(20\d\d)学年(春|秋)季学期第(\d+)周周([一二三四五六日])课表执行/g,
      ),
    ];
    check(
      shifts.length > 0 &&
        shifts.length === body.split("上班").length - 1 &&
        shifts.length === body.split("课表").length - 1,
    );
    for (const m of shifts) {
      const day = date(year, +m[1], +m[2], m[3]);
      check(
        +m[4] === year - Number(+m[1] < 9) &&
          +m[5] === +m[4] + 1 &&
          m[6] === (+m[1] >= 9 || +m[1] === 1 ? "秋" : "春") &&
          +m[7] >= 1 &&
          +m[7] <= 24,
      );
      add(day, { ...base, week: +m[7], weekday: weekdays.indexOf(m[8]) || 7 });
    }
  }
  return { year, winter, rules, issued, id: +path[2] };
}
