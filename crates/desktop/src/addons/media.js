function media(options, exportFrames, downloadHls) {
  const key = Symbol.for("gesus.media");
  if (window[key]) return window[key](options);
  const ids = new WeakMap();
  let players = new Map(),
    streams = new Map(),
    serial = 0;
  let job = null,
    cancel;
  const status = () => ({ job });
  function scan() {
    players = new Map();
    streams = new Map();
    const found = [],
      urls = new Map(),
      blocked = new Set();
    function add(raw, mime = "") {
      if (typeof raw !== "string" || !raw || raw.length > 16384) return;
      let url;
      try {
        url = new URL(raw);
      } catch {
        return;
      }
      if (
        !/^https?:$/.test(url.protocol) ||
        url.username ||
        url.password ||
        blocked.has(url.href)
      )
        return;
      const ext = /\.([A-Za-z0-9]{2,5})$/
        .exec(url.pathname)?.[1]
        ?.toLowerCase();
      if (["ts", "m4s"].includes(ext) || /^video\/mp2t/i.test(mime)) return;
      const type =
        ext === "m3u8" || /mpegurl/i.test(mime)
          ? "HLS"
          : ext === "mpd" || /dash\+xml/i.test(mime)
            ? "DASH"
            : (ext || mime.split("/")[1] || "media").slice(0, 10).toUpperCase();
      const existing = urls.get(url.href);
      if (existing) {
        if (type === "HLS" || type === "DASH" || existing.type === "MEDIA")
          existing.type = type;
        return;
      }
      if (streams.size >= 80) return;
      const id = String(++serial);
      const row = { id, url: url.href, type };
      urls.set(url.href, row);
      streams.set(id, row);
    }
    // MediaSource players may have no downloadable URL.
    let roots = 0;
    function inspect(root) {
      if (++roots > 48) return;
      for (const v of root.querySelectorAll("video,audio")) {
        if (players.size >= 24) break;
        if (!ids.has(v)) ids.set(v, String(++serial));
        const id = ids.get(v);
        players.set(id, v);
        const protectedMedia = !!v.mediaKeys || !!v.srcObject;
        found.push({
          id,
          video: v.localName === "video",
          label: (v.title || v.getAttribute("aria-label") || "").slice(0, 100),
          width: v.videoWidth,
          height: v.videoHeight,
          paused: v.paused,
          rate: v.playbackRate,
          duration: Number.isFinite(v.duration) ? v.duration : 0,
          protected: protectedMedia,
        });
        if (protectedMedia) {
          for (const url of [
            v.currentSrc,
            v.src,
            ...Array.from(v.querySelectorAll("source[src]"), (s) => s.src),
          ]) {
            blocked.add(url);
            streams.delete(urls.get(url)?.id);
          }
        } else {
          add(v.currentSrc || v.src);
          for (const s of v.querySelectorAll("source[src]")) add(s.src, s.type);
        }
      }
      for (const frame of root.querySelectorAll("iframe")) {
        if (frame.contentDocument) inspect(frame.contentDocument);
      }
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
      for (let n = 0; n < 10000 && walker.nextNode(); n++) {
        if (walker.currentNode.shadowRoot)
          inspect(walker.currentNode.shadowRoot);
      }
      if (root.defaultView) {
        for (const row of root.defaultView.performance.getEntriesByType(
          "resource",
        )) {
          if (
            /^(?:audio|video)\/|mpegurl|dash\+xml/i.test(row.contentType) ||
            /\.(?:m3u8|mpd|mp4|mov|webm|m4v|mp3|flac|ogg|wav|m4a|aac)$/i.test(
              row.name.split(/[?#]/, 1)[0],
            )
          )
            add(row.name, row.contentType);
        }
      }
    }
    inspect(document);
    for (const [url, mime] of window[Symbol.for("gesus.resources")] || [])
      add(url, mime);
    return { players: found, streams: [...streams.values()], job };
  }
  function save(blob, suffix) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download =
      (document.title
        .replace(/[\\/:*?"<>|\x00-\x1f]/g, "_")
        .trim()
        .slice(0, 75) || "Gesus") + suffix;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }
  function start(kind, run) {
    if (job?.state === "running") return { error: "busy" };
    cancel = new AbortController();
    const { signal } = cancel;
    job = { kind, state: "running", done: 0, total: 0 };
    const update = (done, total) => Object.assign(job, { done, total });
    run({ signal, save, update })
      .then(() => (job.state = "done"))
      .catch((error) => {
        job.state = signal.aborted ? "cancelled" : "failed";
        job.error = error.name === "SecurityError" ? "cors" : error.message;
      });
    return status();
  }
  async function control({ action, id, value }) {
    if (action === "scan") return scan();
    if (action === "status") return status();
    if (action === "cancel") {
      cancel?.abort();
      return status();
    }
    if (action === "hls") {
      const item = streams.get(id);
      if (item?.type !== "HLS") return { error: "stale" };
      return start("hls", (tools) => downloadHls(item.url, tools));
    }
    const player = players.get(id);
    if (!player?.isConnected) return { error: "stale" };
    if (job?.kind === "frames" && job.state === "running")
      return { error: "busy" };
    try {
      if (action === "rate") {
        if (!Number.isFinite(value) || value < 0.25 || value > 16)
          return { error: "rate" };
        player.playbackRate = value;
        player.defaultPlaybackRate = value;
        return { rate: player.playbackRate };
      }
      if (action === "pause") {
        player.pause();
        return { paused: true };
      }
      if (action === "play") {
        await player.play();
        return { paused: player.paused };
      }
      if (action === "frames") {
        if (player.mediaKeys || player.srcObject) return { error: "protected" };
        return start("frames", (tools) => exportFrames(player, value, tools));
      }
    } catch {
      return { error: "player" };
    }
    return { error: "invalid" };
  }
  window[key] = control;
  window.addEventListener(
    "gesus:stop-media",
    () => {
      cancel?.abort();
      players.clear();
      streams.clear();
      delete window[key];
    },
    { once: true },
  );
  return control(options);
}
