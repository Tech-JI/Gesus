function imageAtPoint(x, y) {
  function valid(src) {
    return typeof src === "string" &&
      src.length <= 8 * 1024 * 1024 &&
      /^(https?:\/\/|blob:|data:image\/)/i.test(src)
      ? src
      : "";
  }
  const stack = document.elementsFromPoint(x, y).slice(0, 20);
  for (const el of stack) {
    if (el instanceof HTMLImageElement && el.naturalWidth > 0)
      return valid(el.currentSrc || el.src);
    if (el instanceof HTMLCanvasElement && el.width * el.height <= 8000000) {
      try {
        return valid(el.toDataURL());
      } catch {}
    }
  }
  // Some viewers disable pointer events on the image itself.
  const candidates = Array.from(document.images).slice(0, 512);
  for (const el of candidates.reverse()) {
    const r = el.getBoundingClientRect();
    if (
      r.width > 48 &&
      r.height > 48 &&
      x >= r.left &&
      x < r.right &&
      y >= r.top &&
      y < r.bottom &&
      el.naturalWidth &&
      el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
    )
      return valid(el.currentSrc || el.src);
  }
  for (const el of stack) {
    const match =
      getComputedStyle(el).backgroundImage.match(/url\("([^"]+)"\)/);
    if (match && valid(match[1])) return match[1];
  }
  if (
    !/^(?:(?:cn|www)\.)?bing\.com$/.test(location.hostname) ||
    !/^\/images\/search\/?$/.test(location.pathname)
  )
    return "";
  const params = new URLSearchParams(location.search);
  return valid(params.get("mediaurl")) || valid(params.get("murl"));
}
