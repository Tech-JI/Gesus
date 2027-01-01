import { build } from "vite";
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

// Inject the local packet remuxer only when an export needs it. It runs in
// the web document, with no connection to the browser UI or profile.
const root = new URL("../", import.meta.url);
const result = await build({
  configFile: false,
  publicDir: false,
  logLevel: "error",
  root: fileURLToPath(root),
  build: {
    write: false,
    minify: "oxc",
    target: "es2022",
    lib: {
      entry: fileURLToPath(new URL("src/media-remux.ts", root)),
      formats: ["iife"],
      name: "GesusRemux",
    },
  },
});
const output = (Array.isArray(result) ? result[0] : result).output;
if (output.length !== 1 || output[0].type !== "chunk")
  throw Error("Expected one local media remuxer");
const script = `/*! Mediabunny 1.66.8 · MPL-2.0 · https://github.com/Vanilagy/mediabunny/tree/v1.66.8 */\n(()=>{${output[0].code}\nreturn GesusRemux;})()`;
await writeFile(
  process.argv[2] || new URL("dist/gesus-remux.js", root),
  script,
);
console.log("Media remuxer:", Buffer.byteLength(script), "bytes");
