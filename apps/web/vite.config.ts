import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
const testing = process.env.SYNCHARBOR_BROWSER === "1";
const server = {
  host: "127.0.0.1",
  port: testing ? 4417 : 4317,
  strictPort: true,
  proxy: {
    "/api/v1/collaboration": {
      target: testing ? "ws://127.0.0.1:4418" : "ws://127.0.0.1:4318",
      ws: true,
    },
    "/api/v1/": testing ? "http://127.0.0.1:4418" : "http://127.0.0.1:4318",
  },
};
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server,
  preview: {
    ...server,
    headers: {
      "Content-Security-Policy":
        "default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
    },
  },
});
