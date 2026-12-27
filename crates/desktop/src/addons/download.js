// One byte budget and one pool per export, including separate DASH tracks.
async function downloadMedia(
  item,
  options,
  { signal, save, update },
  downloadHls,
  remux,
) {
  const { threads = 4, format = "original" } = options;
  if (!Number.isInteger(threads) || threads < 1 || threads > 8)
    throw Error("threads");
  if (
    !["original", "mp4", "mkv", "m4a"].includes(format) ||
    (item.audio && format === "original")
  )
    throw Error("format");

  const limit = 512 * 1024 * 1024;
  let bytes = 0;
  async function parallel(items, run) {
    let next = 0;
    async function worker() {
      while (next < items.length) {
        signal.throwIfAborted();
        const index = next++;
        await run(items[index], index);
      }
    }
    await Promise.all(
      Array.from({ length: Math.min(threads, items.length) }, worker),
    );
  }

  async function request(url, range, probe = false) {
    signal.throwIfAborted();
    let response;
    try {
      response = await fetch(url, {
        signal: AbortSignal.any([
          signal,
          AbortSignal.timeout(probe || !range ? 300000 : 45000),
        ]),
        credentials: "same-origin",
        headers: range ? { Range: `bytes=${range.start}-${range.end}` } : {},
      });
    } catch {
      throw Error("network");
    }
    if (probe && response.status === 416) {
      await response.body?.cancel();
      return request(url);
    }
    if (!response.ok || !response.body) await reject(response, "network");
    return response;
  }
  async function reject(response, error) {
    await response.body?.cancel();
    throw Error(error);
  }
  function rangeInfo(response) {
    const match = /^bytes (\d+)-(\d+)\/(\d+)$/i.exec(
      response.headers.get("content-range"),
    );
    if (!match) return;
    const [, start, end, size] = match.map(Number);
    if (Number.isSafeInteger(size) && start <= end && end < size)
      return { start, end, size };
  }
  async function read(response, { manifest = false, range, progress } = {}) {
    const max = manifest ? 2 * 1024 * 1024 : limit - bytes;
    const length = Number(response.headers.get("content-length"));
    if (length > max) await reject(response, "size");
    const info = rangeInfo(response);
    if (
      range
        ? response.status !== 206 ||
          (info && (info.start !== range.start || info.end !== range.end))
        : response.status !== 200
    )
      await reject(response, "network");
    const parts = [];
    let size = 0;
    for await (const chunk of response.body) {
      signal.throwIfAborted();
      size += chunk.byteLength;
      if (!manifest) bytes += chunk.byteLength;
      if (size > max || bytes > limit) throw Error("size");
      parts.push(chunk);
      progress?.(chunk.byteLength, length);
    }
    if (
      !size ||
      (range && size !== range.end - range.start + 1) ||
      (length && size !== length && !response.headers.has("content-encoding"))
    )
      throw Error("network");
    return new Blob(parts, {
      type: response.headers.get("content-type") || "",
    });
  }

  async function file(url, stage) {
    const chunkSize = 2 * 1024 * 1024;
    const first = threads > 1 ? { start: 0, end: chunkSize - 1 } : undefined;
    let response = await request(url, first, !!first);
    const info = rangeInfo(response);
    // Some CDNs accept Range but hide Content-Range from page scripts.
    // A complete GET is safe in that case. Never concatenate unverified ranges.
    if (first && response.status === 206 && !info) {
      await response.body.cancel();
      response = await request(url);
    }
    let done = 0;
    const progress = (n, length) => update((done += n), length, stage);
    if (response.status === 200) return read(response, { progress });
    if (
      !first ||
      !info ||
      info.start !== 0 ||
      info.end !== Math.min(first.end, info.size - 1)
    )
      await reject(response, "network");
    if (info.size > limit - bytes) await reject(response, "size");
    const tag = response.headers.get("etag");
    const trackProgress = (n) => progress(n, info.size);
    const chunks = [
      await read(response, { range: info, progress: trackProgress }),
    ];
    const ranges = [];
    for (let start = info.end + 1; start < info.size; start += chunkSize)
      ranges.push({ start, end: Math.min(start + chunkSize, info.size) - 1 });
    await parallel(ranges, async (range, index) => {
      const part = await request(url, range);
      if (
        rangeInfo(part)?.size !== info.size ||
        (tag && part.headers.get("etag") !== tag)
      )
        await reject(part, "network");
      chunks[index + 1] = await read(part, { range, progress: trackProgress });
    });
    return new Blob(chunks, { type: chunks[0].type });
  }

  let blob, suffix, audio;
  if (item.type === "HLS") {
    ({ blob, suffix } = await downloadHls(item.url, {
      signal,
      request,
      read,
      parallel,
      update,
    }));
  } else {
    const audioOnly = format === "m4a" && item.audio;
    blob = await file(audioOnly || item.url, audioOnly ? "audio" : "file");
    if (item.audio && !audioOnly) audio = await file(item.audio, "audio");
    if (format === "original") {
      const type = blob.type.split(";")[0];
      const ext =
        /\.(mp4|webm|mov|m4v|mkv|avi|ogv|ogg|mp3|wav|flac|m4a|aac|opus)$/i.exec(
          new URL(item.url).pathname,
        )?.[1];
      const names = {
        "video/mp4": "mp4",
        "video/webm": "webm",
        "video/quicktime": "mov",
        "video/x-matroska": "mkv",
        "video/ogg": "ogv",
        "audio/mp4": "m4a",
        "audio/mpeg": "mp3",
        "audio/ogg": "ogg",
        "audio/webm": "webm",
        "audio/wav": "wav",
        "audio/flac": "flac",
        "audio/aac": "aac",
      };
      if (/^(text\/|application\/(json|xml))/.test(type))
        throw Error("network");
      suffix =
        "." +
        (ext?.toLowerCase() ||
          (Object.hasOwn(names, type) ? names[type] : "bin"));
    }
  }
  signal.throwIfAborted();
  if (format !== "original") {
    update(0, 0, "mux");
    blob = await remux(blob, audio, format, signal);
    suffix = "." + format;
  }
  signal.throwIfAborted();
  save(blob, suffix);
}
