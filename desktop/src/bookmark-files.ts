import type { Link, Preferences } from "./types";
import { escapeHTML } from "./icons";
import { mobile } from "./native";

export function downloadText(name: string, type: string, contents: string) {
  if (mobile) return mobile.download(name, type, contents);
  const url = URL.createObjectURL(new Blob([contents], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export function exportBookmarks(p: Preferences) {
  const lines = [
    "<!DOCTYPE NETSCAPE-Bookmark-file-1>",
    '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
    "<TITLE>Gesus bookmarks</TITLE>",
    "<H1>Bookmarks</H1>",
    "<DL><p>",
  ];
  for (const name of new Set([
    "",
    ...p.bookmark_folders,
    ...p.bookmarks.map((l) => l.folder || ""),
  ])) {
    if (name) lines.push(`<DT><H3>${escapeHTML(name)}</H3>`, "<DL><p>");
    for (const link of p.bookmarks) {
      if ((link.folder || "") !== name) continue;
      lines.push(
        `<DT><A HREF="${escapeHTML(link.url)}" ADD_DATE="${link.time}">${escapeHTML(link.title)}</A>`,
      );
    }
    if (name) lines.push("</DL><p>");
  }
  lines.push("</DL><p>");
  downloadText(
    "gesus-bookmarks.html",
    "text/html;charset=utf-8",
    lines.join("\n"),
  );
}

export async function readBookmarks(file: File, p: Preferences) {
  if (file.size > 5_000_000) throw Error("文件过大");
  // Parse in an inert template. Never attach imported markup or fetch its icons.
  const template = document.createElement("template");
  template.innerHTML = await file.text();
  const folders = new Set(p.bookmark_folders);
  const seen = new Set(p.bookmarks.map((b) => b.url));
  const links: Link[] = [];
  for (const node of template.content.querySelectorAll("a[href]")) {
    let url: URL;
    try {
      url = new URL(node.getAttribute("href")!);
    } catch {
      continue;
    }
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password ||
      seen.has(url.href)
    )
      continue;
    seen.add(url.href);
    const heading = node.closest("dl")?.previousElementSibling;
    let folder = heading?.matches("h3")
      ? heading.textContent?.trim().slice(0, 100) || ""
      : "";
    if (folder === "*" || (folders.size >= 100 && !folders.has(folder)))
      folder = "";
    if (folder) folders.add(folder);
    links.push({
      url: url.href,
      title: node.textContent?.trim().slice(0, 500) || url.href,
      folder,
      time: Math.floor(Date.now() / 1000),
    });
  }
  const patch = {
    bookmarks: [...p.bookmarks, ...links],
    bookmark_folders: [...folders],
  };
  if (new Blob([JSON.stringify(patch)]).size > 1_000_000)
    throw Error("文件过大");
  return { patch, added: links.length };
}
