import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

const host = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env
  ?.TAURI_DEV_HOST;

export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: {
    port: 5173,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      ignored: ["**/src-tauri/**"],
    },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          "react-vendor": ["react", "react-dom"],
          "motion-vendor": ["motion", "motion/react"],
          "i18n-vendor": ["i18next", "react-i18next"],
        },
      },
    },
  },
});
