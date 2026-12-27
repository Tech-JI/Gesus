// Only use tracks already supplied to this page. A MediaSource blob URL
// itself contains neither a downloadable file nor a list of its tracks.
function bilibiliTracks(player, resources) {
  if (
    location.protocol !== "https:" ||
    location.hostname !== "www.bilibili.com" ||
    !location.pathname.startsWith("/video/") ||
    !player.currentSrc.startsWith("blob:") ||
    player.mediaKeys ||
    player.srcObject ||
    !Number.isFinite(player.duration)
  )
    return [];
  const state = window.__INITIAL_STATE__?.videoData;
  const page = Number(new URL(location.href).searchParams.get("p") || 1);
  const videoId = location.pathname.split("/")[2];
  if (state?.bvid && videoId !== state.bvid && videoId !== "av" + state.aid)
    return [];
  const cid = state?.pages?.[page - 1]?.cid || (page === 1 && state?.cid);
  const info = window.__playinfo__?.data;
  const dash = info?.dash;
  const protectedTrack = (row) =>
    row?.drm || row?.contentProtection || row?.content_protection;
  if (
    info?.is_drm ||
    info?.drm_tech_type ||
    info?.drm_type ||
    protectedTrack(dash) ||
    [dash?.video, dash?.audio].some(
      (rows) => Array.isArray(rows) && rows.some(protectedTrack),
    )
  )
    return [];

  function track(raw) {
    if (typeof raw !== "string" || raw.length > 16384 || !URL.canParse(raw))
      return;
    const url = new URL(raw);
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      !/(^|\.)bilivideo\.(com|cn)$/.test(url.hostname)
    )
      return;
    const match = /\/(\d+)-\d+-(\d+)\.m4s$/i.exec(url.pathname);
    if (cid && match && match[1] !== String(cid)) return;
    return {
      url: url.href,
      path: url.pathname,
      cid: match?.[1],
      code: match?.[2],
    };
  }
  const seen = new Map();
  for (const [url, mime] of resources) {
    const t = track(url);
    if (t?.code) seen.set(t.path, { ...t, mime });
  }
  function available(rows) {
    if (!Array.isArray(rows)) return [];
    const list = [];
    for (const row of rows.slice(0, 48)) {
      if (!row) continue;
      const t = track(row.baseUrl || row.base_url);
      if (!t) continue;
      const observed = seen.get(t.path);
      if (!observed && page > 1 && (!cid || !t.cid)) continue;
      list.push({
        ...t,
        url: observed?.url || t.url,
        current: !!observed,
        height: Number(row.height) || 0,
        codec: String(row.codecs || "")
          .split(".")[0]
          .slice(0, 8),
        bitrate: Number(row.bandwidth) || 0,
      });
    }
    return list.sort(
      (a, b) => Number(b.current) - Number(a.current) || b.bitrate - a.bitrate,
    );
  }
  if (
    dash &&
    (!dash.duration || Math.abs(dash.duration - player.duration) < 3)
  ) {
    const audio = available(dash.audio);
    const options = [];
    for (const video of available(dash.video)) {
      const sound = audio.find(
        (a) => !a.cid || !video.cid || a.cid === video.cid,
      );
      if (sound)
        options.push({
          url: video.url,
          audio: sound.url,
          height: video.height,
          codec: video.codec,
        });
    }
    if (options.length) return options;
  }
  // On client-side navigations the initial playback JSON may be absent.
  // Pair only complete single-file DASH representations with the same CID.
  const groups = new Map();
  for (const row of seen.values()) {
    const pair = groups.get(row.cid) || {};
    if (/^audio\//i.test(row.mime) || /^302\d\d$/.test(row.code))
      pair.audio = row.url;
    else if (
      /^video\//i.test(row.mime) ||
      /^(?:30[01]\d\d|10\d{4})$/.test(row.code)
    )
      pair.url = row.url;
    groups.set(row.cid, pair);
  }
  const pairs = [...groups.values()].filter((p) => p.url && p.audio);
  return pairs.length === 1 ? pairs : [];
}
