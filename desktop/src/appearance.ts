import { icon } from "./icons";
import { t, tr } from "./i18n";
import { defaultAppearance, defaultButtons, toolbarButtons } from "./model";
import { api } from "./native";
import palette from "./palette.js";
import type { BrowserState, Preferences } from "./types";

const seeds = [
  ["#275ec5", "学院蓝", "College blue"],
  ["#535965", "石墨", "Graphite"],
  ["#406b88", "雨幕", "Steel blue"],
  ["#008477", "湖水", "Lagoon"],
  ["#398347", "梧桐", "Plane tree"],
  ["#647345", "橄榄", "Olive"],
  ["#ac7915", "银杏", "Ginkgo"],
  ["#bb592c", "陶土", "Terracotta"],
  ["#915d4d", "栗棕", "Chestnut"],
  ["#bd4369", "海棠", "Begonia"],
  ["#963d89", "紫荆", "Orchid"],
  ["#7049bb", "藤紫", "Wisteria"],
];
const tools: Record<string, [string, string, string]> = {
  forward: ["forward", "前进", "#forward"],
  home: ["home", "学院首页", '[data-route="home"]'],
  addons: ["extensions", "扩展程序", "#addons-button"],
  downloads: ["download", "下载", '[data-action="downloads-popup"]'],
  account: ["user", "校园账号", "#account-button"],
  history: ["history", "浏览历史", '[data-quick="history"]'],
  bookmarks: ["star", "书签管理器", '[data-quick="bookmarks"]'],
  reading: ["bookmark", "稍后阅读", '[data-quick="reading"]'],
};
export function optionalTools() {
  return toolbarButtons
    .filter((id) => !defaultButtons.includes(id))
    .map(
      (id) =>
        `<button class="iconbutton" type="button" data-quick="${id}" hidden>${icon(tools[id][0])}</button>`,
    )
    .join("");
}
export function syncToolbar(p: Preferences) {
  const bar = document.getElementById("toolbar");
  if (!bar) return;
  for (const id of toolbarButtons) {
    const [, label, selector] = tools[id];
    const btn = bar.querySelector<HTMLButtonElement>(selector)!;
    const hidden = !p.toolbar_buttons.includes(id);
    if (btn.hidden !== hidden) btn.hidden = hidden;
    if (btn.dataset.quick) {
      btn.title = t(label);
      btn.setAttribute("aria-label", t(label));
    }
  }
}

export function toolbarSettings() {
  return `<details class="toolbar-settings"><summary>${icon("settings")}${tr("自定义工具栏", "Customize toolbar")}${icon("chevron")}</summary>
    <div class="tool-options">${toolbarButtons
      .map((id) => {
        const [glyph, label] = tools[id];
        return `<label>${icon(glyph)}<span>${t(label)}</span><input type="checkbox" role="switch" data-toolbar-button="${id}"></label>`;
      })
      .join("")}</div>
    <button class="textbutton" data-reset-buttons>${tr("恢复默认按钮", "Reset toolbar buttons")}</button>
    </details>`;
}

