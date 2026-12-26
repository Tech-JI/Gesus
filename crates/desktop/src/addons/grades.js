function gradeScale({ el, say, icon, esc, signal }) {
  const pct = (n) => Number(n.toFixed(10)) + "%";
  const title = say("课程等级线", "Course grading scale");
  const refreshLabel = say("重新读取", "Read again");
  function read() {
    if (signal.aborted) return;
    const source = window.ENV?.grading_scheme;
    const scheme = source?.grading_scheme ?? source;
    const levels = Array.isArray(scheme)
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
    if (
      !levels.length ||
      levels.some((r) => !r) ||
      new Set(levels.map((r) => r.min)).size !== levels.length
    ) {
      el.innerHTML = `<div class="missing">${icon("grade")}<span>${say("本页未提供可用的等级线。", "No grading scale is available on this page.")}</span><button>${refreshLabel}</button></div>`;
      el.querySelector("button").onclick = read;
      return;
    }
    levels.sort((a, b) => b.min - a.min);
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
      else calculate();
    }
    el.querySelector(".current").onclick = () => pageScore(true);
    pageScore();
    // Canvas updates the total asynchronously after What-If edits.
    const observer = new MutationObserver(() => pageScore());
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
    signal.addEventListener("abort", () => observer.disconnect(), {
      once: true,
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
  if (!window.ENV?.grading_scheme)
    window.addEventListener(
      "load",
      () => {
        if (el.querySelector(".missing")) read();
      },
      { once: true, signal },
    );
}
