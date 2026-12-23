import react from "@vitejs/plugin-react";
import { readFileSync, writeFileSync } from "node:fs";
import { defineConfig, type Plugin } from "vite";

// The door scanner has to open with no network, so the service worker gets the full asset list.
function precache(): Plugin {
  return {
    name: "precache",
    writeBundle(_, bundle) {
      const files = Object.keys(bundle).filter((f) => !f.endsWith(".map") && !/-(latin-ext|devanagari)-|\.woff$/.test(f));
      const version = files.join().split("").reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7);
      const sw = readFileSync("src/sw.js", "utf8").replace("__FILES__", JSON.stringify(["/", ...files.map((f) => "/" + f)])).replace("__VERSION__", String(version));
      writeFileSync("dist/sw.js", sw);
    },
  };
}

export default defineConfig({
  plugins: [react(), precache()],
  // Inlined fonts would be blocked by the page's security policy.
  build: { assetsInlineLimit: 0 },
  server: { proxy: { "/api": "http://127.0.0.1:3300" } },
  test: { include: ["src/**/*.test.ts"] },
} as any);
