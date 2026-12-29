import assert from "node:assert/strict";

const date = "2099-12-27";
const times = Array.from(
  { length: 56 },
  (_, i) =>
    `${String(8 + Math.floor(i / 4)).padStart(2, "0")}:${String((i % 4) * 15).padStart(2, "0")}`,
);
const shell = `<!doctype html><meta charset="utf-8">
<style>.slots {display:flex;width:672px;height:44px;position:relative}
.slots span{width:12px;font-size:0}.meeting-block-area{position:absolute;top:0;left:192px;width:12px;height:44px}</style>
<div id="root"><ul class="date-step-list"><li class="current"><span class="day">12/27</span></li></ul>`;

function rooms() {
  const row = (
    name,
    attributes = "",
    event = "",
  ) => `<tr class="room-meetings-item ${attributes}">
 <td class="room-meeting-body-first"><div><span>${name}</span><span><i class="anticon-user"></i>6</span></div><i class="has-facilitie-span">Feishu</i></td>
 <td><div class="slots">${times.map((time) => `<span class="meeting-block">${date} ${time}</span>`).join("")}${event}</div></td></tr>`;
  return `${shell}<div class="room-block-wrap"><table class="room-meetings">
 ${row("326A Discussion Room", "", "<div class='meeting-block-area'></div>")}${row("326B", "disabled")}
 </table></div></div>
 <template id="native-form"><div class="meeting-bookings-page"><form onsubmit="window.submitted=true;return false">
 <span class="ant-select-selection-selected-value">326A Discussion Room</span>
 <input class="ant-calendar-picker-input" value="${date}"><input class="ant-time-picker-input" value="11:00">
 <input class="ant-calendar-picker-input" value="${date}"><input class="ant-time-picker-input" value="12:00">
 <div class="ant-form-item-children"><input class="ant-input" id="subject"></div>
 <div class="search-users-desktop"><button type="button" class="ant-btn" onclick="document.querySelector('.side-main-area').hidden=false">选择参与人员</button></div>
 <button type="submit">发起会议</button></form><div class="col-4"></div></div>
 <div class="side-main-area" hidden><div class="ant-menu-submenu-title" onclick="this.nextElementSibling.hidden=false">常用参会人</div><label hidden><input id="person" type="checkbox">测试人员</label></div></template>
 <script>
 document.querySelector(".slots").addEventListener("mouseup", e=>{
 if(e.target.textContent!=="${date} 11:45")return;
 history.pushState(null,"","/web/resource/ROOM/bookings");
 document.querySelector("#root").replaceChildren()
 setTimeout(() => document.querySelector("#root").append(document.querySelector("#native-form").content.cloneNode(true)), 150)
 })
 </script>`;
}

function labs() {
  const slots = (d) =>
    times
      .map(
        (t) =>
          `<span class="fc-timeline-slot-lane" data-date="${d}T${t}:00"></span>`,
      )
      .join("");
  return `${shell}<main><div class="arco-space-item">${date}</div><div class="fc-resource-timeline">
 <div class="fc-datagrid-header">实验室 08:30–21:30</div>
 <table class="fc-datagrid-body"><tr><td data-resource-id="lab1"><span class="fc-datagrid-cell-main">228 Optics Lab</span></td></tr></table>
 <div class="slots" style="width:1344px">${slots("2099-12-26")}${slots(date)}</div>
 <div class="fc-timeline-lane" data-resource-id="lab1" style="height:42px;position:relative">
 <div class="fc-timeline-event-harness" style="position:absolute;left:864px;width:12px;height:20px"><div class="fc-event wait-approve"></div></div>
 </div></div></main></div>`;
}

// Delay the site view so several paint opportunities pass before it can be
// recognized. Probe the actual CSS and host on every animation frame.
function delayed(html) {
  const [head, body] = html.split('<meta charset="utf-8">');
  return `${head}<meta charset="utf-8">
    <button id="native">原站</button>
    <script>
      window.framesSeen = [];
      function probe() {
        const root = document.documentElement;
        const frame = root.dataset.gesusBooking ||
          (getComputedStyle(root, "::after").position === "fixed" ? "loading" : "native");
        framesSeen.push(frame);
        requestAnimationFrame(probe);
      }
      requestAnimationFrame(probe);
    </script>
    ${body.replace('class="date-step-list"', 'id="calendar"').replace('id="app"', 'id="library"')}
    <script>
      setTimeout(() => {
        document.querySelector("#native").remove();
        const calendar = document.querySelector("#calendar");
        if (calendar) calendar.className = "date-step-list";
        else document.querySelector("#library").id = "app";
      }, 300);
    </script>`;
}
async function checkFrames(page) {
  const seen = await page.evaluate(() => framesSeen);
  assert(seen.includes("loading"), seen.join(","));
  assert(!seen.includes("native"), seen.join(","));
}

