// Build only Dark Reader's dynamic CSS engine. Pin the upstream module and
// fail the build if its integration points change instead of silently shipping
// an extension messaging shim in every page.
import { build } from "vite";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = new URL("../", import.meta.url);
const upstream = new URL("node_modules/darkreader/", root);
const entry = fileURLToPath(new URL("darkreader.mjs", upstream));
function adapt(code) {
  function replace(start, end, body = "") {
    const first = code.indexOf(start),
      last = code.indexOf(end, first + start.length);
    if (first < 0 || last < 0)
      throw Error("Review the Dark Reader integration at " + start);
    code = code.slice(0, first) + body + "\n" + code.slice(last);
  }
  // Use the stylesheet objects already available to this page. Keep caches
  // local to the document. No browser-level fetch proxy, site storage, page
  // extension API, image downloads, WP overrides or PDF/PiP transformations.
  replace("var MessageTypeUItoBG;", "const isNavigatorDefined");
  replace("const throwCORSError =", "var ThemeEngine;");
  replace(
    "const resolvers$1 = new Map();",
    "const imageManager =",
    `async function bgFetch() {return "";}
    const sessionStorage = {getItem(){return null},setItem(){}};
    async function fetch(url) {
      if(/^(data:|blob:)/.test(url)) return window.fetch(url);
      const parsed = new URL(url,location.href);
      if(parsed.origin!==location.origin) throw new Error("Non-local stylesheet");
      return window.fetch(parsed,{cache:"only-if-cached",mode:"same-origin",redirect:"error"});
    }`,
  );
  replace(
    "function disableConflictingPlugins() {\n    if (document.documentElement",
    "let prevTheme = null;",
  );
  code = code
    .replace("            disableConflictingPlugins();", "")
    .replace("    tryInvertChromePDF();", "")
    .replace("    setupDocumentPiPFontFix();", "");
  replace(
    "let pipListenerRegistered = false;",
    "function removeDynamicTheme()",
  );
  // No script tags or patches of page prototypes. Dark Reader's observers
  // continue to handle style/link/inline changes and open shadow roots.
  replace(
    "    const enableStyleSheetsProxy = !(",
    '    staticStyleInjector.inject(\n        "override",',
  );
  replace(
    "function removeProxy()",
    "const cleaners = [];",
    "function removeProxy(){}",
  );
  // Upstream removes the override CSS but leaves inline variables and flags.
  // Clean the same documents and open shadow roots the engine observed.
  replace(
    "function removeDynamicTheme() {",
    '    removeNode(document.querySelector(".darkreader--fallback"));',
    `function removeDynamicTheme() {
      const roots = [document, ...shadowRootsWithOverrides];
      document.documentElement.removeAttribute("data-darkreader-mode");
      document.documentElement.removeAttribute("data-darkreader-scheme");
      cleanDynamicThemeCache();
      for (const root of roots) {
        for (const el of root.querySelectorAll('[style*="--darkreader-"],[data-darkreader-inline-invert]')) {
          for (const attr of el.getAttributeNames()) {
            if (attr.startsWith("data-darkreader-inline-")) el.removeAttribute(attr);
          }
          if (!el.style) continue;
          for (const key of Array.from(el.style)) {
            if (key.startsWith("--darkreader-")) el.style.removeProperty(key);
          }
        }
      }`,
  );
  replace("const setFetchMethod = setFetchMethod$1;", "export {auto, disable");
  code =
    code.slice(0, code.indexOf("export {auto, disable")) +
    "\nexport {enable, disable};";
  if (/\bchrome\.(runtime|dom)\b|window\.chrome|window\.DarkReader/.test(code))
    throw new Error("Review new extension API references");
  return code;
}
export async function buildReader() {
  const source = adapt(
    (await readFile(entry, "utf8")).replaceAll("\r\n", "\n"),
  );
  const result = await build({
    configFile: false,
    publicDir: false,
    logLevel: "error",
    root: fileURLToPath(root),
    plugins: [
      {
        name: "gesus-darkreader",
        enforce: "pre",
        load(id) {
          if (id.replaceAll("\\", "/") === entry.replaceAll("\\", "/"))
            return source;
        },
      },
    ],
    build: {
      write: false,
      minify: "oxc",
      target: "es2022",
      lib: { entry, formats: ["iife"], name: "GesusReader" },
    },
  });
  const output = (Array.isArray(result) ? result[0] : result).output;
  if (output.length !== 1 || output[0].type !== "chunk")
    throw Error("Expected a single local reader engine");
  const license = await readFile(new URL("LICENSE", upstream), "utf8");
  const script = `/*! Dark Reader 4.9.135 · https://github.com/darkreader/darkreader\n${license} */\n(()=>{${output[0].code}\nreturn GesusReader;})`;
  if (
    /chrome\.runtime|__darkreader__disableConflictingPlugins|window\.chrome|darkreader--proxy/.test(
      script,
    )
  )
    throw new Error(
      "The browser should not inject Dark Reader's extension or proxy",
    );
  return script;
}

if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  const script = await buildReader();
  await writeFile(new URL("dist/gesus-reader.js", root), script);
  console.log(
    "Dark Reader dynamic engine:",
    Buffer.byteLength(script),
    "bytes",
  );
}
