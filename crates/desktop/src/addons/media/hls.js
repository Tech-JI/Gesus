async function downloadHls(
  manifest,
  { signal, request, read, parallel, update },
) {
  const address = (raw, base) => {
    const url = new URL(raw, base);
    if (!/^https?:$/.test(url.protocol) || url.username || url.password)
      throw Error("invalid");
    return url.href;
  };
  function parseRange(raw, previous) {
    const match = /^(\d+)(?:@(\d+))?$/.exec(raw);
    if (!match) throw Error("unsupported");
    const start = match[2] == null ? previous : Number(match[2]);
    const end = start + Number(match[1]) - 1;
    if (
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(end) ||
      end < start
    )
      throw Error("unsupported");
    return { start, end };
  }
  async function playlist(input, depth = 0) {
    if (depth > 2) throw Error("unsupported");
    const response = await request(input);
    const url = response.url;
    const body = await read(response, { manifest: true });
    const lines = (await body.text())
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (lines[0] !== "#EXTM3U") throw Error("invalid");
    if (
      lines.some(
        (l) =>
          /^#EXT-X-(SESSION-)?KEY:/.test(l) &&
          !/^#EXT-X-KEY:METHOD=NONE$/.test(l),
      )
    )
      throw Error("protected");
    if (
      lines.some(
        (l) =>
          (l.startsWith("#EXT-X-MEDIA:") &&
            l.includes("TYPE=AUDIO") &&
            l.includes("URI=")) ||
          l.startsWith("#EXT-X-I-FRAMES-ONLY"),
      )
    )
      throw Error("unsupported");
    const variants = [];
    for (const [i, line] of lines.entries()) {
      if (
        line.startsWith("#EXT-X-STREAM-INF:") &&
        lines[i + 1] &&
        !lines[i + 1].startsWith("#")
      ) {
        variants.push({
          url: address(lines[i + 1], url),
          rate: Number(line.match(/\bBANDWIDTH=(\d+)/)?.[1] || 0),
        });
      }
    }
    if (variants.length)
      return playlist(
        variants.sort((a, b) => b.rate - a.rate)[0].url,
        depth + 1,
      );
    if (!lines.includes("#EXT-X-ENDLIST")) throw Error("live");
    const parts = [];
    let range,
      mp4 = false;
    for (const line of lines) {
      if (line.startsWith("#EXT-X-MAP:")) {
        const raw = line.match(/URI="([^"]+)"/)?.[1];
        const bytes = line.match(/BYTERANGE="([^"]+)"/)?.[1];
        if (!raw || parts.length) throw Error("unsupported");
        mp4 = true;
        parts.push({
          url: address(raw, url),
          range: bytes ? parseRange(bytes, 0) : undefined,
        });
      } else if (line.startsWith("#EXT-X-BYTERANGE:")) {
        range = line.slice(line.indexOf(":") + 1);
      } else if (!line.startsWith("#")) {
        const src = address(line, url);
        const last = parts.at(-1);
        const next =
          last?.url === src && last.range ? last.range.end + 1 : undefined;
        parts.push({
          url: src,
          range: range ? parseRange(range, next) : undefined,
        });
        range = null;
      }
    }
    if (parts.length <= Number(mp4) || parts.length > 4000)
      throw Error("unsupported");
    return { mp4, parts };
  }
  const { mp4, parts } = await playlist(manifest);
  const chunks = [];
  let done = 0;
  update(0, parts.length);
  await parallel(parts, async (part, index) => {
    const body = await read(await request(part.url, part.range), {
      range: part.range,
    });
    const first = new Uint8Array(await body.slice(0, 12).arrayBuffer());
    if (
      mp4
        ? !["ftyp", "moof", "styp", "sidx", "emsg", "moov"].includes(
            String.fromCharCode(...first.slice(4, 8)),
          )
        : first[0] !== 0x47
    )
      throw Error("unsupported");
    chunks[index] = body;
    update(++done, parts.length);
  });
  signal.throwIfAborted();
  return {
    blob: new Blob(chunks, { type: mp4 ? "video/mp4" : "video/mp2t" }),
    suffix: mp4 ? ".mp4" : ".ts",
  };
}