export async function bookingNative(page, api) {
  const site = "https://booking.gc.sjtu.edu.cn/web/resource/ROOM/blocks";
  const lab = "https://labbooking.gc.sjtu.edu.cn/v6/booking/lab";
  for (const [url, html] of [
    [site, rooms()],
    [lab, labs()],
  ])
    await page.route(url, (route) =>
      route.fulfill({
        contentType: "text/html;charset=utf-8",
        body: delayed(html),
      }),
    );
  const host = page.locator("#gesus-booking");
  const find = (sel) => host.locator(sel);
  await page.goto(site);
  await find("#start").waitFor({ timeout: 5000 });
  await checkFrames(page);
  assert.equal(await find(".resource").count(), 2);
  await page.evaluate(() => {
    const first = document.querySelector(".date-step-list li");
    const second = first.cloneNode(true);
    second.className = "";
    second.querySelector(".day").textContent = "12/28";
    first.after(second);
    for (const day of [first, second]) {
      day.onclick = () => {
        first.className = second.className = "";
        day.className = "current";
        setTimeout(() => {
          for (const el of document.querySelectorAll(".meeting-block"))
            el.textContent =
              (day === first ? "2099-12-27" : "2099-12-28") +
              el.textContent.slice(10);
        }, 150);
      };
    }
  });
  for (const day of [1, 0]) {
    await find(`#days [data-day="${day}"]`).click();
    await find(`#days [data-day="${day}"][aria-pressed=true]`).waitFor();
  }
  await checkFrames(page);
  await find("#start").selectOption("11.25");
  assert(await find("#review").isDisabled());
  assert.match(await find("#conflict").innerText(), /12:00–12:15/);
  await find("[data-at]").click();
  assert.equal(await find("#start").inputValue(), "12.25");
  await find("#start").selectOption("11");
  assert(await find("#review").isEnabled());
  assert.equal(await find("#count").innerText(), "1");
  await find("#topic").fill("测试主题");
  await api("preferences.patch", { theme: "dark", booking_labs: false });
  await page.locator("#gesus-booking[data-dark]").waitFor({ timeout: 5000 });
  await find("#original").click();
  await find("#return").waitFor();
  assert.equal(await page.locator("#root").getAttribute("inert"), null);
  await find("#return").click();
  assert.equal(await find("#topic").inputValue(), "测试主题");
  await page.evaluate(() => {
    framesSeen.length = 0;
  });
  await find("#frequent").click();
  await page.locator("#person").check({ timeout: 5000 });
  await checkFrames(page);
  assert.equal(await page.locator("#subject").inputValue(), "测试主题");
  await api("preferences.patch", { booking_rooms: false });
  await host.waitFor({ state: "detached", timeout: 5000 });
  assert(await page.locator("#person").isChecked());
  assert.equal(await page.locator("#subject").inputValue(), "测试主题");
  assert.equal(await page.locator(".bp-common,.bp-summary").count(), 0);
  assert.equal(await page.evaluate(() => !!window.submitted), false);
  await page.goto(lab);
  await page.locator("#native").waitFor({ state: "detached" });
  assert.equal(
    await page.evaluate(() => framesSeen.includes("loading")),
    false,
  );
  assert.equal(await host.count(), 0);
  await api("preferences.patch", { booking_labs: true, theme: "light" });
  await find("#start").waitFor({ timeout: 5000 });
  assert.equal(await find("#start").inputValue(), "8.5");
  await page.evaluate(() => {
    const app = document.querySelector("#root");
    const next = app.cloneNode(true);
    next.inert = false;
    app.replaceWith(next);
    document.querySelector("#gesus-booking").remove();
  });
  await page.locator("#root[inert]").waitFor();
  await find("#start").selectOption("12");
  assert.match(await find("#conflict").innerText(), /12:00–12:15 待审批/);
  await page.evaluate(() =>
    history.pushState(null, "", "/v6/booking/equipment"),
  );
  await host.waitFor({ state: "detached", timeout: 5000 });
  assert.equal(await page.locator("#root").getAttribute("inert"), null);
  await page.evaluate(() =>
    document.querySelectorAll(".fc-timeline-slot-lane")[58].remove(),
  );
  await page.evaluate(() => history.back());
  await page.waitForURL(lab);
  await page.waitForTimeout(250);
  assert.equal(await host.count(), 0, "unrecognized grids must stay native");
  await page.waitForFunction(
    () =>
      getComputedStyle(document.documentElement, "::after").position !==
      "fixed",
    null,
    { timeout: 5100 },
  );
  await page.locator("#root").click({ timeout: 1000 });
  await page.goto(lab);
  await find("#start").waitFor();
  await checkFrames(page);
  await page.goto(lab);
  await page.waitForFunction(() => framesSeen.includes("loading"));
  await api("preferences.patch", { booking_plus: false });
  await page.locator("#native").waitFor({ state: "detached" });
  assert.equal(await host.count(), 0);
  assert.notEqual(
    await page
      .locator("html")
      .evaluate((el) => getComputedStyle(el, "::after").position),
    "fixed",
  );
  await page.evaluate(() => history.pushState(null, "", "/login"));
  await api("preferences.patch", { booking_plus: true });
  await page.locator(".fc-resource-timeline").click({ timeout: 1000 });
  assert.equal(await host.count(), 0);
  await page.route(lab + "?login", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: '<input type="password">',
    }),
  );
  await page.goto(lab + "?login");
  await page.locator('input[type="password"]').click({ timeout: 1000 });
  assert.equal(await host.count(), 0);
  await libraryNative(page, api);
}

