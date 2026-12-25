import { normalizeCanvas } from "./canvas-data";
self.onmessage = (e: MessageEvent) => {
  try {
    self.postMessage({
      data: normalizeCanvas(e.data.source, e.data.today, e.data.origin),
    });
  } catch {
    self.postMessage({ error: "Canvas 数据解析失败，请稍后重新同步。" });
  }
};
