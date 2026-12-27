// Read only rendered resources and their geometry. Use the original selection
// gesture for handoff so that the site owns identifiers, rules and navigation.
function bookingPage(lab, clock) {
  const nodes = (sel, root = document) =>
    Array.from(root.querySelectorAll(sel));
  const text = (el) => el?.textContent.replace(/\s+/g, " ").trim() || "";
  const rect = (el) => el.getBoundingClientRect();
  const dayList = () => nodes("ul[class*='date-step-list'] > li");
  const route = () => {
    const path = location.pathname.replace(/\/$/, "");
    if (path === (lab ? "/v6/booking/lab" : "/web/resource/ROOM/blocks"))
      return "board";
    if (path === (lab ? "/v6/booking/lab-form" : "/web/resource/ROOM/bookings"))
      return "form";
    return "";
  };
  function status(el) {
    const classes = el.classList;
    if (classes.contains("child-booking") || classes.contains("unavailable"))
      return "closed";
    if (classes.contains("launched-by-me")) return "own";
    if (classes.contains("need-to-join")) return "invited";
    if (classes.contains("wait-approve") || classes.contains("wait-approval"))
      return "pending";
    return "busy";
  }
  // Both calendars use quarter-hour cells. Refuse to project unfamiliar grids.
  const valid = (cells, date) =>
    cells.length === 56 &&
    cells.every((el, i) =>
      (lab ? el.dataset.date : text(el))?.startsWith(
        date + (lab ? "T" : " ") + clock(8 + i / 4),
      ),
    );
  function interval(box, slots) {
    const start = rect(slots[0]),
      last = rect(slots.at(-1));
    const unit = (last.right - start.left) / slots.length;
    if (!unit || !box.width || !box.height) return null;
    const left = (box.left - start.left) / unit,
      right = (box.right - start.left) / unit;
    const a = Math.round(left),
      b = Math.round(right);
    if (Math.abs(a - left) > 0.32 || Math.abs(b - right) > 0.32 || a >= b)
      return null;
    return [8 + a / 4, 8 + b / 4];
  }
  function rooms() {
    const table = document.querySelector(".room-block-wrap .room-meetings");
    if (!table) return;
    const rows = nodes("tr.room-meetings-item", table);
    const date = text(table.querySelector(".meeting-block")).split(" ")[0];
    if (!rows.length || !/^\d{4}-\d\d-\d\d$/.test(date)) return;
    const resources = [];
    for (const row of rows) {
      const label = row.querySelector(".room-meeting-body-first");
      const name = text(label?.querySelector("div > span:first-child"));
      const slots = nodes(".meeting-block", row);
      if (!name || !valid(slots, date) || !rect(row).height) return;
      const disabled = row.classList.contains("disabled");
      resources.push({
        name,
        key: name,
        row,
        slots,
        disabled,
        size:
          Number(text(label.querySelector(".anticon-user")?.parentElement)) ||
          0,
        devices: nodes(".has-facilitie-span", label).map(text),
        approve: !!label.querySelector(".text-danger"),
        events: disabled ? [[8, 22, "unknown"]] : [],
      });
    }
    const boxes = resources.map((r) => rect(r.row));
    for (const area of nodes(".meeting-block-area", table)) {
      const box = rect(area);
      const y = box.top + box.height / 2;
      const row = resources[boxes.findIndex((b) => b.top <= y && y < b.bottom)];
      if (!row) return;
      const span = interval(box, row.slots);
      if (!span || span[0] < 8 || span[1] > 22) return;
      row.events.push([...span, status(area)]);
    }
    return { date, resources, open: 8, close: 22 };
  }
  function labs() {
    const fc = document.querySelector("main .fc-resource-timeline");
    if (!fc) return;
    const date = text(document.querySelector("main .arco-space-item")).match(
      /\d{4}-\d\d-\d\d/,
    )?.[0];
    const slots = nodes(".fc-timeline-slot-lane", fc).filter((e) =>
      e.dataset.date?.startsWith(date + "T"),
    );
    if (!date || !valid(slots, date) || !rect(slots[0]).width) return;
    const times = text(fc.querySelector(".fc-datagrid-header")).match(
      /\d\d:\d\d/g,
    );
    if (!times || times.length !== 2) return;
    const [open, close] = times.map(
      (t) => Number(t.slice(0, 2)) + Number(t.slice(3)) / 60,
    );
    if (
      open < 8 ||
      close > 22 ||
      close <= open ||
      !Number.isInteger(4 * open) ||
      !Number.isInteger(4 * close)
    )
      return;
    const lanes = new Map(
      nodes(".fc-timeline-lane[data-resource-id]", fc).map((el) => [
        el.dataset.resourceId,
        el,
      ]),
    );
    const resources = [];
    let parent;
    for (const cell of nodes(".fc-datagrid-body td[data-resource-id]", fc)) {
      const key = cell.dataset.resourceId,
        row = lanes.get(key);
      const name = text(cell.querySelector(".fc-datagrid-cell-main"))
        .replace(/ℹ️?/g, "")
        .trim();
      if (!row || !name || !key || !rect(row).height) return;
      const group = cell.querySelector(
        ".fc-icon-plus-square,.fc-icon-minus-square",
      );
      const child = !!cell.querySelector(
        ".fc-datagrid-cell-cushion > .fc-icon",
      );
      if (!child) parent = group ? key : undefined;
      const events = [];
      if (open > 8) events.push([8, open, "closed"]);
      if (close < 22) events.push([close, 22, "closed"]);
      for (const area of nodes(
        ".fc-timeline-event-harness,.fc-timeline-bg-harness",
        row,
      )) {
        const box = rect(area);
        if (
          box.right <= rect(slots[0]).left ||
          box.left >= rect(slots.at(-1)).right
        )
          continue;
        const span = interval(box, slots);
        if (!span || !area.firstElementChild) return;
        events.push([
          Math.max(8, span[0]),
          Math.min(22, span[1]),
          area.querySelector(".fc-event")
            ? status(area.firstElementChild)
            : "closed",
        ]);
      }
      resources.push({
        name,
        key,
        row,
        slots,
        group,
        parent: child ? parent : undefined,
        events,
        devices: [],
      });
    }
    if (resources.length) return { date, resources, open, close };
  }
  function read() {
    const days = dayList(),
      index = days.findIndex((e) => e.className.includes("current"));
    if (index < 0) return;
    const data = lab ? labs() : rooms();
    if (
      !data ||
      new Set(data.resources.map((r) => r.key)).size !== data.resources.length
    )
      return;
    const current = text(days[index].querySelector('[class*="day"]'));
    if (current !== data.date.slice(5).replace("-", "/")) return;
    return { ...data, days, index };
  }
  function handoff(resource, a, b) {
    const { row, slots } = resource;
    const first = (a - 8) * 4,
      last = (b - 8) * 4 - 1;
    if (!row.isConnected || first > last || !slots[first] || !slots[last])
      return false;
    if (lab) {
      const scroller = row.closest(".fc-scroller");
      if (!scroller) return false;
      const r = rect(scroller);
      const width = rect(slots[last]).right - rect(slots[first]).left;
      if (width > r.width - 4) return false;
      scroller.scrollLeft +=
        rect(slots[first]).left - r.left - (r.width - width) / 2;
    }
    row.scrollIntoView({
      block: "center",
      inline: "nearest",
      behavior: "instant",
    });
    const point = (i) => {
      const x = rect(slots[i]),
        y = rect(row);
      const clientX = x.left + x.width / 2,
        clientY = y.top + y.height / 2;
      const target = lab
        ? document.elementFromPoint(clientX, clientY)
        : slots[i];
      if (
        lab &&
        (!target?.closest(".fc-timeline-body") || target.closest(".fc-event"))
      )
        return;
      return { target, clientX, clientY };
    };
    const from = point(first),
      to = point(last);
    if (!from || !to) return false;
    function send(pos, type) {
      const { clientX, clientY, target } = pos;
      target.dispatchEvent(
        new MouseEvent(type, {
          clientX,
          clientY,
          bubbles: true,
          cancelable: true,
          view: window,
          buttons: type === "mouseup" ? 0 : 1,
        }),
      );
    }
    send(from, "mousedown");
    for (let i = first + 1; i <= last; i++) {
      const pos = point(i) || to;
      if (!lab) send(pos, "mouseover");
      send(pos, "mousemove");
    }
    send(to, "mouseup");
    return true;
  }
  return { read, route, handoff };
}