// Only local HTML is served here, including the final form. A native dot
// opens the form in this fixture so that we can detect accidental submits.
async function libraryNative(page, api) {
  const base = "https://libseat.sjtu.edu.cn/";
  const html = `<!doctype html><meta charset="utf-8">
<div id="app"><div class="container"><div class="wrap">
<div class="navigation">
 <button class="el-menu-item pleft20" onclick="show('commonSeat','common')">常用座位</button>
 <div class="el-submenu pleft20"><div class="el-submenu__title"><span>主馆<span class="corner">(3/5)</span></span></div>
 <div class="el-submenu pleft40"><div class="el-submenu__title"><span>二楼</span></div>
 <button class="el-menu-item pleft60" onclick="show('seatPredetermine/36','map')"><span>B200<span class="corner">(1/3)</span></span></button>
 <button class="el-menu-item pleft60 is-disabled"><span>C200<span class="corner">(2/2)</span></span></button>
 </div></div>
</div><div class="innerWrap">首页</div></div></div></div>
<template id="map"><div class="seat"><section class="seatOperation"><div class="time-container">
<div class="el-select"><input value="09:45"></div>
<div class="el-select"><input id="end" value="10:45"><ul class="el-select-dropdown" hidden>
<li class="el-select-dropdown__item selected">10:45</li>
<li class="el-select-dropdown__item" onclick="extend(this)">11:45</li>
<li class="el-select-dropdown__item is-disabled">12:45</li>
</ul></div></div></section>
<div class="seat-area"><div class="grid">
<img alt="测试底图" width="150" height="32" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='150' height='32'%3E%3Crect width='150' height='32' fill='white'/%3E%3C/svg%3E">
<button class="draggable green" title="LB2-M-056" onclick="document.querySelector('#application').hidden=false">056</button>
<button class="draggable yellowGreen" title="LB2-M-057">057</button>
<button class="draggable yellow" title="LB2-M-058">058</button>
</div></div>
<div class="status_wrapper"><span class="free">空闲中</span><span class="half_free">半空闲</span><span class="busy">使用中</span></div>
</div></template>
<template id="common"><div class="warp"><button id="saved">常用座位</button></div></template>
<form class="el-dialog__wrapper" id="application" onsubmit="window.submitted=true;return false" hidden>
<div class="el-dialog"><div class="el-dialog__header">申请预约</div>
<input class="el-input__inner" id="form-time" value="10:45">
<button type="submit">提交</button><button type="button" id="cancel" onclick="this.form.hidden=true">取消</button></div></form>
<script>
function show(path,template){
  location.hash="/ic/"+path
  const view = document.querySelector('.navigation').nextElementSibling;
  view.remove();
  setTimeout(()=>document.querySelector('.navigation').after(document.getElementById(template).content.cloneNode(true)),180)
}
function extend(item){
  document.querySelector('#end').value=item.textContent
  document.querySelector('.selected').classList.remove('selected')
  item.classList.add('selected')
  document.querySelector('.yellowGreen').className="draggable yellow"
}
</script>`;
  await page.route(base + "**", (route) =>
    route.fulfill({
      contentType: "text/html;charset=utf-8",
      body: delayed(html),
    }),
  );
  await page.goto(base + "#/ic/home");
  const host = page.locator("#gesus-booking");
  const side = page.locator("#gesus-library-seats");
  const q = (sel) => host.locator(sel);
  const seat = (sel) => side.locator(sel);
  await q("#area-query").waitFor({ timeout: 5000 });
  assert.equal(
    await q("nav [aria-pressed=true]").getAttribute("data-url"),
    "2",
  );
  await q("#sort").click();
  assert(await q(".zone").first().isDisabled());
  await q("#area-query").fill("B200");
  assert.equal(await q(".zone").count(), 1);
  await q(".zone").click();
  const plan = page.locator(".grid > img");
  const blend = () =>
    plan.evaluate((img) => getComputedStyle(img).mixBlendMode);
  await q("#plan-colors").waitFor();
  await checkFrames(page);
  assert.equal(await blend(), "multiply");
  const dot = page.locator(".grid .green");
  await api("preferences.patch", { theme: "dark" });
  await page.locator("#gesus-booking[data-dark]").waitFor();
  assert.equal(await blend(), "screen");
  const bounds = await dot.boundingBox();
  await q("#plan-colors").click();
  assert.equal(await blend(), "normal");
  assert.equal(
    await plan.evaluate((img) => getComputedStyle(img).filter),
    "none",
  );
  assert.deepEqual(await dot.boundingBox(), bounds);
  await q("#plan-colors").click();
  assert.equal(await blend(), "screen");
  for (const [target, legend] of [
    ["green", "free"],
    ["yellowGreen", "half_free"],
    ["yellow", "busy"],
  ]) {
    const symbol = (el, pseudo) => getComputedStyle(el, pseudo).background;
    assert.equal(
      await page.locator(".grid ." + target).evaluate(symbol, null),
      await page
        .locator(".status_wrapper ." + legend)
        .evaluate(symbol, "::before"),
    );
  }
  await api("preferences.patch", { theme: "light" });
  await page.locator("#gesus-booking:not([data-dark])").waitFor();
  assert.equal(await blend(), "multiply");
  await seat("[data-status=partial]").click();
  assert.equal(await seat("[data-seat]").innerText(), "057");
  await seat("[data-status=all]").click();
  assert.equal(await seat("[data-seat]").count(), 3);
  assert(await seat('[data-length="3"]').isDisabled());
  await seat('[data-length="2"]').click();
  await seat('[data-length="2"][aria-pressed=true]').waitFor();
  assert.equal(await page.locator("#end").inputValue(), "11:45");
  assert.equal(await page.locator("#form-time").inputValue(), "10:45");
  assert.equal(await seat("[data-status=partial] b").innerText(), "0");
  await seat("#seat-query").fill("056");
  await seat("[data-seat]").click();
  assert(await page.locator(".green[data-gesus-located]").isVisible());
  assert(await page.locator("#application").isHidden());
  await seat("#view-seat").click();
  await page.locator("#cancel").click();
  assert.equal(await page.evaluate(() => !!window.submitted), false);
  await q("#original").click();
  await q("#return").waitFor();
  assert.equal(await blend(), "normal");
  assert.equal(
    await page.locator("[data-gesus-located],#gesus-library-seats").count(),
    0,
  );
  await q("#return").click();
  await seat("#seat-query").waitFor();
  await api("preferences.patch", { booking_library: false });
  await host.waitFor({ state: "detached", timeout: 5000 });
  assert.equal(await side.count(), 0);
  assert(await page.locator(".navigation").isVisible());
  await api("preferences.patch", { booking_library: true });
  await q('[data-shortcut="0"]').click();
  await page.locator("#gesus-booking[data-view=common]").waitFor();
  assert(await page.locator("#saved").isVisible());
  assert.equal(await side.count(), 0);
  await page.evaluate(() => {
    location.hash = "/ic/account";
  });
  await host.waitFor({ state: "detached", timeout: 5000 });
  assert.equal(
    await page.locator("html").getAttribute("data-gesus-booking"),
    null,
  );
}
