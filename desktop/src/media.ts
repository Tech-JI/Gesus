import { api } from "./native";
import { tr } from "./addons";
import { icon, escapeHTML as esc } from "./icons";
import type { BrowserState, Tab } from "./types";
import "./media.css";

interface Player {
  id: string;
  video: boolean;
  label: string;
  width?: number;
  height?: number;
  paused: boolean;
  rate: number;
  duration: number;
  protected: boolean;
  choices?: Choice[];
}
interface Choice {
  id: string;
  type: string;
  source?: string;
  height?: number;
  codec?: string;
}
interface Source {
  id: string;
  url: string;
  type: string;
}
interface Job {
  state: string;
  kind: string;
  stage?: string;
  done: number;
  total: number;
  error?: string;
}
interface Scan {
  players: Player[];
  streams: Source[];
  job: Job | null;
}
function readScan(data: Scan): Scan {
  if (!Array.isArray(data.players) || !Array.isArray(data.streams))
    throw Error("stale");
  const validId = (id: string) =>
    typeof id === "string" && /^\d{1,16}$/.test(id);
  const players = data.players
    .slice(0, 24)
    .filter(
      (p) =>
        p &&
        validId(p.id) &&
        Number.isFinite(p.rate) &&
        Number.isFinite(p.duration) &&
        p.duration >= 0,
    );
  for (const p of players)
    p.choices = Array.isArray(p.choices)
      ? p.choices
          .slice(0, 80)
          .filter(
            (c) =>
              c &&
              validId(c.id) &&
              typeof c.type === "string" &&
              c.type.length <= 10 &&
              (c.codec == null ||
                (typeof c.codec === "string" && c.codec.length <= 8)) &&
              (c.height == null || Number.isFinite(c.height)),
          )
      : [];
  const streams = data.streams.slice(0, 80).filter((source) => {
    if (
      !source ||
      !validId(source.id) ||
      typeof source.url !== "string" ||
      source.url.length > 16384 ||
      !URL.canParse(source.url) ||
      typeof source.type !== "string" ||
      source.type.length > 10
    )
      return false;
    const url = new URL(source.url);
    return /^https?:$/.test(url.protocol) && !url.username && !url.password;
  });
  return { players, streams, job: data.job };
}
const glyph = (name: string, label: string, attr: string) =>
  `<button class="iconbutton" title="${label}" aria-label="${label}" ${attr}>${icon(name)}</button>`;
function message(code: string) {
  const messages: Record<string, string> = {
    busy: tr("已有导出任务在进行。", "An export is already running."),
    cors: tr(
      "页面不允许读取跨域视频画面。",
      "Cross-origin frame access is blocked.",
    ),
    protected: tr(
      "无法导出加密或受保护的媒体。",
      "Protected media cannot be exported.",
    ),
    range: tr(
      "检查起止时间和间隔，最多可导出 600 张。",
      "Check times and interval. Maximum 600 frames.",
    ),
    size: tr(
      "超过导出大小限制，请缩短范围。",
      "Export too large. Try a shorter range.",
    ),
    downloadSize: tr(
      "文件超过 512 MiB。请尝试较低清晰度，有直链时也可直接下载。",
      "Over 512 MiB. Try a lower quality or a direct link if available.",
    ),
    format: tr(
      "无法封装为此格式，请选择其他格式。",
      "Cannot package this stream in the selected format.",
    ),
    noaudio: tr("未找到可保存的音轨。", "No audio track found."),
    threads: tr("下载线程数应为 1 到 8。", "Choose 1 to 8 download threads."),
    live: tr("暂不支持保存直播。", "Live streams cannot be saved."),
    unsupported: tr(
      "只支持音画合一的普通 HLS 点播。",
      "Only standard, muxed HLS video on demand is supported.",
    ),
    unseekable: tr(
      "无法跳转到该时间，请先播放或缩短范围。",
      "Cannot seek. Start playback or shorten the range.",
    ),
    player: tr("播放器拒绝操作。", "Player rejected the action."),
    network: tr(
      "媒体读取失败，请检查登录状态和站点权限。",
      "Media unavailable. Check sign-in and site permissions.",
    ),
    stale: tr(
      "页面或播放器已变化，请重新检测。",
      "Page or player changed. Scan again.",
    ),
    rate: tr(
      "请输入 0.25 到 16 之间的倍速。",
      "Enter a speed between 0.25 and 16.",
    ),
  };
  return Object.hasOwn(messages, code)
    ? messages[code]
    : tr(
        "操作未完成，请重新检测或刷新网页。",
        "Action failed. Scan again or reload the page.",
      );
}

