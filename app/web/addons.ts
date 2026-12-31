import type { Tab, Preferences } from "../../desktop/src/types";
import palette from "../../desktop/src/palette.js?raw";
import canvasCss from "./canvas.css?raw";
import siteCss from "./sites.css?raw";
import { request, script } from "./bridge";
import { userScripts } from "./plugins";

const sources = import.meta.glob<string>(
  [
    "../../crates/desktop/src/addons/{canvas,booking,media}/*.{js,css}",
    "../../crates/desktop/src/addons/{project*,quick-login,atlas-login,reader,status}.{js,css}",
  ],
  { eager: true, query: "?raw", import: "default" },
);
function raw(name: string) {
  const text = sources["../../crates/desktop/src/addons/" + name];
  if (!text) throw Error("Missing add-on " + name);
  return text;
}
const js = (name: string) => "(\n" + raw(name + ".js") + "\n)";
const colors = palette.replace("export default ", "");
const json = JSON.stringify;
const login: Record<string, string> = {
  "degree.gc.sjtu.edu.cn": "degree",
  "bpm.gc.sjtu.edu.cn": "bpm",
  "i.gc.sjtu.edu.cn": "bpm",
  "oc.sjtu.edu.cn": "canvas",
  "i.sjtu.edu.cn": "academics",
  "latex.sjtu.edu.cn": "latex",
  "latex-en.sjtu.edu.cn": "latex",
  "atlas.gcers.org": "atlas",
};
const asset = async (name: string) => {
  const response = await fetch("./" + name + ".js");
  if (!response.ok) throw Error("Missing " + name);
  return response.text();
};
const fit = `(() => {
  let meta = document.querySelector('meta[name=viewport]');
  if (!meta) { meta = document.createElement('meta'); meta.name='viewport'; document.head.append(meta); }
  meta.content='width=device-width, initial-scale=1';
})()`;

function eligible(url: URL, p: Preferences) {
  const host = url.hostname;
  const provider =
    !url.port && (login[host] || (host.endsWith(".sjtu.edu.cn") && "other"));
  const library = host === "libseat.sjtu.edu.cn";
  const booking = url.port
    ? undefined
    : host === "booking.gc.sjtu.edu.cn"
      ? p.booking_rooms
      : host === "labbooking.gc.sjtu.edu.cn"
        ? p.booking_labs
        : library
          ? p.booking_library
          : undefined;
  const project =
    !url.port &&
    host === "make.sjtu.edu.cn" &&
    /^\/(?:$|(?:thdprint|laser|format-factory)(?:\/|$))/.test(url.pathname);
  return { provider, library, booking, project };
}

export async function checkAddons(tab: Tab, p: Preferences) {
  const url = new URL(tab.url);
  if (url.hostname.replace(/\.$/, "") === "jaccount.sjtu.edu.cn") return {};
  const { provider, booking, project } = eligible(url, p);
  const settings = {
    media: p.media_tools,
    canvas: provider === "canvas" ? p.canvas_plus : undefined,
    booking: booking === undefined ? undefined : p.booking_plus && booking,
    project: project ? p.project_plus : undefined,
    atlas: provider === "atlas",
    login: provider
      ? p.quick_login && p.quick_login_sites.includes(provider)
      : undefined,
  };
  const report = await script(tab, js("status") + "(" + json(settings) + ")");
  if (report?.href === tab.url) return report.statuses;
}

