import { demoPlugin } from "./scripts/demo-plugin.mjs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";
export default defineConfig({
  base: "./",
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  build: { outDir: "dist/client" },
  optimizeDeps: { exclude: ["@sqlite.org/sqlite-wasm"] },
  worker: { format: "es" },
  server: { host: "127.0.0.1" },
  plugins: [
    demoPlugin(),
    react(),
    tailwindcss(),
    VitePWA({
      registerType: "prompt",
      injectRegister: false,
      // Workbox already matches the SVGs. Vite adds the manifest separately.
      includeManifestIcons: false,
      manifest: {
        name: "Open Coaching",
        short_name: "Open Coaching",
        lang: "it",
        start_url: "./",
        display: "standalone",
        background_color: "#f6f8f7",
        theme_color: "#173d36",
        icons: [
          {
            src: "open-coaching.svg",
            sizes: "any",
            type: "image/svg+xml",
            purpose: "any",
          },
        ],
      },
      workbox: {
        // Serve lazy sections from the precache also on the first open tab.
        clientsClaim: true,
        globPatterns: ["**/*.{js,css,html,wasm,woff2,png,svg}"],
        maximumFileSizeToCacheInBytes: 6000000,
        navigateFallback: "index.html",
        cleanupOutdatedCaches: true,
      },
    }),
  ],
});