export function mountMedia(app: HTMLElement, state: BrowserState, tab: Tab) {
  const $ = <T extends HTMLElement = HTMLElement>(s: string) =>
    app.querySelector<T>(s)!;
  const web = tab && /^https?:\/\//.test(tab.url);
  const active =
    web && state.native && !state.private && state.prefs.media_tools;
  const host = web ? new URL(tab.url).hostname : "Gesus";
  const refresh = tr("重新检测", "Scan again");
  const title = tr("媒体工具", "Media tools");
  app.innerHTML = `<div class="media">
    <header>${glyph("back", tr("返回扩展列表", "Back to extensions"), "data-cmd=extension-list")}<span>${icon("media")}</span><div><h2>${title}</h2><small>${esc(host)}</small></div>
    ${active ? glyph("reload", refresh, "data-media=scan") : ""}
    ${glyph("settings", tr("管理内置扩展", "Manage built-ins"), "data-cmd=addons")}
    ${glyph("close", tr("关闭", "Close"), "data-cmd=close")}</header>
    <div id="media-body"></div>
    <div id="media-download"></div>
    <div id="media-job" hidden><div><span></span><button data-media="cancel" class="textbutton">${tr("取消", "Cancel")}</button></div><progress></progress><small>${tr("完成前请保持网页打开。", "Keep this page open until the export finishes.")}</small></div>
    <p id="media-status" role="status"></p>
    <div id="media-frames"></div>
    <div id="media-sources"></div>
    </div>`;
  const status = (text: string) => ($("#media-status").textContent = text);
  if (!active) {
    status(
      tr(
        "在桌面版网页上打开媒体工具。",
        "Open media tools on a web page in the desktop app.",
      ),
    );
    return;
  }
  let data: Scan,
    player: Player | undefined,
    timer = 0,
    running = false;
  const input = (field: string) =>
    $<HTMLInputElement>('[name="' + field + '"]');
  const select = (field: string) =>
    $<HTMLSelectElement>('[name="' + field + '"]');
  let threads = 4,
    format = "original";
  async function call(
    action: string,
    id?: string,
    value?: unknown,
    url?: string,
  ) {
    const answer = await api("ui.media", {
      action,
      id,
      value,
      url,
      tab_id: tab.id,
      revision: tab.revision,
    });
    if (action === "download") return answer;
    if (
      !answer.result ||
      answer.result.error ||
      answer.result.type === "undefined"
    )
      throw Error(answer.result?.error || "stale");
    return answer.result;
  }
  function showJob(job: Job | null) {
    const area = $("#media-job");
    clearTimeout(timer);
    running = job?.state === "running";
    area.hidden = !running;
    for (const button of app.querySelectorAll<
      HTMLButtonElement | HTMLSelectElement
    >(
      "[data-media=hls],[data-media=scan],#choose-player,#media-download select",
    ))
      button.disabled = running;
    if (select("source"))
      $<HTMLButtonElement>('[data-media="save"]').disabled =
        running || !select("source").value;
    for (const field of app.querySelectorAll<
      HTMLInputElement | HTMLButtonElement | HTMLSelectElement
    >("#media-player input,#media-player button,#frames-form input"))
      field.disabled = running && job?.kind === "frames";
    if ($("#frames-form")) estimate();
    if (!job) return;
    if (running) {
      const progress = $<HTMLProgressElement>("#media-job progress");
      const label =
        job.kind === "frames"
          ? tr("正在抽帧", "Capturing")
          : job.stage === "mux"
            ? tr("正在封装", "Packaging")
            : job.stage === "audio"
              ? tr("正在下载音频", "Downloading audio")
              : job.kind === "hls"
                ? tr("正在下载分片", "Downloading segments")
                : tr("正在下载", "Downloading");
      const amount = (n: number) =>
        job.stage ? (n / 1048576).toFixed(1) + " MiB" : String(n);
      $("#media-job span").textContent =
        label +
        (job.total
          ? ` · ${amount(job.done)} / ${amount(job.total)}`
          : job.done
            ? " · " + amount(job.done)
            : "…");
      progress.max = Math.max(1, job.total);
      if (job.total) progress.value = job.done;
      else progress.removeAttribute("value");
      timer = window.setTimeout(() => void perform("status"), 450);
    } else if (job.state === "done")
      status(tr("导出已交给下载管理器。", "Export sent to Downloads."));
    else if (job.state === "cancelled")
      status(tr("导出已取消。", "Export cancelled."));
    else if (job.state === "failed")
      status(
        message(
          job.error === "size" && job.kind !== "frames"
            ? "downloadSize"
            : job.error || "network",
        ),
      );
  }
  function range() {
    return {
      start: input("start").valueAsNumber,
      end: input("end").valueAsNumber,
      interval: input("interval").valueAsNumber,
    };
  }
  function estimate() {
    const { start, end, interval } = range();
    const count = Math.ceil((end - start) / interval - 1e-9);
    const valid =
      player &&
      start >= 0 &&
      interval >= 0.25 &&
      count > 0 &&
      count <= 600 &&
      end <= player.duration + 0.001;
    $("#frames-count").textContent = valid
      ? tr(`${count} 张 JPEG`, `${count} JPEGs`)
      : message("range");
    $<HTMLButtonElement>("#frames-submit").disabled = !valid || running;
  }
  function drawDownload() {
    const section = $("#media-download");
    const choices = player?.choices || [];
    const files = data.streams.filter(
      (s) =>
        /^(HLS|MP4|WEBM|MOV|MKV|M4V|OGV|AVI)$/.test(s.type) &&
        !choices.some((c) => c.source === s.id),
    );
    section.innerHTML = "";
    $("#media-sources").hidden = !data.streams.length;
    if (
      (player && (!player.video || player.protected)) ||
      (!choices.length && !files.length && !player?.video)
    )
      return;
    const title =
      !choices.length && files.length
        ? tr("下载网页视频", "Download from page")
        : tr("下载原视频", "Download video");
    if (!choices.length && !files.length) {
      section.innerHTML = `<h3>${icon("download")}${title}</h3><small>${tr(
        "未找到完整视频。播放几秒后重新检测，部分分片或受限视频无法保存。",
        "No complete video found. Play for a few seconds and scan again. Some streams cannot be saved.",
      )}</small>`;
      return;
    }
    const options = choices.map((c, i) => {
      const height = c.height || (i === 0 && player?.height);
      const quality = height
        ? height + "p"
        : tr("视频", "Video") + " " + (i + 1);
      const codec = c.codec
        ?.replace(/^avc[13]$/i, "H.264")
        .replace(/^(?:hvc1|hev1)$/i, "H.265")
        .replace(/^av01$/i, "AV1");
      const label =
        c.type === "DASH"
          ? [quality, codec].filter(Boolean).join(" · ")
          : [
              i === 0 ? tr("当前", "Current") : "#" + (i + 1),
              c.type,
              height && quality,
            ]
              .filter(Boolean)
              .join(" · ");
      return `<option value="${c.id}" data-type="${esc(c.type)}">${esc(label)}</option>`;
    });
    if (files.length) {
      if (!choices.length && player)
        options.push(
          `<option value="" disabled selected>${tr("选择网页资源", "Select source")}</option>`,
        );
      const other = files.map((s) => {
        const url = new URL(s.url);
        return `<option value="${s.id}" data-type="${esc(s.type)}">${esc(s.type)} · ${esc(url.pathname.split("/").pop() || url.hostname)}</option>`;
      });
      options.push(
        `<optgroup label="${tr("网页资源", "Page sources")}">${other.join("")}</optgroup>`,
      );
    }
    section.innerHTML = `<h3>${icon("download")}${title}<small id="download-mode"></small></h3>
      <div class="frame-fields download-fields">
      <label>${tr("视频源", "Source")}<select name="source">${options.join("")}</select></label>
      <label>${tr("保存格式", "Format")}<select name="format"></select></label>
      <label>${tr("线程数", "Threads")}<select name="threads">${Array.from({ length: 8 }, (_, i) => `<option${threads === i + 1 ? " selected" : ""}>${i + 1}</option>`).join("")}</select></label>
      </div>
      <div class="frame-footer"><small>${tr("支持分段时并发下载，限 512 MiB。", "Parallel when supported. Up to 512 MiB.")}</small>
      <button class="filled" data-media="save"></button></div>`;
    updateFormat();
  }
  function updateFormat() {
    const type = select("source").selectedOptions[0].dataset.type;
    const dash = type === "DASH";
    const formats = select("format");
    formats.innerHTML = `${dash ? "" : `<option value="original">${tr("原格式", "Original")}</option>`}
      <option value="mp4">MP4</option><option value="mkv">MKV</option>
      <option value="m4a">${tr("M4A 音频", "M4A audio")}</option>`;
    formats.value = dash && format === "original" ? "mp4" : format;
    const audio = formats.value === "m4a";
    $("#download-mode").textContent = !type
      ? tr("未匹配当前播放器", "No player match")
      : audio
        ? tr("仅提取音轨", "Audio only")
        : dash
          ? tr("音画合并 · 不转码", "Join tracks · No re-encoding")
          : type === "HLS"
            ? tr("合并分片 · 不转码", "Join segments · No re-encoding")
            : tr("保留原画质", "Original quality");
    const save = $<HTMLButtonElement>('[data-media="save"]');
    save.disabled = running || !type;
    save.textContent = audio
      ? tr("下载音频", "Save audio")
      : tr("下载视频", "Save video");
  }
  function drawPlayer() {
    drawDownload();
    $("#media-frames").innerHTML = "";
    if (!player) return;
    const p = player;
    const play = p.paused ? tr("播放", "Play") : tr("暂停", "Pause");
    const rate = tr("播放倍速", "Playback speed");
    const field = (name: string, label: string, value: number, min = 0) =>
      `<label>${label}<input type="number" step="any" min="${min}" name="${name}" value="${value}" required></label>`;
    $("#media-player").innerHTML = `<div class="speeds">
      ${glyph(p.paused ? "play" : "pause", play, 'data-media="playback"')}
      ${[1, 1.5, 2, 3, 4, 8, 16].map((v) => `<button data-rate="${v}" aria-pressed="${v === p.rate}">${v}×</button>`).join("")}
    </div><div class="speed-control"><label for="rate-slider">${rate}</label><input id="rate-slider" type="range" min=".25" max="16" step=".25" value="${Number(p.rate)}">
    <input type="number" aria-label="${tr("自定义倍速", "Custom speed")}" min=".25" max="16" step="any" name="speed" value="${Number(p.rate)}">×</div>`;
    $("#media-frames").innerHTML =
      p.video && p.duration && !p.protected
        ? `<form id="frames-form">
      <h3>${icon("camera")}${tr("定时抽帧", "Frame capture")}<small>${tr("单位为秒", "Seconds")}</small></h3>
      <div class="frame-fields">${field("start", tr("开始", "From"), 0)}${field("end", tr("结束", "Until"), Number(p.duration.toFixed(3)))}${field("interval", tr("每隔", "Every"), Math.max(1, Math.ceil(p.duration / 120)), 0.25)}</div>
      <div class="frame-footer"><small id="frames-count"></small><button id="frames-submit" class="filled">${icon("download")}${tr("导出 ZIP", "Save ZIP")}</button></div>
      <small>${tr("抽帧时会暂时跳转视频，结束后恢复进度。", "Capture temporarily seeks the video, then restores playback.")}</small>
    </form>`
        : p.video
          ? `<p>${message(p.protected ? "protected" : "unseekable")}</p>`
          : "";
    if ($("#frames-form")) estimate();
  }
  function draw() {
    const body = $("#media-body");
    player =
      data.players.find((p) => p.id === player?.id) ??
      data.players.find((p) => !p.paused) ??
      data.players[0];
    body.innerHTML = !player
      ? `<div class="media-empty">${icon("media")}<b>${tr("未检测到播放器", "No player found")}</b>
    <small>${tr("播放网页上的视频或音频，再点右上角重新检测。", "Start playback on the page, then scan again.")}</small></div>`
      : `<select id="choose-player" aria-label="${tr("选择播放器", "Select player")}">${data.players
          .map(
            (p, i) =>
              `<option value="${esc(p.id)}" ${p === player ? "selected" : ""}>${esc(p.label || (p.video ? tr("视频", "Video") : tr("音频", "Audio")) + " " + (i + 1))} ${p.width ? `· ${esc(p.width)} × ${esc(p.height)}` : ""} ${p.duration ? `· ${Math.round(p.duration)} s` : ""}</option>`,
          )
          .join("")}</select><div id="media-player"></div>`;
    drawPlayer();
    const rows = data.streams
      .map((source, i) => {
        const url = new URL(source.url);
        const hls = source.type === "HLS",
          dash = source.type === "DASH";
        const caption = hls
          ? tr("合并下载", "Merge")
          : dash
            ? tr("保存清单", "Manifest")
            : tr("直链下载", "Direct");
        return `<div class="media-source">
        <b>${esc(source.type)}</b><div><span>${esc(url.pathname.split("/").pop() || url.hostname)}</span><small>${esc(url.host)}</small></div>
        ${glyph("copy", tr("复制完整链接", "Copy full URL"), `data-media="copy" data-source="${i}"`)}
        <button class="textbutton" data-media="${hls ? "hls" : "download"}" data-source="${i}">${caption}</button></div>`;
      })
      .join("");
    const search = tr(
      "按文件名、类型或域名筛选",
      "Filter by file, format or host",
    );
    const filter =
      data.streams.length > 4
        ? `<input type="search" id="source-filter" aria-label="${search}" placeholder="${search}"><small id="no-media-match" hidden>${tr("没有匹配的资源", "No matching sources")}</small>`
        : "";
    $("#media-sources").innerHTML =
      `<h3>${tr("媒体资源", "Media sources")}<small>${data.streams.length}</small></h3>${filter}${rows}
    ${data.streams.some((s) => s.type === "HLS") ? `<small>${tr("合并支持 512 MiB 以内未加密的 HLS 点播。", "Merge supports unencrypted HLS VOD up to 512 MiB.")}</small>` : ""}`;
    showJob(data.job);
  }
  async function perform(action: string, index?: number, rate?: number) {
    try {
      if (action !== "status") status("");
      if (action === "scan") {
        status(tr("正在检测…", "Scanning…"));
        data = readScan(await call("scan"));
        status("");
        draw();
      } else if (action === "status" || action === "cancel") {
        showJob((await call(action)).job);
      } else if (action === "save") {
        const value = { threads, format: select("format").value };
        showJob((await call("save", select("source").value, value)).job);
      } else if (index != null) {
        const source = data.streams[index];
        if (action === "copy") {
          await navigator.clipboard.writeText(source.url);
          status(
            tr(
              "已复制完整链接。请勿分享带登录参数的地址。",
              "URL copied. Keep links with sign-in parameters private.",
            ),
          );
        } else if (action === "download") {
          await call("download", source.id, null, source.url);
          status(
            tr(
              "已请求下载，可在下载列表查看。",
              "Requested. Check Downloads for progress.",
            ),
          );
        } else if (action === "hls")
          showJob((await call("hls", source.id, { threads, format })).job);
      } else if (player) {
        const p = player;
        if (action === "frames")
          showJob((await call("frames", p.id, range())).job);
        if (action === "rate") {
          if (!rate || rate < 0.25 || rate > 16) throw Error("rate");
          const next = await call("rate", p.id, rate);
          p.rate = next.rate;
          if (p !== player) return;
          input("speed").value = String(p.rate);
          $<HTMLInputElement>("#rate-slider").value = String(p.rate);
          for (const b of app.querySelectorAll<HTMLElement>("[data-rate]"))
            b.setAttribute(
              "aria-pressed",
              String(Number(b.dataset.rate) === p.rate),
            );
        }
        if (action === "playback") {
          p.paused = (await call(p.paused ? "play" : "pause", p.id)).paused;
          const b = $('[data-media="playback"]');
          b.innerHTML = icon(p.paused ? "play" : "pause");
          b.title = p.paused ? tr("播放", "Play") : tr("暂停", "Pause");
          b.setAttribute("aria-label", b.title);
        }
      }
    } catch (e) {
      if (action === "status") showJob(null);
      status(message(e instanceof Error ? e.message : ""));
    }
  }
  app.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("button");
    if (b?.dataset.media)
      void perform(
        b.dataset.media,
        b.dataset.source === undefined ? undefined : Number(b.dataset.source),
      );
    if (b?.dataset.rate)
      void perform("rate", undefined, Number(b.dataset.rate));
  });
  app.addEventListener("input", (e) => {
    const field = e.target as HTMLInputElement;
    if (field.id === "source-filter") {
      const query = field.value.trim().toLowerCase();
      let count = 0;
      app
        .querySelectorAll<HTMLElement>(".media-source")
        .forEach((row, index) => {
          const { type, url } = data.streams[index];
          const { host, pathname } = new URL(url);
          row.hidden = !(type + " " + host + " " + pathname)
            .toLowerCase()
            .includes(query);
          if (!row.hidden) count++;
        });
      $("#no-media-match").hidden = count > 0;
      $("#media-sources h3 small").textContent = query
        ? count + " / " + data.streams.length
        : String(count);
    }
    if (field.closest("#frames-form")) estimate();
    if (field.id === "rate-slider") input("speed").value = field.value;
  });
  app.addEventListener("change", (e) => {
    const field = e.target as HTMLInputElement;
    if (field.name === "threads") threads = Number(field.value);
    if (field.name === "format") format = field.value;
    if (field.name === "format" || field.name === "source") updateFormat();
    if (field.id === "choose-player") {
      player = data.players.find((p) => p.id === field.value);
      drawPlayer();
    }
    if (field.id === "rate-slider" || field.name === "speed")
      void perform("rate", undefined, field.valueAsNumber);
  });
  app.addEventListener("submit", (e) => {
    e.preventDefault();
    if ((e.target as HTMLElement).id === "frames-form") void perform("frames");
  });
  void perform("scan");
}
