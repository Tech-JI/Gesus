async function exportFrames(video, range, { signal, save, update }) {
  const { start, end, interval } = range;
  const count = Math.ceil((end - start) / interval - 1e-9);
  if (
    video.localName !== "video" ||
    !Number.isFinite(video.duration) ||
    !video.videoWidth ||
    !video.seekable.length
  )
    throw Error("unseekable");
  if (
    ![start, end, interval].every(Number.isFinite) ||
    start < 0 ||
    end > video.duration + 0.001 ||
    interval < 0.25 ||
    count < 1 ||
    count > 600
  )
    throw Error("range");
  const canvas = document.createElement("canvas");
  const ratio = Math.min(
    1,
    1920 / Math.max(video.videoWidth, video.videoHeight),
  );
  canvas.width = Math.round(video.videoWidth * ratio);
  canvas.height = Math.round(video.videoHeight * ratio);
  const ctx = canvas.getContext("2d", { alpha: false });
  const original = {
    time: video.currentTime,
    playing: !video.paused,
    src: video.currentSrc,
  };
  const valid = () =>
    video.isConnected && video.currentSrc === original.src && !video.mediaKeys;
  function seek(time, abort) {
    if (!valid()) throw Error("stale");
    if (
      Math.abs(video.currentTime - time) < 0.0001 &&
      !video.seeking &&
      video.readyState >= 2
    )
      return;
    return new Promise((resolve, reject) => {
      const events = new AbortController();
      const finish = (error) => {
        events.abort();
        clearTimeout(timer);
        error ? reject(error) : resolve();
      };
      const timer = setTimeout(() => finish(Error("unseekable")), 12000);
      const once = { once: true, signal: events.signal };
      video.addEventListener("seeked", () => finish(), once);
      video.addEventListener("error", () => finish(Error("player")), once);
      abort?.addEventListener("abort", () => finish(Error("cancelled")), once);
      try {
        video.currentTime = time;
      } catch {
        finish(Error("unseekable"));
      }
    });
  }
  // ZIP method 0 stores each JPEG without recompression.
  const parts = [],
    index = [];
  const table = Uint32Array.from({ length: 256 }, (_, x) => {
    for (let b = 0; b < 8; b++) x = x & 1 ? (x >>> 1) ^ 0xedb88320 : x >>> 1;
    return x;
  });
  let size = 0;
  function pack(length, words) {
    const data = new DataView(new ArrayBuffer(length));
    for (const [at, value, wide] of words) {
      if (wide) data.setUint32(at, value, true);
      else data.setUint16(at, value, true);
    }
    return data.buffer;
  }
  const now = new Date(),
    time =
      (now.getHours() << 11) |
      (now.getMinutes() << 5) |
      (now.getSeconds() >> 1),
    date =
      ((now.getFullYear() - 1980) << 9) |
      ((now.getMonth() + 1) << 5) |
      now.getDate();
  async function append(blob, name) {
    if (!blob) throw Error("player");
    if (size + blob.size > 256 * 1024 * 1024) throw Error("size");
    let crc = -1;
    for (const byte of new Uint8Array(await blob.arrayBuffer()))
      crc = table[(crc ^ byte) & 255] ^ (crc >>> 8);
    const fields = [
      [0, 20],
      [6, time],
      [8, date],
      [10, ~crc, true],
      [14, blob.size, true],
      [18, blob.size, true],
      [22, name.length],
    ];
    parts.push(
      pack(30, [
        [0, 0x04034b50, true],
        ...fields.map(([at, ...rest]) => [at + 4, ...rest]),
      ]),
      name,
      blob,
    );
    index.push(
      pack(46, [
        [0, 0x02014b50, true],
        [4, 20],
        ...fields.map(([at, ...rest]) => [at + 6, ...rest]),
        [42, size, true],
      ]),
      name,
    );
    size += 30 + name.length + blob.size;
  }
  update(0, count);
  video.pause();
  try {
    for (let i = 0; i < count; i++) {
      signal.throwIfAborted();
      const target = start + interval * i;
      await seek(target, signal);
      signal.throwIfAborted();
      if (
        !valid() ||
        Math.abs(video.currentTime - target) > 0.15 ||
        video.readyState < 2
      )
        throw Error("unseekable");
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", 0.9),
      );
      await append(
        blob,
        `frame-${String(i + 1).padStart(4, "0")}-${target.toFixed(3)}s.jpg`,
      );
      update(i + 1, count);
    }
    signal.throwIfAborted();
    const directory = new Blob(index);
    const footer = pack(22, [
      [0, 0x06054b50, true],
      [8, count],
      [10, count],
      [12, directory.size, true],
      [16, size, true],
    ]);
    save(
      new Blob([...parts, directory, footer], { type: "application/zip" }),
      "-frames.zip",
    );
  } finally {
    if (valid()) {
      try {
        await seek(original.time);
      } catch {}
      if (original.playing && valid()) void video.play().catch(() => {});
    }
  }
}
