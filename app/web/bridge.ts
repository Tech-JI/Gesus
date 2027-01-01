import type { Tab } from "../../desktop/src/types";

declare global {
  interface Window {
    Gesus?: {
      post(json: string): void;
      isPrivate?(): boolean;
      canPrivate?(): boolean;
      isDark?(): boolean;
      version?(): string;
      startInOverview?(): boolean;
    };
    phoneEvent?: (event: string, value: any) => void;
    phoneBack?: () => boolean;
    phonePause?: () => void;
  }
}

let serial = 0;
const pending = new Map<number, (data: any) => void>();
export function send(method: string, params: object = {}, key = 0) {
  window.Gesus?.post(JSON.stringify({ method, params, key }));
}

export function request(method: string, params: object) {
  return new Promise<any>((resolve, reject) => {
    if (!window.Gesus) return reject(Error("offline"));
    const key = ++serial;
    const timer = setTimeout(() => {
      pending.delete(key);
      reject(Error("timeout"));
    }, 20000);
    pending.set(key, ({ error, value }) => {
      clearTimeout(timer);
      pending.delete(key);
      if (error) reject(Error(error));
      else resolve(value);
    });
    send(method, params, key);
  });
}
export function reply(data: { key: number }) {
  pending.get(data.key)?.(data);
}
export async function script(tab: Tab, source: string) {
  const raw = await request("script", { id: tab.id, url: tab.url, source });
  return JSON.parse(raw || "null");
}
export function notify(detail: string) {
  window.dispatchEvent(new CustomEvent("gesus:notice", { detail }));
}
