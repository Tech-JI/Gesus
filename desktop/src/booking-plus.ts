import { tr } from "./addons";
import { icon } from "./icons";
import type { Preferences } from "./types";

export function bookingPlus() {
  const toggle = (key: keyof Preferences, label: string, desc = "") =>
    `<label class="browser-setting"><span>${label}${desc ? `<small>${desc}</small>` : ""}</span><input type="checkbox" role="switch" data-pref="${key}"></label>`;
  return `<div id="booking-options">
    <div class="extension-actions">
      <button class="outlined" data-open="https://booking.gc.sjtu.edu.cn/web/resource/ROOM/blocks">${tr("打开会议室", "Meeting rooms")}${icon("external")}</button>
      <button class="outlined" data-open="https://labbooking.gc.sjtu.edu.cn/v6/booking/lab">${tr("打开实验室", "Laboratories")}${icon("external")}</button>
      <button class="outlined" data-open="https://libseat.sjtu.edu.cn/#/ic/home">${tr("打开图书馆", "Library seats")}${icon("external")}</button>
    </div>
    ${toggle("booking_plus", tr("启用 Booking Plus", "Enable Booking Plus"), tr("跟随浏览器外观。在预约页可随时切回原版。", "Follows browser appearance. Switch to the original page at any time."))}
    <fieldset>
      <h2>${tr("预约系统", "Booking sites")}</h2>
      ${toggle("booking_rooms", tr("会议室预约", "Meeting rooms"), tr("按容量和设备找房，直接选择原站常用参会人。", "Filter by capacity and equipment. Pick frequent participants from the site."))}
      ${toggle("booking_labs", tr("实验室预约", "Laboratories"), tr("按实验室展开工位，查看全天时段。", "Expand lab workstations and compare times across the day."))}
      ${toggle("booking_library", tr("图书馆座位预约", "Library seats"), tr("比较分馆余座，在原座位图定位座号，保留常用座位。", "Compare libraries, locate seats on the original map and revisit frequent seats."))}
      <h2>${tr("会议室与实验室时间表", "Room and lab schedules")}</h2>
      <label class="browser-setting"><span>${tr("默认时长", "Default duration")}</span><select id="booking-duration">${[30, 60, 90, 120, 150, 180].map((n) => `<option value="${n}">${n} ${tr("分钟", "min")}</option>`).join("")}</select></label>
      ${toggle("booking_only_free", tr("默认只显示整段空闲的资源", "Only show free resources by default"))}
      ${toggle("booking_stars_first", tr("收藏优先", "Show favourites first"))}
    </fieldset>
    <p class="micro">${tr("空闲情况来自当前网页。资格、审批和提交由原站处理。收藏保存在当前站点，本扩展不保存人员名单。", "Availability comes from the open page. The booking sites handle eligibility, approval and submission. Favourites stay on this site. Booking Plus does not store participants.")}</p>
  </div>`;
}
export function bookingPreview() {
  return `<aside class="canvas-editor"><div id="booking-preview"></div><p>${tr("示例排期 · 实际时段以原站为准", "Sample schedule · Verify times on the booking site")}</p></aside>`;
}
export function syncBooking(p: Preferences) {
  const root = document.getElementById("booking-options");
  const preview = document.getElementById("booking-preview");
  if (!root || !preview) return;
  const key = [
    p.booking_plus,
    p.booking_labs,
    p.booking_library,
    p.booking_rooms,
    p.booking_duration,
    p.booking_only_free,
    p.booking_stars_first,
    p.language,
  ].join();
  if (preview.dataset.key === key) return;
  preview.dataset.key = key;
  root.querySelector("fieldset")!.disabled = !p.booking_plus;
  root.querySelector("select")!.value = String(p.booking_duration);
  for (const el of root.querySelectorAll<HTMLInputElement>("input[data-pref]"))
    el.checked = p[el.dataset.pref as keyof Preferences] === true;
  if (
    !p.booking_plus ||
    !(p.booking_rooms || p.booking_labs || p.booking_library)
  ) {
    preview.textContent = tr("预约页面保持原版", "Original booking pages");
    return;
  }
  if (!p.booking_rooms && !p.booking_labs) {
    preview.innerHTML = `<b>${icon("calendar")}${tr("图书馆座位", "Library seats")}</b>
     <p>${tr("主馆二楼 · B200 中区", "Main Library · B200")}</p>
     <div class="bp-seats">${Array.from({ length: 18 }, (_, i) => `<span class="${i % 4 === 0 ? "taken" : ""}">${String(i + 1).padStart(2, "0")}</span>`).join("")}</div>`;
    return;
  }
  const names = p.booking_rooms
    ? ["203", "326A", "326B"]
    : ["228", "310A", "310B"];
  const order = p.booking_stars_first ? [1, 0, 2] : [0, 1, 2];
  preview.innerHTML = `<b>${icon("calendar")} ${tr("预约助手", "Booking Plus")} <span>${p.booking_duration} ${tr("分钟", "min")}</span></b>
    <div class="bp-axis"><i></i> <span>10</span> <span>11</span> <span>12</span> <span>13</span> <span>14</span></div>
    ${order
      .filter((i) => i !== 0 || !p.booking_only_free)
      .map(
        (i) =>
          `<div class="bp-row">${i === 1 ? icon("star") : ""}${names[i]}<div><i style="left:${[30, 20, 0][i]}%;width:${i === 1 ? p.booking_duration / 3 : 17}%"></i></div></div>`,
      )
      .join("")}`;
}
