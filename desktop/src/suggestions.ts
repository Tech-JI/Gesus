import { campusOnly, campusRows } from "./campus-search.ts";
import type { Link, Preferences, Tab } from "./types";

export type Suggestion = {
  value: string;
  title: string;
  detail: string;
  glyph: string;
  // The displayed text can differ from the exact destination. Remote terms
  // always get a search URL, even if they resemble an address or a command.
  url?: string;
  tab?: number;
  visit?: Pick<Link, "url" | "time">;
  completion?: boolean;
};
type Source = Pick<
  Preferences,
  "bookmarks" | "history" | "language" | "search_engine"
>;
type Visit = Pick<Tab, "id" | "url" | "title">;
const engines: Record<string, [string, string, string]> = {
  bing: ["Bing", "bing.com", "https://www.bing.com/search?q="],
  google: ["Google", "google.com", "https://www.google.com/search?q="],
  baidu: ["Baidu", "baidu.com", "https://www.baidu.com/s?wd="],
};

export function builtinSearch(engine: string) {
  return Object.hasOwn(engines, engine);
}

// Match custom_search in gesus-core. Keep the placeholder out of URL parsing
// and let URLSearchParams encode the complete search term as one value.
export function customSearch(template: string) {
  if (template.length > 2048 || /^https:\/\/tab:/i.test(template)) return;
  const match =
    /^(https:\/\/(?!\/)[a-zA-Z0-9.:~/_\[\]-]+)\?([a-zA-Z0-9._~-]+)=%s$/.exec(
      template,
    );
  if (!match) return;
  try {
    return { url: new URL(match[1]), key: match[2] };
  } catch {
    return;
  }
}

export function searchEngineName(engine: string, english: boolean) {
  if (builtinSearch(engine))
    return engine === "baidu" && !english ? "百度" : engines[engine][0];
  return (
    customSearch(engine)?.url.host ||
    (english ? "No search engine" : "未设置搜索引擎")
  );
}

export function searchURL(input: string, engine: string) {
  const target = builtinSearch(engine)
    ? { url: new URL(engines[engine][2]), key: engine === "baidu" ? "wd" : "q" }
    : customSearch(engine);
  if (!target) return;
  const { url, key } = target;
  url.searchParams.set(key, input);
  return url.href;
}

