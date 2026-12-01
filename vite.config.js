import { defineConfig } from "vite";
import { resolve } from "node:path";

const root = resolve("site");

export default defineConfig({
  root,
  publicDir: resolve("site/public"),
  base: "/",
  build: {
    outDir: resolve("dist"),
    emptyOutDir: true,
    sourcemap: false,
    chunkSizeWarningLimit: 900,
  },
  server: {
    host: "127.0.0.1",
    port: 5173,
    fs: { allow: [resolve(".")] },
  },
  preview: {
    host: "127.0.0.1",
    port: 4173,
  },
});