export async function applyAddons(tab: Tab, p: Preferences, initial: boolean) {
  const target = { ...tab };
  const url = new URL(target.url);
  const host = url.hostname;
  if (
    url.protocol !== "https:" ||
    host.replace(/\.$/, "") === "jaccount.sjtu.edu.cn"
  )
    return;
  const run = (source: string) => script(target, source);
  const design = {
    theme: p.theme,
    accent: p.accent_color,
    style: p.appearance_style,
    en: p.language === "en-US",
  };
  const { provider, library, booking, project } = eligible(url, p);
  if (
    initial &&
    provider &&
    p.quick_login &&
    p.quick_login_sites.includes(provider)
  ) {
    await run(
      provider === "atlas"
        ? js("atlas-login") + "(" + json(p.atlas_auto_submit) + ")"
        : js("quick-login") + "(" + json(provider) + ")",
    );
  }
  if (!url.port && host === "oc.sjtu.edu.cn") {
    const options = {
      ...design,
      design: p.canvas_design,
      site: p.canvas_plus && p.canvas_theme,
      grades: p.canvas_plus && p.canvas_grades,
      dashboard: !!(p.canvas_plus && p.canvas_dashboard && p.campus_consent),
      archive: !!(
        p.canvas_plus &&
        p.canvas_design.file_archive &&
        p.campus_consent
      ),
      background: p.background,
    };
    const styles = raw("canvas/canvas.css") + canvasCss;
    // Keep the mobile layout even when the user prefers Canvas's own colors.
    const layout = `(() => {
      const key = Symbol.for("gesus.canvas.mobile");
      if (window[key]) {
        document.adoptedStyleSheets = document.adoptedStyleSheets.filter(s => s !== window[key]);
        delete window[key];
      }
      if (${!!p.canvas_plus}) {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(${json(siteCss)});
        document.adoptedStyleSheets.push(sheet);
        window[key] = sheet;
      }
    })()`;
    await run(
      `${p.canvas_plus ? fit : ""}; ${layout}; ${js("canvas/canvas")}(${json(options)},${js("canvas/grades")},${js("canvas/dashboard")},${json(styles)},${colors},${json(raw("canvas/site.css"))},${js("canvas/archive")})`,
    );
  } else if (!url.port && booking !== undefined) {
    if (p.booking_plus && booking) {
      const options = {
        ...design,
        minutes: p.booking_duration,
        free: p.booking_only_free,
        stars: p.booking_stars_first,
        background: p.background === "photo" ? "plain" : p.background,
      };
      const styles =
        raw("booking/booking.css") +
        (library ? raw("booking/library.css") : "") +
        "\n@media(max-width:600px){button,select,input{min-height:36px}input,select{font-size:16px}.workspace{max-width:100vw}}";
      await run(
        `${fit};${js("booking/preload")}(${json(p.theme)},${design.en});${js("booking/booking")}(${json(options)},${js(library ? "booking/library" : "booking/page")},${colors},${json(styles)},${json(raw(library ? "booking/library-site.css" : "booking/site.css"))})`,
      );
    } else
      await run(
        "window[Symbol.for('gesus.booking.preload')]?.stop?.();window[Symbol.for('gesus.booking')]?.stop?.()",
      );
  } else if (project) {
    await run(
      p.project_plus
        ? `${fit};${js("project")}(${json(design)},${colors},${json(raw("project.css") + "\n@media(max-width:600px){button{min-height:40px}input,select{font-size:16px}}")},${json(raw("project-site.css"))})`
        : "window[Symbol.for('gesus.project')]?.stop?.()",
    );
  }
  const r = p.web_reader,
    override = r.sites[host];
  const mode = override || r.mode === "always" ? "dark" : p.theme;
  if (
    host !== "oc.sjtu.edu.cn" &&
    !(project && p.project_plus) &&
    !url.pathname.toLowerCase().endsWith(".pdf") &&
    mode !== "light" &&
    override !== false &&
    r.mode !== "off"
  ) {
    const options = {
      mode,
      accent: p.accent_color,
      style: p.appearance_style,
      brightness: r.brightness,
      contrast: r.contrast,
      sepia: r.sepia,
      skipDark: r.skip_dark && !override,
    };
    await run(
      `${js("reader")}(${json(options)},${colors},${await asset("reader")})`,
    );
  } else if (!initial)
    await run("window[Symbol.for('gesus.reader')]?.stop?.()");
  if (p.media_tools) await run(raw("media/detect.js"));
  else if (!initial)
    await run("window.dispatchEvent(new Event('gesus:stop-media'))");
  if (initial)
    for (const plugin of userScripts(url.origin))
      await run(
        `if(location.origin===${json(plugin.origin)}){ (function(){\n${plugin.source}\n})(); }`,
      );
}

// evaluateJavascript returns only synchronous results. Resolve the desktop
// controller's promise in the page, then read its JSON value, never its code.
export async function media(tab: Tab, p: any) {
  if (
    p.tab_id !== tab.id ||
    p.revision !== tab.revision ||
    !tab.url.startsWith("https://")
  )
    throw Error("stale");
  if (p.action === "download")
    return request("download", { id: tab.id, url: p.url });
  const key = json(crypto.randomUUID());
  const options = json({ action: p.action, id: p.id, value: p.value });
  const remux =
    ["save", "hls"].includes(p.action) &&
    ["mp4", "mkv", "m4a"].includes(p.value?.format)
      ? "," + (await asset("remux"))
      : "";
  const call =
    p.action === "scan"
      ? `${js("media/media")}(${options},${js("media/frames")},${js("media/hls")},${js("media/download")},${js("media/bilibili")})`
      : `window[Symbol.for('gesus.media')](${options}${remux})`;
  await script(
    tab,
    `Promise.resolve(${call}).then(v=>window[${key}]=v,()=>window[${key}]={error:"player"});void 0`,
  );
  for (let i = 0; i < 25; i++) {
    const result = await script(
      tab,
      `(()=>{const v=window[${key}];delete window[${key}];return v})()`,
    );
    if (result) return { result };
    await new Promise((resolve) => setTimeout(resolve, 80));
  }
  throw Error("stale");
}
