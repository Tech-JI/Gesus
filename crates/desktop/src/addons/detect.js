(function detectMedia() {
  if (window !== top || !/^https?:$/.test(location.protocol)) return;
  const key = Symbol.for("gesus.resources");
  if (window[key]) return;
  const items = new Map();
  const observer = new PerformanceObserver((list) => {
    for (const row of list.getEntries()) {
      const type = row.contentType || "";
      if (
        !/^(?:audio|video)\/|mpegurl|dash\+xml/i.test(type) &&
        !/\.(?:m3u8|mpd|mp4|mov|webm|m4v|mp3|flac|ogg|wav|m4a|aac)(?:[?#]|$)/i.test(
          row.name.split(/[?#]/, 1)[0],
        )
      )
        continue;
      if (
        row.name.length > 16384 ||
        /\.(?:m4s|ts)(?:$|[?#])/i.test(row.name) ||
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
