/**
 * Download BEA's web page for every release whose PDF is in fixtures/bea/, and write fixtures/bea-html/index.json.
 * BEA ends the PDF in January 2027; these pages show that the web page gives the same figures. Needs network access.
 * Pages already on disk are kept unless --refresh is given, so re-running never silently swaps a fixture.
 *
 *   pnpm fetch:release-pages [--refresh]
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { sha256Hex } from "@first-print/core";
import { BEA_BASE, fetchWithRetry, readJson, repoRoot, writeJson } from "@first-print/watcher";
import type { ReleasePagesFile } from "./release-pages";

const PAGES: Readonly<Record<string, string>> = {
  "gdp1q25-adv": "2025/gross-domestic-product-1st-quarter-2025-advance-estimate",
  "gdp2q25-2nd": "2025/gross-domestic-product-2nd-quarter-2025-second-estimate-and-corporate-profits-preliminary",
  "gdp2q25-3rd": "2025/gross-domestic-product-2nd-quarter-2025-third-estimate-gdp-industry-corporate-profits",
  "gdp3q25-ini": "2025/gross-domestic-product-3rd-quarter-2025-initial-estimate-and-corporate-profits",
  "gdp3q25-updated": "2026/gross-domestic-product-3rd-quarter-2025-updated-estimate-gdp-industry-and-corporate",
  "gdp4q25-adv": "2026/gdp-advance-estimate-4th-quarter-and-year-2025",
  "gdp4q25-2nd": "2026/gdp-second-estimate-4th-quarter-and-year-2025",
  "gdp4q25-3rd": "2026/gdp-third-estimate-industries-corporate-profits-state-gdp-and-state-personal-income-4th",
  "gdp1q26-adv": "2026/gdp-advance-estimate-1st-quarter-2026",
  "gdp1q26-2nd": "2026/gdp-second-estimate-and-corporate-profits-1st-quarter-2026",
  "gdp1q26-3rd": "2026/gdp-third-estimate-industries-corporate-profits-state-gdp-and-state-personal-income-1st",
  "gdp2q26-adv": "2026/gdp-advance-estimate-2nd-quarter-2026",
  "gdp2q26-2nd": "2026/gdp-second-estimate-and-corporate-profits-2nd-quarter-2026",
  "gdp2q26-3rd": "2026/gdp-third-estimate-industries-corporate-profits-state-gdp-and-state-personal-income-2nd",
  "gdp3q26-adv": "2026/gdp-advance-estimate-3rd-quarter-2026",
  "gdp3q26-2nd": "2026/gdp-second-estimate-and-corporate-profits-3rd-quarter-2026",
};

const refresh = process.argv.includes("--refresh");
const dir = join(repoRoot(), "fixtures/bea-html");
const indexPath = join(dir, "index.json");
mkdirSync(dir, { recursive: true });
const known = existsSync(indexPath) ? readJson<ReleasePagesFile>(indexPath).entries : [];

const entries: ReleasePagesFile["entries"] = [];
for (const [release, path] of Object.entries(PAGES)) {
  const file = `${release}.html`;
  const old = known.find((e) => e.file === file);
  if (old && existsSync(join(dir, file)) && !refresh) {
    entries.push(old);
    continue;
  }
  const url = `${BEA_BASE}/news/${path}`;
  const res = await fetchWithRetry(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  writeFileSync(join(dir, file), bytes);
  entries.push({
    file,
    pdf: `${release}.pdf`,
    url,
    retrieved_at: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
    size: bytes.length,
    sha256: sha256Hex(bytes),
  });
  console.log(`downloaded ${url} (${bytes.length} bytes)`);
}

writeJson(indexPath, {
  description:
    "BEA's web page for each release in fixtures/bea/, byte for byte. `pnpm verify:fixtures` checks each hash and that the page gives the same figures as the PDF. No Commerce memo covers these pages.",
  generated_by: "scripts/fetch-release-pages.ts",
  entries,
} satisfies ReleasePagesFile);
console.log(`wrote ${indexPath} (${entries.length} pages)`);
