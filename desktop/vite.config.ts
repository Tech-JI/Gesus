import { defineConfig } from "vite";
export default defineConfig({
  base: "./",
  build: { target: "es2022", sourcemap: false },
  server: { strictPort: true, port: 4317 },
});
