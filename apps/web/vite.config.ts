/// <reference types="vitest/config" />
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

const webDir = dirname(fileURLToPath(import.meta.url));
const root = resolve(webDir, "../..");
const beaDir = join(root, "fixtures/bea");

/**
 * Serves the committed BEA PDFs at `pdf/<file>` in dev and copies them into
 * the build, so "Verify in your browser" hashes exactly the bytes in the repo.
 * BEA's own server sends no CORS headers, so the browser can't fetch from it.
 */
function beaPdfs(): Plugin {
  const files = () => readdirSync(beaDir).filter((f) => f.endsWith(".pdf"));
  return {
    name: "first-print-bea-pdfs",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const m = /\/pdf\/([\w.-]+\.pdf)$/.exec(req.url?.split("?")[0] ?? "");
        if (!m?.[1] || !files().includes(m[1])) return next();
        res.setHeader("content-type", "application/pdf");
        res.end(readFileSync(join(beaDir, m[1])));
      });
    },
    generateBundle() {
      for (const f of files()) {
        this.emitFile({
          type: "asset",
          fileName: `pdf/${f}`,
          source: readFileSync(join(beaDir, f)),
        });
      }
    },
  };
}

export default defineConfig({
  // Relative asset URLs, so the build works under any path (GitHub Pages serves it under /<repo>/).
  base: "./",
  plugins: [react(), beaPdfs()],
  // The only static files are the logo, which is also the favicon, and the link preview
  // (docs/brand).
  publicDir: resolve(root, "docs/brand"),
  build: {
    rollupOptions: { input: ["index.html", "more.html"].map((page) => join(webDir, page)) },
    // Most of the script that both pages share is the Stellar SDK and React, and they need both to
    // ask their first question.
    chunkSizeWarningLimit: 2048,
  },
  test: {
    name: "web",
    environment: "jsdom",
    setupFiles: ["test/setup.ts"],
    include: ["test/**/*.test.{ts,tsx}"],
  },
});