export function themeEditor() {
  const mode = [
    ["light", "sun", "浅色"],
    ["dark", "moon", "深色"],
    ["system", "monitor", "跟随系统"],
  ];
  const styles = [
    ["classic", "标准", "Classic"],
    ["soft", "柔和", "Soft"],
    ["compact", "紧凑", "Compact"],
  ];
  const options = [
    ["plain", "纯色", "Solid"],
    ["grid", "图纸", "Grid"],
    ["glow", "微光", "Glow"],
    ["waves", "涟漪", "Ripples"],
  ];
  return `<aside class="theme-editor" aria-label="${tr("自定义外观", "Customize appearance")}">
    <div class="theme-title"><h2>${tr("自定义 Gesus", "Customize Gesus")}</h2><button type="button" class="textbutton" data-reset-theme>${t("重置")}</button></div>
    <div class="theme-panel">
    <div class="theme-segments" role="group" aria-label="${t("主题")}">${mode.map(([id, glyph, label]) => `<button data-mode="${id}">${icon(glyph)}${t(label)}</button>`).join("")}</div>
    <h3>${tr("强调色", "Accent color")}<span id="color-name"></span></h3>
    <div class="theme-swatches">${seeds.map(([hex, zh, en]) => `<button data-swatch="${hex}" title="${tr(zh, en)}" aria-label="${tr(zh, en)}"><span></span>${icon("check")}</button>`).join("")}</div>
    <div class="custom-color"><label><input id="accent-color" type="color" aria-label="${tr("选择颜色", "Choose color")}">${tr("自定义颜色", "Custom color")}</label><input id="accent-hex" aria-label="${tr("十六进制颜色值", "Hex color")}" spellcheck="false" maxlength="7" autocomplete="off"></div>
    <h3>${tr("界面风格", "Style")}</h3>
    <div class="theme-segments" role="group" aria-label="${tr("界面风格", "Style")}">${styles.map(([id, zh, en]) => `<button data-style="${id}">${tr(zh, en)}</button>`).join("")}</div>
    <h3>${tr("背景", "Background")}</h3>
    <div class="theme-scenes">${options.map(([id, zh, en]) => `<button data-scene="${id}"><span>${icon("check")}</span>${tr(zh, en)}</button>`).join("")}</div>
    <div class="custom-photo">
      <button data-scene="photo"><span></span>${tr("本机图片", "My image")}</button>
      <label class="upload-photo">${icon("image")}<span>${tr("选择图片", "Choose image")}</span><input id="theme-photo" type="file" accept="image/jpeg,image/png,image/webp"></label>
      <button class="iconbutton" data-remove-photo title="${tr("移除图片", "Remove image")}" aria-label="${tr("移除图片", "Remove image")}">${icon("trash")}</button>
    </div>
    <label class="share-photo"><input type="checkbox" id="canvas-photo"><span>${tr("允许 oc.sjtu.edu.cn 上的 Canvas 网页读取并显示当前图片。更换图片后需重新授权。", "Allow Canvas pages at oc.sjtu.edu.cn to read and display this image. A new image needs separate permission.")}</span></label>
    </div>
  </aside>`;
}

export function syncAppearance(p: Preferences, photoId = "") {
  const panel = document.querySelector<HTMLElement>(".theme-editor");
  if (!panel) return;
  const dark = document.documentElement.dataset.theme === "dark";
  const theme = document.querySelector<HTMLSelectElement>("#theme")!;
  if (theme.value !== p.theme) theme.value = p.theme;
  const site = document.querySelector<HTMLInputElement>(
    '[data-pref="canvas_theme"]',
  )!;
  if (site.checked !== p.canvas_theme) site.checked = p.canvas_theme;
  site.disabled = !p.canvas_plus;
  site.closest("label")!.title = p.canvas_plus
    ? ""
    : tr("请先启用 Canvas Plus", "Enable Canvas Plus first");
  for (const btn of document.querySelectorAll<HTMLInputElement>(
    "[data-toolbar-button]",
  )) {
    const on = p.toolbar_buttons.includes(btn.dataset.toolbarButton!);
    if (btn.checked !== on) btn.checked = on;
  }
  const key = [
    p.theme,
    dark,
    p.accent_color,
    p.appearance_style,
    p.background,
    p.canvas_plus,
    p.canvas_theme,
    p.canvas_photo,
    photoId,
  ].join();
  if (panel.dataset.current === key) return;
  panel.dataset.current = key;
  const name = seeds.find(([hex]) => hex === p.accent_color);
  panel.querySelector("#color-name")!.textContent = name
    ? tr(name[1], name[2])
    : tr("自定义", "Custom");
  for (const button of panel.querySelectorAll<HTMLButtonElement>("button")) {
    const { swatch, mode, style, scene } = button.dataset;
    if (swatch) {
      const colors = palette(swatch, dark, p.appearance_style);
      button.style.setProperty("--tone", colors.accent);
      button.style.setProperty("--tint", colors.soft);
      button.style.setProperty("--base", colors.chrome);
      button.setAttribute("aria-pressed", String(p.accent_color === swatch));
    }
    if (mode) button.setAttribute("aria-pressed", String(p.theme === mode));
    if (style)
      button.setAttribute("aria-pressed", String(p.appearance_style === style));
    if (scene) {
      button.setAttribute("aria-pressed", String(p.background === scene));
      if (scene === "photo") button.hidden = !photoId;
      else
        button.style.setProperty(
          "--pattern",
          palette(p.accent_color, dark, p.appearance_style, scene).scene,
        );
    }
  }
  for (const id of ["accent-color", "accent-hex"]) {
    const input = panel.querySelector<HTMLInputElement>("#" + id)!;
    if (document.activeElement !== input || id === "accent-color")
      input.value = p.accent_color;
  }
  panel.querySelector<HTMLButtonElement>("[data-remove-photo]")!.hidden =
    !photoId;
  const share = panel.querySelector<HTMLInputElement>("#canvas-photo")!;
  share.checked = !!photoId && p.canvas_photo === photoId;
  share.parentElement!.hidden =
    !photoId || p.background !== "photo" || !p.canvas_plus || !p.canvas_theme;
}

