import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Relative base so the same build works on GitHub Pages sub-paths and on custom domains.
// The host lists only matter for local previews (the sandbox proxies them under *.e2b.app); the deployed site on
// GitHub Pages is served by a static host and never goes through this server.
const allowedHosts = ["localhost", "127.0.0.1", ".e2b.app", ".arena.ai"];
export default defineConfig({
  base: "./",
  plugins: [react(), tailwindcss()],
  server: { allowedHosts },
  preview: { allowedHosts, host: "0.0.0.0", port: 4174, strictPort: true },
});
