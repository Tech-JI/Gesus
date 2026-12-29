function gradeScale({ attach, say, icon, esc, signal }) {
  const pct = (n) => Number(n.toFixed(10)) + "%";
  const title = say("课程等级线与试算", "Grading scale and estimates");
  const totals =
    "#grades_summary .final_grade .grade, .student_assignment.final_grade .grade, #final_grade .grade, .final_grade .percent, #student-grades-right-content .grade, [data-testid='final-grade']";
  const visible = (el) =>
    !el.closest('[hidden], [aria-hidden="true"], .screenreader-only') &&
    el.checkVisibility({ visibilityProperty: true, opacityProperty: true });
  // Canvas can send a complete default grading_scheme on percentage-only
  // pages. Only the displayed course total can confirm a published grade.
  function publishedGrade() {
    const letter = Array.from(
      document.querySelectorAll(
        "#final_letter_grade_text, .final_grade .letter_grade, #final_grade .letter_grade, [data-testid='final-letter-grade']",
      ),
    ).find(visible);
    if (letter) return letter.innerText.trim();
    for (const cell of document.querySelectorAll(totals)) {
      if (!visible(cell)) continue;
      const match = cell.innerText.match(/[%％]\s*[(（]([^()（）]+)[)）]\s*$/);
      if (match) return match[1].trim();
    }
    return "";
  }
  let current,
    previous = "";
  const cleanup = () => {
    current?.remove();
    current = undefined;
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
      env && "course_active_grading_scheme" in env
        ? env.course_active_grading_scheme
        : env?.grading_scheme;
    const published =
      (provided == null || String(provided) === course) &&
      !env?.hide_final_grades &&
      !env?.exclude_total &&
      !env?.restrict_quantitative_data &&
      env?.grading_standard_enabled !== false &&
      !source?.points_based &&
      source &&
      publishedGrade();
    const scheme =
      published && (source.grading_scheme ?? source.data ?? source);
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
      levels.length >= 2 &&
      levels.every(Boolean) &&
      levels.some((r) => r.label === published) &&
      new Set(levels.map((r) => r.min)).size === levels.length;
    if (valid) levels.sort((a, b) => b.min - a.min);
    const next = valid ? JSON.stringify(levels) : "";
    if (previous === next && (!current || current.el.isConnected)) {
      // The grades table can be replaced independently of the scale.
      current?.refresh(published);
      return;
    }
    const draft = current?.manual?.() ?? null;
    const open = current?.el.querySelector("details").open;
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
    el.innerHTML = `<details class="scale"${open ? " open" : ""}>
      <summary>${icon("grade")}${title}<b class="published"></b>${icon("down")}</summary>
      <div class="scale-body">
      <small class="scale-note">${say("等级线来自本课 Canvas 页面。试算只在本页进行，四舍五入或教师调整可能影响正式等级。", "Cutoffs come from this Canvas course. Estimates stay on this page. Rounding or instructor changes can affect the official grade.")}</small>
      <div class="bands">${levels.map((r, i) => `<button title="${esc(interval(i))}" data-band="${i}"><b>${esc(r.label)}</b><span>≥ ${pct(r.min)}</span></button>`).join("")}</div>
      <div class="try"><label><span>${heading}</span><span class="amount"><input type="number" inputmode="decimal" min="0" step="any" placeholder="0–100" aria-label="${heading}">%</span></label><output aria-live="polite"></output>
      <button class="current">${say("读取页面总评", "Use page total")}</button><button class="copy" aria-label="${copy}" title="${copy}">${icon("copy")}<span>${copy}</span></button></div></div></details>`;
    const input = el.querySelector("input");
    const output = el.querySelector("output");
    const buttons = [...el.querySelectorAll("[data-band]")];
    let pageGrade;
    function calculate() {
      const v = input.valueAsNumber;
      const estimated =
        Number.isFinite(v) && v >= 0 ? levels.findIndex((l) => v >= l.min) : -1;
      // Rounding and instructor overrides can put a displayed total outside
      // its band. Only a manual estimate should replace the displayed grade.
      const index = manual
        ? estimated
        : levels.findIndex((l) => l.label === pageGrade);
      buttons.forEach((b, i) =>
        b.setAttribute("aria-pressed", String(i === index)),
      );
      if (index !== estimated) {
        output.textContent = say("页面等级 ", "Canvas grade ") + pageGrade;
        return;
      }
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
    function pageScore(grade, force = false) {
      const changed = pageGrade !== grade;
      pageGrade = grade;
      if (changed) el.querySelector(".published").textContent = grade;
      if (manual && !force) return;
      for (const cell of document.querySelectorAll(totals)) {
        if (!visible(cell)) continue;
        const match = cell.innerText.match(/(-?\d+(?:[.,]\d+)?)\s*[%％]/);
        if (match) {
          manual = false;
          const value = match[1].replace(",", ".");
          if (!force && !changed && input.value === value) return;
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
      else if (changed || input.value || !output.textContent) {
        input.value = "";
        calculate();
      }
    }
    current.refresh = pageScore;
    el.querySelector(".current").onclick = () => pageScore(pageGrade, true);
    current.manual = () => (manual ? input.value : null);
    if (draft !== null) {
      manual = true;
      input.value = draft;
      calculate();
    }
    pageScore(published);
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
  // Observe Canvas's total even before a scale exists, and after What-If
  // replaces the grades table. Changes inside our shadow root stay private.
  const observer = new MutationObserver(read);
  for (const node of new Set([
    document.querySelector("#content,main") || document.body,
    document.querySelector("#right-side, #student-grades-right-content"),
  ])) {
    if (node)
      observer.observe(node, {
        childList: true,
        characterData: true,
        subtree: true,
        attributeFilter: ["class", "hidden", "aria-hidden", "style"],
      });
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
      observer.disconnect();
      cleanup();
    },
    { once: true },
  );
}
