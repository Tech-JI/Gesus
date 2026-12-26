async function downloadHls(manifest, { signal, save, update }) {
  const limit = 512 * 1024 * 1024;
  const address = (raw, base) => {
    const url = new URL(raw, base);
    if (!/^https?:$/.test(url.protocol) || url.username || url.password)
      throw Error("invalid");
    return url.href;
  };
  async function read(url, max, range) {
    const response = await fetch(url, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(25000)]),
      credentials: "same-origin",
      headers: range ? { Range: `bytes=${range.start}-${range.end}` } : {},
    });
    if (!response.ok || !response.body || (range && response.status !== 206)) {
      await response.body?.cancel();
      throw Error("network");
    }
    if (+response.headers.get("content-length") > max) {
      await response.body.cancel();
      throw Error("size");
    }
    const parts = [];
    let total = 0;
    for await (const chunk of response.body) {
      total += chunk.length;
      if (total > max) throw Error("size");
      parts.push(chunk);
    }
    if (!total || (range && total !== range.end - range.start + 1))
      throw Error("network");
    return { body: new Blob(parts), url: response.url };
  }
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
    const { body, url } = await read(input, 2 * 1024 * 1024);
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
  let bytes = 0;
  update(0, parts.length);
  for (const part of parts) {
    signal.throwIfAborted();
    const { body } = await read(part.url, limit - bytes, part.range);
    const first = new Uint8Array(await body.slice(0, 12).arrayBuffer());
    if (
      mp4
        ? !["ftyp", "moof", "styp", "sidx", "emsg", "moov"].includes(
            String.fromCharCode(...first.slice(4, 8)),
          )
        : first[0] !== 0x47
    )
      throw Error("unsupported");
    chunks.push(body);
    bytes += body.size;
    update(chunks.length, parts.length);
  }
  signal.throwIfAborted();
  save(
    new Blob(chunks, { type: mp4 ? "video/mp4" : "video/mp2t" }),
    mp4 ? ".mp4" : ".ts",
  );
}
