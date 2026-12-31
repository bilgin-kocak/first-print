/// <reference types="vitest/config" />
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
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
  // One script of 1.2 MB, 310 kB compressed. Most of it is the Stellar SDK and React, and the page
  // needs both to ask its first question.
  build: { chunkSizeWarningLimit: 2048 },
  test: {
    name: "web",
    environment: "jsdom",
    setupFiles: ["test/setup.ts"],
    include: ["test/**/*.test.{ts,tsx}"],
  },
});