// Re-encode locally to remove metadata, cap GPU memory and keep the request
// below the native bridge's 1 MiB limit. Do not retain the original filename.
async function prepareImage(file: File) {
  if (
    !["image/webp", "image/jpeg", "image/png"].includes(file.type) ||
    file.size > 20 * 1024 * 1024
  )
    throw Error(
      tr(
        "请选择 20 MB 以内的 JPG、PNG 或 WebP 图片。",
        "Choose a JPG, PNG or WebP image up to 20 MB.",
      ),
    );
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 2240 / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.86, 0.72, 0.55, 0.38]) {
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/webp", quality),
      );
      if (blob && blob.size < 599900) {
        const data = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(reader.error);
          reader.readAsDataURL(blob);
        });
        return data;
      }
    }
    throw Error(
      tr("图片过大，请换一张较小的图片。", "Choose a smaller image."),
    );
  } finally {
    bitmap.close();
  }
}

export function installAppearance(
  state: () => BrowserState,
  prefs: () => Preferences,
  commit: () => void,
  toast: (message: string) => void,
) {
  let revision = 0;
  async function changePhoto(file?: File) {
    const stamp = ++revision;
    try {
      const data = file ? await prepareImage(file) : "";
      if (stamp !== revision) return;
      const { photo_id } = await api("appearance.photo", { data });
      if (stamp !== revision) return;
      state().photo_id = photo_id;
      prefs().canvas_photo = "";
      if (data || prefs().background === "photo")
        prefs().background = data ? "photo" : "plain";
      commit();
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error));
    }
  }
  document.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>(
      ".theme-editor button, [data-reset-buttons]",
    );
    if (!b) return;
    const p = prefs();
    const { swatch, mode, style, scene } = b.dataset;
    if (swatch) p.accent_color = swatch;
    else if (mode) p.theme = mode;
    else if (style) p.appearance_style = style;
    else if (scene) {
      revision++;
      p.background = scene;
    } else if (b.hasAttribute("data-reset-theme")) {
      revision++;
      Object.assign(p, defaultAppearance);
    } else if (b.hasAttribute("data-reset-buttons"))
      p.toolbar_buttons = [...defaultButtons];
    else if (b.hasAttribute("data-remove-photo")) {
      void changePhoto();
      return;
    } else return;
    commit();
  });
  document.addEventListener("input", (e) => {
    const input = e.target as HTMLInputElement;
    if (input.id === "accent-color") {
      prefs().accent_color = input.value;
      commit();
    }
  });
  document.addEventListener("keydown", (e) => {
    const input = e.target as HTMLInputElement;
    if (input.id !== "accent-hex" || e.isComposing) return;
    if (e.key === "Enter" || e.key === "Escape") {
      e.preventDefault();
      if (e.key === "Escape") input.value = prefs().accent_color;
      input.blur();
    }
  });
  document.addEventListener("change", (e) => {
    const input = e.target as HTMLInputElement;
    const p = prefs();
    if (input.id === "accent-hex") {
      const hex = input.value.trim().replace(/^#/, "");
      if (/^[\da-f]{6}$/i.test(hex)) p.accent_color = "#" + hex.toLowerCase();
      else
        toast(tr("请输入六位十六进制颜色值。", "Enter a six-digit hex color."));
      input.value = p.accent_color;
    } else if (input.id === "theme-photo") {
      const file = input.files?.[0];
      if (file) void changePhoto(file);
      input.value = "";
      return;
    } else if (input.id === "canvas-photo") {
      p.canvas_photo = input.checked ? state().photo_id || "" : "";
    } else if (input.dataset.toolbarButton) {
      const list = new Set(p.toolbar_buttons);
      if (input.checked) list.add(input.dataset.toolbarButton);
      else list.delete(input.dataset.toolbarButton);
      p.toolbar_buttons = [...list];
    } else return;
    commit();
  });
}
