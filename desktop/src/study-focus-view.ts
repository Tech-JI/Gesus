import { shanghaiDay } from "./calendar";
import { calendarNotice } from "./calendar-notice";
import { freeRooms } from "./campus-search";
import { tr } from "./i18n";
import { lessonSource, clockTime } from "./lesson-time";
import type { ClassSlot } from "./study";
import { studyWindows, transferMinutes } from "./study-focus";
import "./study-focus.css";

export function studyFocus(day: string, duration: number, rows?: ClassSlot[]) {
  const windows = studyWindows(day, rows, duration);
  const label = tr("分钟", "min");
  const periods = windows
    ?.map(
      ({ from, to }) =>
        `<li><b>${clockTime(from)} – ${clockTime(to)}</b><span>${to - from} ${label}</span></li>`,
    )
    .join("");
  return `<div class="focus-study">
 <div class="focus-controls"><label>${tr("闵行 · 上海时间", "Minhang · Shanghai time")}<input type="date" id="focus-day" min="${shanghaiDay()}" value="${day}"></label>
 <label>${tr("至少自习", "Minimum duration")}<select id="focus-duration">${[30, 60, 90, 120, 150, 180].map((n) => `<option value="${n}" ${duration === n ? "selected" : ""}>${n} ${label}</option>`).join("")}</select></label></div>
 ${calendarNotice(day)}
 ${periods ? `<ul>${periods}</ul>` : `<p>${windows ? tr("当天没有足够长的剩余时段。", "No remaining gap is long enough.") : tr("当天的课表、调课范围或节次尚未确认，暂不推荐时段。", "Timetable, changes or periods unconfirmed. No time suggestions yet.")}</p>`}
 <p class="micro">${tr(`仅按课表查找 08:00–22:00 的空档，课前后各留 ${transferMinutes} 分钟。开放时间和余位请在原站确认。`, `Gaps use your timetable from 08:00 to 22:00 with ${transferMinutes} min before and after classes. Verify opening hours and availability on site.`)}</p>
 <div class="focus-links"><button class="tonal" data-open="${freeRooms}">${tr("查空教室", "Find classrooms")} ↗</button><button class="outlined" data-open="https://libseat.sjtu.edu.cn/#/ic/home">${tr("图书馆选座", "Library seats")} ↗</button><button class="textbutton" data-open="${lessonSource}">${tr("校方节次", "Class periods")} ↗</button></div></div>`;
}
