// Render both sizes of the local Blue Tiger artwork for native packages.
import { chromium } from "playwright-core";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const source = await readFile(new URL("../public/gesus.svg", import.meta.url));
const small = await readFile(
  new URL("../public/gesus-small.svg", import.meta.url),
);
const out = fileURLToPath(
  new URL("../../crates/desktop/resources/", import.meta.url),
);
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH,
});
const sizes = [16, 32, 48, 64, 128, 256];
async function render(page, size, inset = 0) {
  const base64 = await page.evaluate(
    async ({ size, inset, svg }) => {
      const img = new Image();
      img.src = "data:image/svg+xml;base64," + svg;
      await img.decode();
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = size;
      const ctx = canvas.getContext("2d");
      ctx.imageSmoothingQuality = "high";
      // Supersample curves and outlines before shrinking the smallest icons.
      const large = document.createElement("canvas");
      large.width = large.height = Math.max(512, size);
      large.getContext("2d").drawImage(img, 0, 0, large.width, large.height);
      ctx.drawImage(large, inset, inset, size - 2 * inset, size - 2 * inset);
      return canvas.toDataURL("image/png").split(",")[1];
    },
    { size, inset, svg: (size <= 32 ? small : source).toString("base64") },
  );
  return Buffer.from(base64, "base64");
}
function ico(entries) {
  const directory = Buffer.alloc(6 + entries.length * 16);
  directory.writeUInt16LE(1, 2);
  directory.writeUInt16LE(entries.length, 4);
  let offset = directory.length;
  for (const [i, png] of entries.entries()) {
    const p = 6 + i * 16;
    directory[p] = directory[p + 1] = sizes[i] % 256;
    directory.writeUInt16LE(1, p + 4);
    directory.writeUInt16LE(32, p + 6);
    directory.writeUInt32LE(png.length, p + 8);
    directory.writeUInt32LE(offset, p + 12);
    offset += png.length;
  }
  return Buffer.concat([directory, ...entries]);
}
function chunk(type, data) {
  const header = Buffer.alloc(8);
  header.write(type);
  header.writeUInt32BE(data.length + 8, 4);
  return Buffer.concat([header, data]);
}
try {
  const page = await browser.newPage();
  await mkdir(join(out, "mac"), { recursive: true });
  const pngs = [];
  for (const size of sizes) {
    const png = await render(page, size);
    pngs.push(png);
    if ([16, 32, 64, 128].includes(size))
      await writeFile(join(out, `gesus-${size}.png`), png);
  }
  await writeFile(join(out, "gesus.ico"), ico(pngs));
  const mac = {
    icp4: 16,
    icp5: 32,
    icp6: 64,
    ic07: 128,
    ic08: 256,
    ic09: 512,
    ic10: 1024,
    ic11: 32,
    ic12: 64,
    ic13: 256,
    ic14: 512,
  };
  const parts = [];
  for (const [type, size] of Object.entries(mac)) {
    parts.push(chunk(type, await render(page, size, Math.round(size * 0.09))));
  }
  await writeFile(
    join(out, "mac/gesus.icns"),
    chunk("icns", Buffer.concat(parts)),
  );
} finally {
  await browser.close();
}
