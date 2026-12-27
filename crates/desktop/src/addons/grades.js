function gradeScale({ attach, say, icon, esc, signal }) {
  const pct = (n) => Number(n.toFixed(10)) + "%";
  const title = say("课程等级线", "Course grading scale");
  let current,
    observer,
    previous = "";
  const cleanup = () => {
    observer?.disconnect();
    current?.remove();
    current = observer = undefined;
  };
  function read() {
    if (signal.aborted) return;
    // During a course change the URL can move ahead of Canvas's page data.
    const env = window.ENV;
    const course = location.pathname.split("/")[2];
    const provided =
      env?.COURSE_ID ??
      env?.course_id ??
      /^course_(\d+)$/.exec(env?.context_asset_string)?.[1];
    const source =
      provided != null && String(provided) !== course
        ? null
        : env?.grading_scheme;
    const scheme = source?.grading_scheme ?? source;
    const levels =
      Array.isArray(scheme) && scheme.length <= 128
        ? scheme.map((row) => {
            const name = Array.isArray(row) ? row[0] : row?.name;
            const cutoff = Array.isArray(row) ? row[1] : row?.value;
            if (
              typeof name !== "string" ||
              !name.trim() ||
              !["number", "string"].includes(typeof cutoff) ||
              !String(cutoff).trim() ||
              !Number.isFinite(+cutoff) ||
              cutoff < 0 ||
              cutoff > 1
            )
              return null;
            return {
              label: name.trim(),
              min: Number((100 * cutoff).toFixed(10)),
            };
          })
        : [];
    const valid =
      levels.length &&
      levels.every(Boolean) &&
      new Set(levels.map((r) => r.min)).size === levels.length;
    if (valid) levels.sort((a, b) => b.min - a.min);
    const next = valid ? JSON.stringify(levels) : "";
    if (previous === next && (!current || current.el.isConnected)) {
      // The grades table can be replaced independently of the scale.
      current?.refresh();
      return;
    }
    const draft = current?.manual?.() ?? null;
    previous = next;
    cleanup();
    if (!valid) return;
    current = attach();
    if (!current) {
      previous = "";
      return;
    }
    const { el } = current;
    const heading = say("试算百分制成绩", "Try a percentage");
    const copy = say("复制等级线", "Copy scale");
    const interval = (i) =>
      `${pct(levels[i].min)} ${i ? `– < ${pct(levels[i - 1].min)}` : say("及以上", "or higher")}`;
    el.innerHTML = `<section class="scale">
      <div class="scale-head"><h2>${icon("grade")}${title}</h2><button class="copy">${icon("copy")}<span>${copy}</span></button></div>
      <div class="bands">${levels.map((r, i) => `<button title="${esc(interval(i))}" data-band="${i}"><b>${esc(r.label)}</b><span>≥ ${pct(r.min)}</span></button>`).join("")}</div>
      <div class="try"><label><span>${heading}</span><span class="amount"><input type="number" inputmode="decimal" min="0" step="any" placeholder="0–100" aria-label="${heading}">%</span></label><output aria-live="polite"></output>
      <button class="current">${say("读取页面总评", "Use page total")}</button></div></section>`;
    const input = el.querySelector("input");
    const output = el.querySelector("output");
    const buttons = [...el.querySelectorAll("[data-band]")];
    function calculate() {
      const v = input.valueAsNumber;
      const index =
        Number.isFinite(v) && v >= 0 ? levels.findIndex((l) => v >= l.min) : -1;
      buttons.forEach((b, i) =>
        b.setAttribute("aria-pressed", String(i === index)),
      );
      if (index < 0) {
        output.textContent =
          input.value || input.validity.badInput
            ? say("不在等级范围内", "Outside the scale")
            : say(
                "点击等级查看起点，或输入预计总评。",
                "Select a grade or enter an estimated total.",
              );
        return;
      }
      const upper = levels[index - 1];
      const diff = upper ? Number((upper.min - v).toFixed(10)) : 0;
      output.innerHTML = `<b>${esc(levels[index].label)}</b> ${esc(upper ? say("距 " + upper.label + " 还差 " + diff + " 个百分点", diff + " percentage points to " + upper.label) : say("已达最高等级", "Highest grade reached"))}`;
    }
    let manual = false;
    input.oninput = () => {
      manual = true;
      calculate();
    };
    buttons.forEach(
      (b, i) =>
        (b.onclick = () => {
          manual = true;
          input.value = String(levels[i].min);
          calculate();
        }),
    );
    function pageScore(force = false) {
      if (manual && !force) return;
      for (const cell of document.querySelectorAll(
        "#grades_summary .final_grade .grade, .student_assignment.final_grade .grade, #final_grade .grade, .final_grade .percent, #student-grades-right-content .grade, [data-testid='final-grade']",
      )) {
        const match = cell.textContent.match(/(-?\d+(?:[.,]\d+)?)\s*[%％]/);
        if (match) {
          manual = false;
          const value = match[1].replace(",", ".");
          if (!force && input.value === value) return;
          input.value = value;
          calculate();
          return;
        }
      }
      if (force)
        output.textContent = say(
          "未找到百分制总评，可手动输入。",
          "No percentage found. Enter a score manually.",
        );
      else if (input.value || !output.textContent) {
        input.value = "";
        calculate();
      }
    }
    current.refresh = () => pageScore();
    el.querySelector(".current").onclick = () => pageScore(true);
    current.manual = () => (manual ? input.value : null);
    if (draft !== null) {
      manual = true;
      input.value = draft;
      calculate();
    } else pageScore();
    // Canvas updates the total asynchronously after What-If edits.
    observer = new MutationObserver(() => pageScore());
    const summary = document.querySelector(
      "#grades_summary, #grade-summary-content",
    );
    const sidebar = document.querySelector("#student-grades-right-content");
    const targets = [summary, sidebar].filter(Boolean);
    if (!targets.length)
      targets.push(document.querySelector("#content,main") || document.body);
    for (const target of targets)
      observer.observe(target, {
        childList: true,
        characterData: true,
        subtree: true,
      });
    const copyButton = el.querySelector(".copy");
    copyButton.onclick = async () => {
      const label = copyButton.querySelector("span");
      try {
        await navigator.clipboard.writeText(
          levels.map((l, i) => l.label + "\t" + interval(i)).join("\n"),
        );
        label.textContent = say("已复制", "Copied");
      } catch {
        label.textContent = say("复制失败", "Copy failed");
      }
      setTimeout(() => (label.textContent = copy), 1800);
    };
  }
  read();
  // ENV can be populated or replaced without any DOM mutation. Only watch a
  // visible grades page. Never make requests or guess thresholds from scores.
  const check = () => {
    if (!document.hidden) read();
  };
  const timer = setInterval(check, 1500);
  for (const name of ["load", "pageshow", "focus"])
    window.addEventListener(name, check, { signal });
  document.addEventListener("visibilitychange", check, { signal });
  signal.addEventListener(
    "abort",
    () => {
      clearInterval(timer);
      cleanup();
    },
    { once: true },
  );
}
