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
 document.querySelector("#root").replaceChildren(document.querySelector("#native-form").content.cloneNode(true))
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

export async function bookingNative(page, api) {
  const site = "https://booking.gc.sjtu.edu.cn/web/resource/ROOM/blocks";
  const lab = "https://labbooking.gc.sjtu.edu.cn/v6/booking/lab";
  for (const [url, html] of [
    [site, rooms()],
    [lab, labs()],
  ])
    await page.route(url, (route) =>
      route.fulfill({ contentType: "text/html;charset=utf-8", body: html }),
    );
  const host = page.locator("#gesus-booking");
  const find = (sel) => host.locator(sel);
  await page.goto(site);
  await find("#start").waitFor({ timeout: 5000 });
  assert.equal(await find(".resource").count(), 2);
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
  await find("#frequent").click();
  await page.locator("#person").check({ timeout: 5000 });
  assert.equal(await page.locator("#subject").inputValue(), "测试主题");
  await api("preferences.patch", { booking_rooms: false });
  await host.waitFor({ state: "detached", timeout: 5000 });
  assert(await page.locator("#person").isChecked());
  assert.equal(await page.locator("#subject").inputValue(), "测试主题");
  assert.equal(await page.locator(".bp-common,.bp-summary").count(), 0);
  assert.equal(await page.evaluate(() => !!window.submitted), false);
  await page.goto(lab);
  assert.equal(await host.count(), 0);
  await api("preferences.patch", { booking_labs: true, theme: "light" });
  await find("#start").waitFor({ timeout: 5000 });
  assert.equal(await find("#start").inputValue(), "8.5");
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
}
