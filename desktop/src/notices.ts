export type NoticeFilters = {
  jwc: boolean;
  gc: boolean;
  canvas: boolean;
  topics: string;
};
export type Source = "jwc" | "gc" | "canvas";
export type Notice = {
  id: string;
  title: string;
  text: string;
  url: string;
  at: string | null;
  course?: string;
  unread?: boolean;
  source: Source;
};
export function change(n: Pick<Notice, "title" | "text">) {
  for (const s of [n.title, n.text]) {
    const match = s.match(
      /暂停|暂缓|延期|延后|推迟|恢复|重启|更正|勘误|\b(?:suspended|paused|postponed|extended|resumed|reopened|correction)\b/i,
    );
    if (
      !match ||
      /(?:未|不|不会|暂不|尚未|not )$/i.test(s.slice(0, match.index))
    )
      continue;
    const word = match[0];
    if (/暂停|暂缓|suspended|paused/i.test(word)) return "pause";
    if (/恢复|重启|resumed|reopened/i.test(word)) return "resume";
    if (/延期|延后|推迟|postponed|extended/i.test(word)) return "delay";
    return "correct";
  }
}
export function aggregate(
  rows: Notice[],
  prefs: NoticeFilters,
  hidden: string[],
  user?: string,
) {
  const topics = prefs.topics
    .toLowerCase()
    .split(/[,，;；、]/)
    .map((x) => x.trim())
    .filter(Boolean);
  const seen = new Set<string>();
  let dismissed = false;
  const items = rows
    .flatMap((n) => {
      const key =
        (user ?? "undefined") +
        ":" +
        (n.source === "canvas" ? n.id : n.source + ":" + n.id);
      if (!prefs[n.source] || seen.has(key)) return [];
      seen.add(key);
      if (hidden.includes(key)) {
        dismissed = true;
        return [];
      }
      const text = [n.title, n.text, n.course].join(" ").toLowerCase();
      const followed = topics.some((x) => text.includes(x));
      const status = change(n);
      return [
        {
          ...n,
          key,
          followed,
          status,
          rank: Number(followed) * 2 + Number(!!status),
        },
      ];
    })
    .sort(
      (a, b) =>
        b.rank - a.rank ||
        (Date.parse(b.at || "") || 0) - (Date.parse(a.at || "") || 0),
    );
  return { items, dismissed };
}
