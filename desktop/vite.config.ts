import { defineConfig } from "vite";
export default defineConfig({
  base: "./",
  css: {
    postcss: {
      plugins: [
        {
          postcssPlugin: "gesus-relative-fonts",
          Declaration(decl) {
            if (decl.prop !== "font-size" && decl.prop !== "font") return;
            const value = decl.value.replace(
              /\b(\d+(?:\.\d+)?)px\b/g,
              (_, px) => Number(px) / 16 + "rem",
            );
            if (value !== decl.value) decl.value = value;
          },
        },
      ],
    },
  },
  build: { target: "es2022", sourcemap: false },
  server: { strictPort: true, port: 4317 },
});
