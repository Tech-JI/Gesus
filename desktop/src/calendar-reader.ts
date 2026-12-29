import { getDocument, GlobalWorkerOptions } from "pdfjs-dist";
// Vite emits a local module worker as a same-origin JS asset.
import worker from "pdfjs-dist/build/pdf.worker.min.mjs?worker&url";
import { parseGrid } from "./calendar-pdf";

export async function readCalendar(pdf: string, year: number, source: string) {
  GlobalWorkerOptions.workerSrc = worker;
  const task = getDocument({
    data: Uint8Array.from(atob(pdf), (ch) => ch.charCodeAt(0)),
    isEvalSupported: false,
    useWasm: false,
    disableFontFace: true,
    useSystemFonts: true,
    stopAtErrors: true,
  });
  const timeout = setTimeout(() => void task.destroy(), 20000);
  try {
    const doc = await task.promise;
    if (doc.numPages !== 1) throw Error("Unsupported calendar");
    const page = await doc.getPage(1);
    const { items } = await page.getTextContent();
    if (items.length > 4000) throw Error("Unsupported calendar");
    return parseGrid(
      items.flatMap((item) =>
        "str" in item && item.str.trim()
          ? [[item.str.trim(), item.transform[4], item.transform[5]]]
          : [],
      ),
      year,
      source,
    );
  } finally {
    clearTimeout(timeout);
    await task.destroy();
  }
}
