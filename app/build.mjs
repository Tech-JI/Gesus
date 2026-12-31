import {
  build,
  loadConfigFromFile,
} from "../desktop/node_modules/vite/dist/node/index.js";
import { copyFile, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { buildReader } from "../desktop/tools/build-reader.mjs";

process.chdir(fileURLToPath(new URL(".", import.meta.url)));
const { config } = await loadConfigFromFile(
  { command: "build", mode: "production" },
  "../desktop/vite.config.ts",
);
const outDir = fileURLToPath(
  new URL("build/generated/shell/", import.meta.url),
);
await build({
  ...config,
  root: "web",
  configFile: false,
  publicDir: false,
  plugins: [
    {
      name: "system-fonts",
      enforce: "pre",
      transform(css, id) {
        if (id.endsWith(".css"))
          return css.replace(/@font-face\s*\{[^}]*\}/g, "");
      },
    },
  ],
  build: { ...config.build, outDir, emptyOutDir: true },
});
for (const icon of ["gesus.svg", "gesus-small.svg"])
  await copyFile("../desktop/public/" + icon, outDir + icon);
for (const lib of ["ICAL", "PDFJS"])
  await copyFile(
    "../desktop/public/fonts/" + lib + "-LICENSE.txt",
    outDir + lib + "-LICENSE.txt",
  );
for (const pkg of [
  "@material/web",
  "lit",
  "lit-html",
  "lit-element",
  "@lit/reactive-element",
]) {
  await copyFile(
    "node_modules/" + pkg + "/LICENSE",
    outDir + pkg.split("/").at(-1) + "-LICENSE.txt",
  );
}
await writeFile(outDir + "reader.js", await buildReader());
execFileSync(process.execPath, [
  "../desktop/tools/build-media.mjs",
  outDir + "remux.js",
]);
