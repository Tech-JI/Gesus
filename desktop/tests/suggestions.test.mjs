import test from "node:test";
import assert from "node:assert/strict";
import {
  suggest,
  onlineCandidate,
  searchURL,
  customSearch,
} from "../src/suggestions.ts";
import palette from "../src/palette.js";
import { depth, frontage, longbin } from "../src/longbin.ts";

const p = {
  language: "zh-CN",
  search_engine: "bing",
  bookmarks: [],
  history: [],
};
test("Complete a host, keep typed search and avoid completing sensitive paths", () => {
  assert.equal(suggest("bin", p)[0].value, "bing.com");
  assert.equal(suggest("bin", p)[1].value, "bin");
  assert.equal(suggest("bin", p, [], [], false)[0].value, "bin");
  const history = [
    {
      url: "https://my.site.example/study?token=abc",
      title: "Course",
      time: 5,
    },
  ];
  const rows = suggest("my", { ...p, history });
  assert.equal(rows[0].value, "my.site.example");
  assert.equal(rows[0].url, "https://my.site.example/");
  assert.equal(rows[2].visit.time, 5);
  assert.equal(suggest("study today", p).length, 1);
  assert.equal(suggest("课程", p)[0].glyph, "search");
});
test("Bookmarks, visits and open tabs merge, provider text cannot navigate", () => {
  const item = { url: "https://oc.sjtu.edu.cn/", title: "Canvas", time: 42 };
  const rows = suggest(
    "can",
    { ...p, bookmarks: [item], history: [item, item] },
    [{ ...item, id: 29 }],
  );
  assert.equal(rows.length, 2);
  assert.equal(rows[1].glyph, "star");
  assert.equal(rows[1].tab, 29);
  assert.equal(rows[1].visit, undefined);
  const history = [
    {
      url: "https://www.google.com/search?q=%E8%AF%BE%E7%A8%8B",
      title: "...",
      time: 77,
    },
  ];
  const terms = suggest(
    "课",
    { ...p, history },
    [],
    ["课程", "gc://settings", "https://example.org"],
  );
  assert.equal(terms.length, 4);
  assert.equal(terms[1].title, "课程");
  assert.equal(terms[1].visit.time, 77);
  assert(
    terms.slice(1).every((r) => new URL(r.url).hostname === "www.bing.com"),
  );
  assert.equal(
    new URL(searchURL("X & Y", "baidu")).searchParams.get("wd"),
    "X & Y",
  );
  for (const q of [
    "https://foo.edu",
    "gc://home",
    "user@gmail.com",
    "site.name",
    "519123456",
    "localhost",
    "data:text/plain",
    "s=1",
    "a".repeat(45),
  ])
    assert(!onlineCandidate(q));
  assert(onlineCandidate("上海交大"));
});
test("Custom HTTPS search encodes one query and ignores remote completions", () => {
  const template = "https://search.example.org/lookup?term=%s";
  const url = searchURL("课程 & x=1#2", template);
  assert.equal(
    url,
    "https://search.example.org/lookup?term=%E8%AF%BE%E7%A8%8B+%26+x%3D1%232",
  );
  assert.equal(
    searchURL("https://example.org/", "https://search.test?q=%s"),
    "https://search.test/?q=https%3A%2F%2Fexample.org%2F",
  );
  const rows = suggest(
    "课程",
    {
      ...p,
      search_engine: template,
      history: [{ url, title: "History", time: 1 }],
    },
    [],
    ["课程 news"],
  );
  assert.equal(rows.length, 2);
  assert.equal(rows[0].detail, "search.example.org 搜索");
  assert.equal(rows[1].url, url);
  assert.equal(rows[1].title, "课程 & x=1#2");
  for (const invalid of [
    "custom",
    "constructor",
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
  ]) {
    assert.equal(customSearch(invalid), undefined, invalid);
    assert.equal(searchURL("private", invalid), undefined, invalid);
  }
});
function brightness(hex) {
  return [1, 3, 5].reduce((sum, i, index) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return (
      sum +
      [0.2126, 0.7152, 0.0722][index] *
        (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
    );
  }, 0);
}
const contrast = (left, right) => {
  const [a, b] = [brightness(left), brightness(right)].sort((x, y) => y - x);
  return (a + 0.05) / (b + 0.05);
};
test("Custom palette keeps text legible on every shared surface", () => {
  for (const dark of [false, true])
    for (const style of ["classic", "soft", "compact"])
      for (const seed of [
        "#275ec5",
        "#000000",
        "#ffffff",
        "#cccccc",
        "#ff00ff",
        "#ffee00",
        "#00ffff",
        "#00ee17",
        "#731325",
        "#101a58",
        "bogus",
      ]) {
        const c = palette(seed, dark, style);
        for (const surface of ["bg", "card", "surface", "chrome", "soft"])
          for (const text of ["accent", "ink", "muted", "green", "danger"]) {
            assert(
              contrast(c[surface], c[text]) >= 4.5,
              JSON.stringify({
                seed,
                style,
                dark,
                surface,
                text,
                foreground: c[text],
                background: c[surface],
              }),
            );
          }
        assert(contrast(c.on, c.accent) >= 4.5);
        assert(contrast(c.rail, c["rail-ink"]) >= 4.5);
      }
});
test("Longbin Hall footprint is close to square and stable between redraws", () => {
  assert(depth / frontage >= 0.9 && depth / frontage <= 1.1);
  const { strokes } = longbin();
  assert(strokes.every((s) => s.points.flat().every(Number.isFinite)));
  assert.deepEqual(longbin().strokes, strokes);
});

test("campus commands stay local, ordinary queries keep the search action", () => {
  const only = (q) => suggest(q, p, [], ["untrusted"]);
  assert.equal(
    only("@校 空教室")[0].url,
    "https://ids.sjtu.edu.cn/build/gofreeRoomPage",
  );
  assert.equal(
    only("@gc   math 1560J")[0].url,
    "https://atlas.gcers.org/courses?code=MATH1560J",
  );
  assert.equal(only("校车")[0].glyph, "search");
  assert.match(only("电费")[1].url, /my\.sjtu/);
  assert.equal(only("@gc javascript:anything")[0].url, "https://gcers.org/");
  assert(only("@gc").every((r) => r.url.startsWith("https://")));
  assert.equal(
    suggest("Canvas", {
      ...p,
      bookmarks: [{ url: "https://oc.sjtu.edu.cn/", title: "Canvas" }],
    }).filter((r) => r.value === "https://oc.sjtu.edu.cn/").length,
    1,
  );
  for (const q of ["空教室", "@gc card", "校园卡", "MATH1560J"])
    assert(!onlineCandidate(q));
  assert.equal(
    suggest("@gc room", { ...p, language: "en-US" })[0].title,
    "Free classrooms",
  );
});
