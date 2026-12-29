import test from "node:test";
import assert from "node:assert/strict";
import { mainCampusRule, mergeNotices } from "../src/calendar.ts";
import { parseNotice } from "../src/calendar-rules.ts";
import { adjustedDay } from "../src/calendar-classes.ts";

// Synthetic notice in a different year. Actual source documents stay outside the repository.
const annual = {
  source: "https://www.sjtu.edu.cn/tg/20371202/330024.html",
  published: "(2037年12月2日)",
  title: "上海交通大学关于2038年放假及调课安排的通知",
  body:
    "我校2038年安排。" +
    "一、元旦：1月1日（周五）至3日（周日）放假，共3天。" +
    "二、清明节：4月5日（周一）放假，共1天。" +
    "三、劳动节：5月1日（周六）至5日（周三）放假调休，共5天。" +
    "5月8日（周六）上班，教学安排按2037-2038学年春季学期第11周周四课表执行。" +
    "四、端午节：6月9日（周三）放假，共1天。" +
    "五、中秋节：9月15日（周三）放假，共1天。" +
    "六、国庆节：10月1日（周五）至7日（周四）放假调休，共7天。医学院另行通知。特此通知。",
};
test("newer annual notice supersedes an older version only after full validation", () => {
  const day = "2038-05-08";
  const update = {
    ...annual,
    source: annual.source.replace("1202", "1203"),
    published: "(2037年12月3日)",
    body: annual.body.replace("11周", "10周"),
  };
  mergeNotices([update, annual]);
  assert.equal(mainCampusRule(day).week, 10);
  assert.equal(mainCampusRule(day).weekday, 4);
  assert.equal(mainCampusRule(day).published, "2037-12-03");
  assert.equal(mainCampusRule("2038-05-05").weekday, 0);
  const c = {
    day: 4,
    period: "1-2",
    campus: "闵行",
    college: "外国语学院",
    weeks: "10",
    code: "ENGL1",
  };
  assert.deepEqual(
    adjustedDay([c, { ...c, college: "浦江国际学院" }], day, 13).classes,
    [c],
  );
  for (const body of [
    annual.body.replace("国庆节", ""),
    annual.body.replace("8日（周六", "8日（周日"),
    annual.body.replace("2037-2038", "2036-2037"),
    annual.body.replace("课表执行", ""),
  ]) {
    assert.throws(() => mergeNotices([{ ...update, body }]));
  }
  assert.equal(mainCampusRule(day).week, 10);
  assert.throws(() =>
    parseNotice({
      ...annual,
      source: "https://example.org/tg/20371202/330024.html",
    }),
  );
});
test("winter teaching resumption has a distinct date from the week boundary", () => {
  const body =
    "学生寒假从2038年1月18日（周一）开始至2月16日（周二）结束，学生可于2月16日报到注册，2月17日（周三）上课。另行通知。特此通知。";
  const notice = {
    ...annual,
    body,
    title: "上海交通大学关于2038年寒假工作安排的通知",
  };
  mergeNotices([notice]);
  assert.equal(mainCampusRule("2038-02-15").resume, "2038-02-17");
  assert.equal(mainCampusRule("2038-02-17"), undefined);
  assert.throws(() =>
    parseNotice({ ...notice, body: body.replace("17日", "18日") }),
  );
});
