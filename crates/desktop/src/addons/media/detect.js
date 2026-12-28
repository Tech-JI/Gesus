(function detectMedia() {
  if (window !== top || !/^https?:$/.test(location.protocol)) return;
  const key = Symbol.for("gesus.resources");
  if (window[key]) return;
  const items = new Map();
  const bilibili = location.hostname === "www.bilibili.com";
  const observer = new PerformanceObserver((list) => {
    for (const row of list.getEntries()) {
      const type = row.contentType || "";
      const path = row.name.split(/[?#]/, 1)[0];
      const track = bilibili && /\.m4s$/i.test(path);
      if (
        !track &&
        !/^(?:audio|video)\/|mpegurl|dash\+xml/i.test(type) &&
        !/\.(?:m3u8|mpd|mp4|mov|webm|mkv|m4v|mp3|flac|ogg|wav|m4a|aac)$/i.test(
          path,
        )
      )
        continue;
      if (
        row.name.length > 16384 ||
        (!track && /\.(?:m4s|ts)$/i.test(path)) ||
        /^video\/mp2t$/i.test(type)
      )
        continue;
      items.set(row.name, type);
      if (items.size > 80) items.delete(items.keys().next().value);
    }
  });
  observer.observe({ type: "resource", buffered: true });
  window[key] = items;
  window.addEventListener(
    "gesus:stop-media",
    () => {
      observer.disconnect();
      items.clear();
      delete window[key];
    },
    { once: true },
  );
})();
