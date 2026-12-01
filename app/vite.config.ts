import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
// Preview hosts (the sandbox proxies `https://<port>-<id>.e2b.app` to this dev server) are wildcards, and Vite needs
// `preview.allowedHosts` to answer them; without it the server replies 403 "Blocked request".
const previewHosts = ["localhost", "127.0.0.1", ".e2b.app", ".arena.ai"];

export default defineConfig({
  plugins: [react(), tailwindcss()],
  clearScreen: false,
  server: { port: 1420, strictPort: true, allowedHosts: previewHosts },
  preview: { port: 4173, host: "0.0.0.0", allowedHosts: previewHosts },
  build: { target: "es2022", cssCodeSplit: false, chunkSizeWarningLimit: 900 },
});
