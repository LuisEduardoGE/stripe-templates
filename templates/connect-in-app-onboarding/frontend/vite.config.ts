/// <reference types="vitest/config" />
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// One origin in dev: the browser only talks to Vite, which forwards /api to FastAPI.
// changeOrigin stays false so the Host/Origin FastAPI sees is the Vite origin (BASE_URL in dev is
// http://localhost:5173); the API's same-origin guard rejects non-GET requests from any other origin.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": { target: "http://127.0.0.1:8000", changeOrigin: false },
    },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    css: false,
  },
});