const displayURL = (url: string) =>
  url.replace(/^https:\/\//i, "").replace(/^([^/]+)\/$/, "$1");
function searchTerm(url: URL, custom: ReturnType<typeof customSearch>) {
  if (
    custom &&
    url.origin === custom.url.origin &&
    url.pathname === custom.url.pathname
  )
    return url.searchParams.get(custom.key);
  const host = url.hostname.replace(/^(www|cn)\./, "");
  if (
    ["google.com", "bing.com"].includes(host) &&
    /^\/(?:search|images\/search)\/?$/.test(url.pathname)
  )
    return url.searchParams.get("q");
  if (host === "baidu.com" && url.pathname === "/s")
    return url.searchParams.get("wd") || url.searchParams.get("word");
  return null;
}
export function onlineCandidate(text: string) {
  return (
    /^[\p{L}\p{N} '-]{2,80}$/u.test(text) &&
    /\p{L}/u.test(text) &&
    !/^localhost/i.test(text) &&
    !campusRows(text, false).length &&
    !/\S{24}/.test(text)
  );
}

export function suggest(
  input: string,
  p: Source,
  tabs: Visit[] = [],
  terms: string[] = [],
  inline = true,
): Suggestion[] {
  const typed = input.trim(),
    query = typed.toLowerCase();
  if (!query) return [];
  const en = p.language === "en-US";
  const campus = campusRows(typed, en);
  if (campusOnly(typed)) return campus;
  const builtin = builtinSearch(p.search_engine);
  const custom = customSearch(p.search_engine);
  const engine = searchEngineName(p.search_engine, en);
  const search = en ? "Search " + engine : engine + " 搜索";
  const direct =
    query.includes("://") ||
    (!/\s/.test(query) &&
      (query.includes(".") || query.startsWith("localhost")));
  const primary: Suggestion = {
    value: input,
    title: typed,
    detail: direct ? (en ? "Go to" : "前往") : search,
    glyph: direct ? "globe" : "search",
  };
  const matches = new Map<string, { row: Suggestion; rank: number }>();
  const hosts = new Map<string, { url: string; score: number }>();
  const words = new Set([query]);
  const canComplete =
    inline && typed === input && /^[a-z0-9][\w.-]{1,62}$/i.test(typed);
  const add = (
    l: Link | Visit,
    kind: "star" | "history" | "tabs",
    index: number,
  ) => {
    let url: URL;
    try {
      url = new URL(l.url);
    } catch {
      return;
    }
    if (!/^https?:$/.test(url.protocol) || url.password || url.username) return;
    const host = url.host;
    const short = host.replace(/^www\./, "");
    const domain = short.startsWith(query) ? short : host;
    const origin = url.origin + "/";
    const visit =
      kind === "history" && "time" in l
        ? { time: l.time, url: l.url }
        : undefined;
    if (
      canComplete &&
      domain.startsWith(query) &&
      domain !== query &&
      !host.startsWith("xn--")
    ) {
      const previous = hosts.get(domain);
      const weight =
        (kind === "star" ? 7 : kind === "tabs" ? 3 : 2 / (1 + index / 12)) +
        (origin === url.href ? 0.7 : 0);
      hosts.set(domain, {
        score: (previous?.score || 0) + weight,
        url: previous?.url || origin,
      });
    }
    if (visit && (builtin || custom)) {
      const term = searchTerm(url, custom)?.trim();
      if (term && term.toLowerCase().includes(query) && term.length <= 120) {
        const key = term.toLowerCase();
        if (!words.has(key)) {
          words.add(key);
          matches.set("query:" + key, {
            rank: key.startsWith(query) ? 1 : 4,
            row: {
              value: term,
              title: term,
              detail: en ? "Search history" : "搜索历史",
              url: searchURL(term, p.search_engine),
              glyph: "history",
              visit,
            },
          });
        }
        return;
      }
    }
    const key = url.href,
      prior = matches.get(key);
    const title = l.title?.trim() || "";
    const label = title.toLowerCase(),
      address = displayURL(l.url);
    const rank =
      domain.startsWith(query) || address.toLowerCase().startsWith(query)
        ? 0
        : label.startsWith(query)
          ? 1
          : label.includes(query)
            ? 2
            : key.toLowerCase().includes(query)
              ? 3
              : -1;
    if (rank < 0 && !prior) return;
    if (prior) {
      if ("id" in l) prior.row.tab = l.id;
      if (kind === "history") prior.rank = Math.max(-0.5, prior.rank - 0.06);
      return;
    }
    const name = title && displayURL(title) !== address;
    matches.set(key, {
      rank: rank + (kind === "history" ? 0.3 : 0),
      row: {
        value: l.url,
        title: name ? title : address,
        detail: name ? address : "",
        glyph: kind === "tabs" ? "globe" : kind,
        tab: "id" in l ? l.id : undefined,
        visit,
      },
    });
  };
  p.bookmarks.forEach((row, i) => add(row, "star", i));
  tabs.forEach((row, i) => add(row, "tabs", i));
  p.history.forEach((row, i) => add(row, "history", i));
  const first: Suggestion[] = [];
  if (canComplete) {
    for (const [, domain] of builtin ? Object.values(engines) : []) {
      if (domain.startsWith(query) && domain !== query && !hosts.has(domain))
        hosts.set(domain, { url: "https://www." + domain + "/", score: 1 });
    }
    const best = [...hosts.entries()].sort(
      (a, b) => b[1].score - a[1].score,
    )[0];
    if (best) {
      const [domain, { url }] = best;
      const exact = matches.get(url)?.row;
      const value = typed + domain.slice(typed.length);
      first.push({
        value,
        title: value,
        detail:
          exact?.title && exact.title !== domain
            ? exact.title
            : en
              ? "Go to site"
              : "访问网站",
        url,
        glyph: exact?.glyph || "globe",
        completion: true,
        tab: exact?.tab,
        visit: exact?.visit,
      });
      matches.delete(url);
    }
  }
  first.push(primary);
  const local = [...matches.values()]
    .sort((a, b) => a.rank - b.rank)
    .map((m) => m.row);
  const remote: Suggestion[] = [];
  for (const term of builtin ? terms : []) {
    if (
      typeof term !== "string" ||
      !term.trim() ||
      term.length > 256 ||
      words.has(term.toLowerCase())
    )
      continue;
    words.add(term.toLowerCase());
    remote.push({
      title: term,
      value: term,
      url: searchURL(term, p.search_engine),
      detail: search,
      glyph: "search",
    });
  }
  return [
    ...first,
    ...campus.filter(
      (r) => !matches.has(r.value) && !first.some((f) => f.url === r.url),
    ),
    ...local.slice(0, 3),
    ...remote.slice(0, 4),
    ...local.slice(3),
  ].slice(0, 9);
}
