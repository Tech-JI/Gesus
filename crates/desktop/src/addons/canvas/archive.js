// Everything lives in this page. Only the final Blob reaches the download manager.
function canvasArchive({ signal, say, icon, styles }) {
  const limit = 512 * 1024 * 1024;
  const tooLarge = say(
    "超出单包上限（512 MiB 或 10000 项），请分文件夹下载。",
    "Over 512 MiB or 10,000 entries. Try smaller folders.",
  );
  const unavailable = say(
    "无法读取，请检查权限及登录状态。",
    "Unavailable. Check access and sign-in.",
  );
  const invalid = say(
    "目录或文件数据不完整。",
    "Incomplete folder or file data.",
  );
  function clean(value) {
    const name = Array.from(
      String(value ?? "")
        .normalize("NFC")
        .replace(/[\\/:*?"<>|\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g, "_")
        .trim(),
    )
      .slice(0, 80)
      .join("")
      .replace(/[. ]+$/, "");
    return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name)
      ? "_" + name
      : name || "_";
  }
  function unique(raw, used) {
    const base = clean(raw);
    let name = base;
    const dot = base.lastIndexOf(".") > 0 ? base.lastIndexOf(".") : base.length;
    for (let i = 2; used.has(name.toLowerCase()); i++)
      name = base.slice(0, dot) + " (" + i + ")" + base.slice(dot);
    used.add(name.toLowerCase());
    return name;
  }
  function folder(url) {
    if (url.origin !== location.origin || url.username || url.password) return;
    const match = url.pathname.match(
      /^\/courses\/(\d+)\/files(?:\/folder(?:\/(.+?))?)?\/?$/,
    );
    if (!match) return;
    try {
      const parts = decodeURIComponent(match[2] || "")
        .split("/")
        .filter(Boolean);
      if (parts.some((p) => p === "." || p === "..")) return;
      return { course: match[1], parts };
    } catch {}
  }
  // ZIP32 STORE: Canvas content is often already compressed. Build the
  // directory separately and retain immutable Blobs, not a second byte copy.
  function writer() {
    const table = Uint32Array.from({ length: 256 }, (_, n) => {
      for (let i = 0; i < 8; i++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
      return n;
    });
    const data = [],
      directory = [];
    let offset = 0,
      count = 0;
    function header(...fields) {
      const bytes = new Uint8Array(
        fields.reduce((sum, x) => sum + (Array.isArray(x) ? 4 : 2), 0),
      );
      const view = new DataView(bytes.buffer);
      let pos = 0;
      for (const x of fields)
        if (Array.isArray(x)) {
          view.setUint32(pos, x[0], true);
          pos += 4;
        } else {
          view.setUint16(pos, x, true);
          pos += 2;
        }
      return bytes;
    }
    return {
      update(crc, bytes) {
        for (let i = 0; i < bytes.length; i++)
          crc = table[(crc ^ bytes[i]) & 255] ^ (crc >>> 8);
        return crc;
      },
      add(path, bytes, crc = -1) {
        const name = new TextEncoder().encode(path);
        const size = bytes?.size || 0;
        const common = [
          20,
          0x800,
          0,
          0,
          33,
          [~crc],
          [size],
          [size],
          name.length,
          0,
        ];
        const local = header([0x04034b50], ...common);
        data.push(local, name);
        if (bytes) data.push(bytes);
        directory.push(
          header(
            [0x02014b50],
            20,
            ...common,
            0,
            0,
            0,
            [bytes ? 0 : 16],
            [offset],
          ),
          name,
        );
        offset += local.length + name.length + size;
        count++;
      },
      finish() {
        const central = new Blob(directory);
        return new Blob(
          [
            ...data,
            central,
            header(
              [0x06054b50],
              0,
              0,
              count,
              count,
              [central.size],
              [offset],
              0,
            ),
          ],
          { type: "application/zip" },
        );
      },
    };
  }
  function host(id) {
    const section = document.createElement("section");
    section.id = id;
    const root = section.attachShadow({ mode: "open" });
    root.adoptedStyleSheets = [styles];
    const el = document.createElement("div");
    el.className = "canvas pack";
    root.append(el);
    signal.addEventListener("abort", () => section.remove(), { once: true });
    return { section, el };
  }
  const toolbar = host("gesus-archive"),
    popup = host("gesus-pack");
  const courseLabel = say("打包课程文件", "Download course ZIP");
  const folderLabel = say("打包此文件夹", "Download folder ZIP");
  let job;
  function button(parent, title, action) {
    const node = document.createElement("button");
    if (!job) node.innerHTML = icon("download");
    node.append(title);
    node.onclick = (event) => {
      if (event.isTrusted) action();
    };
    parent.append(node);
    return node;
  }
  function show() {
    popup.el.replaceChildren();
    popup.section.removeAttribute("style");
    popup.section.toggleAttribute("data-job", !!job);
    document.body.append(popup.section);
  }
  function setBusy() {
    for (const button of toolbar.el.querySelectorAll("button"))
      button.disabled = !!job;
  }
  let retry;
  function mount() {
    clearTimeout(retry);
    if (signal.aborted) return;
    const target = document.querySelector("#content,main");
    const scope = folder(new URL(location.href));
    toolbar.section.remove();
    if (!scope) return;
    if (!target || !window.ENV?.current_user_id) {
      if (performance.now() < 10000) retry = setTimeout(mount, 250);
      return;
    }
    const format = document.createElement("strong");
    format.textContent = "ZIP";
    toolbar.el.replaceChildren(format);
    button(toolbar.el, courseLabel, () => download({ ...scope, parts: [] }));
    if (scope.parts.length)
      button(toolbar.el, folderLabel, () => download(scope));
    setBusy();
    target.prepend(toolbar.section);
  }
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", mount, {
      once: true,
      signal,
    });
  else mount();
  window.navigation?.addEventListener("navigatesuccess", mount, { signal });
  window.addEventListener("popstate", mount, { signal });
  document.addEventListener(
    "contextmenu",
    (e) => {
      if (job || !e.isTrusted || e.shiftKey || !window.ENV?.current_user_id)
        return;
      const link = e
        .composedPath()
        .find((n) => n instanceof HTMLAnchorElement && n.href);
      if (!link) return;
      const url = new URL(link.href);
      if (
        url.searchParams.has("preview") ||
        url.searchParams.has("download") ||
        url.hash ||
        link.hasAttribute("download")
      )
        return;
      const scope = folder(url);
      if (!scope) return;
      e.preventDefault();
      show();
      if (scope.parts.length) {
        const name = document.createElement("strong");
        name.textContent = scope.parts.at(-1);
        popup.el.append(name);
      }
      const item = button(
        popup.el,
        scope.parts.length ? folderLabel : courseLabel,
        () => download(scope),
      );
      const box = popup.section.getBoundingClientRect();
      popup.section.style.cssText =
        "inset:" +
        Math.max(4, Math.min(innerHeight - box.height - 8, e.clientY)) +
        "px auto auto " +
        Math.max(4, Math.min(innerWidth - box.width - 8, e.clientX)) +
        "px";
      item.focus({ preventScroll: true });
    },
    { capture: true, signal },
  );
  document.addEventListener(
    "pointerdown",
    (e) => {
      if (!job && !e.composedPath().includes(popup.section))
        popup.section.remove();
    },
    { capture: true, signal },
  );
  document.addEventListener(
    "keydown",
    (e) => {
      if (!job && e.key === "Escape") popup.section.remove();
    },
    { signal },
  );
  async function download({ course, parts }) {
    if (job) return;
    job = new AbortController();
    setBusy();
    const stop = AbortSignal.any([signal, job.signal]);
    show();
    const status = document.createElement("div");
    status.setAttribute("role", "status");
    const meter = document.createElement("progress");
    meter.setAttribute("aria-label", say("打包进度", "ZIP progress"));
    popup.el.append(status, meter);
    const cancel = button(popup.el, say("取消", "Cancel"), () => job.abort());
    const user = window.ENV?.current_user_id;
    function check() {
      stop.throwIfAborted();
      if (!user || window.ENV?.current_user_id !== user)
        throw Error(unavailable);
    }
    async function get(url, json = true) {
      check();
      const response = await fetch(url, {
        // Canvas sends the file to SJTU object storage via a presigned
        // redirect. The CEF guard checks each hop before Chromium follows it.
        mode: json ? "same-origin" : "cors",
        headers: json
          ? { Accept: "application/json" }
          : { Accept: "*/*, application/vnd.gesus.canvas-zip;q=0.1" },
        cache: "no-store",
        credentials: "same-origin",
        redirect: json ? "error" : "follow",
        referrerPolicy: "no-referrer",
        signal: AbortSignal.any([
          stop,
          AbortSignal.timeout(json ? 20000 : 120000),
        ]),
      });
      if (!response.ok)
        throw Error(unavailable + " (HTTP " + response.status + ")");
      return response;
    }
    async function list(path) {
      const pages = new Set(),
        items = [];
      let url = new URL(path, location.origin);
      url.searchParams.set("per_page", "100");
      while (url) {
        if (
          url.origin !== location.origin ||
          url.username ||
          url.password ||
          url.pathname !== path ||
          pages.has(url.href)
        )
          throw Error(invalid);
        if (pages.size >= 100) throw Error(tooLarge);
        pages.add(url.href);
        const res = await get(url);
        const rows = JSON.parse((await res.text()).replace(/^while\(1\);/, ""));
        if (!Array.isArray(rows)) throw Error(invalid);
        items.push(...rows);
        const next = res.headers
          .get("link")
          ?.match(/<([^>]+)>;\s*rel="?next\b/i)?.[1];
        url = next ? new URL(next, url) : null;
      }
      return items;
    }
    const id = (row) => {
      if (!/^\d+$/.test(String(row?.id))) throw Error(invalid);
      if (
        row.locked_for_user ||
        row.hidden_for_user ||
        row.permissions?.read === false ||
        row.permissions?.download === false ||
        row.cannot_download
      )
        throw Error(unavailable);
      return String(row.id);
    };
    let current = "";
    try {
      status.textContent = say("读取目录…", "Reading folders…");
      const chain = await list(
        "/api/v1/courses/" +
          course +
          "/folders/by_path" +
          parts.map((p) => "/" + encodeURIComponent(p)).join(""),
      );
      if (chain.length !== parts.length + 1) throw Error(invalid);
      for (const ancestor of chain) id(ancestor);
      const root = chain.at(-1);
      const name = parts.length
        ? clean(root?.name || parts.at(-1))
        : "Canvas-" + course;
      const queue = [{ row: root, path: name + "/" }],
        seen = new Set(),
        files = [];
      const zip = writer();
      let size = 0;
      for (const { row, path } of queue) {
        current = path;
        const key = id(row);
        if (
          seen.has(key) ||
          path.length > 1024 ||
          (row.context_type && row.context_type !== "Course") ||
          (row.context_id != null && String(row.context_id) !== course)
        )
          throw Error(invalid);
        seen.add(key);
        zip.add(path);
        const used = new Set();
        status.textContent =
          say("读取目录", "Reading folders") +
          " · " +
          seen.size +
          " / " +
          queue.length;
        const base = "/api/v1/folders/" + key;
        for (const child of await list(base + "/folders"))
          queue.push({
            row: child,
            path: path + unique(child.name, used) + "/",
          });
        for (const file of await list(base + "/files")) {
          current = path + clean(file.display_name || file.filename);
          id(file);
          if (!file.url) throw Error(unavailable);
          if (file.folder_id != null && String(file.folder_id) !== key)
            throw Error(invalid);
          files.push({
            file,
            path: path + unique(file.display_name || file.filename, used),
          });
          size += Number(file.size) || 0;
        }
        if (size > limit || queue.length + files.length > 10000)
          throw Error(tooLarge);
      }
      meter.max = files.length || 1;
      size = 0;
      for (const [index, { file, path }] of files.entries()) {
        current = path;
        meter.value = index;
        status.textContent =
          index + 1 + " / " + files.length + " · " + path.split("/").at(-1);
        const url = new URL(file.url, location.origin);
        if (
          url.origin !== location.origin ||
          url.username ||
          url.password ||
          ![
            "/files/" + id(file) + "/download",
            "/courses/" + course + "/files/" + id(file) + "/download",
          ].includes(url.pathname)
        )
          throw Error(unavailable);
        const res = await get(url, false);
        const final = new URL(res.url);
        if (
          res.redirected &&
          (final.origin !== "https://s3.jcloud.sjtu.edu.cn" ||
            !/^\/[^/]+\/[^/]+\/attachments\/\d+\/[^/]+$/.test(final.pathname) ||
            !final.searchParams.has("X-Amz-Signature") ||
            res.type !== "cors" ||
            file.size == null)
        )
          throw Error(unavailable);
        if (!res.redirected && final.href !== url.href)
          throw Error(unavailable);
        if (
          res.status !== 200 ||
          !res.body ||
          (/text\/html/i.test(res.headers.get("content-type")) &&
            !res.headers.get("content-disposition"))
        )
          throw Error(unavailable);
        const chunks = [];
        let length = 0,
          crc = -1;
        for await (const chunk of res.body) {
          size += chunk.length;
          if (size > limit) throw Error(tooLarge);
          length += chunk.length;
          crc = zip.update(crc, chunk);
          chunks.push(new Blob([chunk]));
          if (file.size) meter.value = index + Math.min(1, length / file.size);
        }
        if (file.size != null && Number(file.size) !== length)
          throw Error(invalid);
        zip.add(path, new Blob(chunks), crc);
      }
      check();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(zip.finish());
      a.download = name + ".zip";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      status.textContent =
        say("已提交下载", "Download requested") +
        " · " +
        a.download +
        " (" +
        files.length +
        ")";
    } catch (error) {
      const reason = [tooLarge, invalid, unavailable].find((message) =>
        error.message.startsWith(message),
      );
      status.textContent = stop.aborted
        ? say("已取消", "Cancelled")
        : (reason ? error.message : unavailable) + " " + current;
    } finally {
      job = null;
      setBusy();
      meter.remove();
      cancel.textContent = say("关闭", "Close");
      cancel.onclick = () => popup.section.remove();
    }
  }
}
