import { defineConfig } from "vite";
import preact from "@preact/preset-vite";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// The splash version chip shows the application version from the Tauri
// manifest so it matches the About page and the installer, not the UI package.
const appVersion = JSON.parse(readFileSync(resolve(import.meta.dirname, "../src-tauri/tauri.conf.json"), "utf8")).version;

// Tauri expects a fixed port; CodeMirror/xterm are lazy-loaded chunks so the
// entry bundle stays tiny.
export default defineConfig({
  plugins: [preact()],
  define: { __NEELIMA_VERSION__: JSON.stringify(appVersion) },
  clearScreen: false,
  server: { port: 1420, strictPort: true },
  build: {
    target: "chrome110",
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, "index.html"),
        splash: resolve(import.meta.dirname, "splash.html"),
      },
    },
  },
});
