/**
 * pnpm readme [--check] — regenerate the tables in README.md and in
 * docs/EVIDENCE.md, EXAMPLES.md and DEPLOYMENTS.md from deployments/*.json,
 * the files in fixtures/ and docs/costs.json, and docs/LIVE_CAPTURE.md from
 * the live deployment and ops/live/logs/. --check changes nothing and exits 1
 * if one of them is out of date (CI).
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { costsBlock } from "./docs/deployments";
import { DOCUMENTS, renderDocument } from "./docs/documents";
import { readInputs } from "./docs/inputs";
import { type LogFile, renderLiveCapture } from "./live-capture";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const inputs = readInputs(root);

const logDir = resolve(root, "ops/live/logs");
const logs: LogFile[] = existsSync(logDir)
  ? readdirSync(logDir)
      .filter((n) => n.endsWith(".log"))
      .map((name) => ({ name, text: readFileSync(resolve(logDir, name), "utf8") }))
  : [];

const outputs: Array<{ path: string; render: (before: string) => string }> = [
  ...Object.keys(DOCUMENTS).map((path) => ({
    path,
    render: (before: string) => renderDocument(path, before, inputs),
  })),
  { path: "docs/LIVE_CAPTURE.md", render: () => renderLiveCapture(inputs.live, logs) },
];

if (costsBlock(inputs).stale)
  console.warn("⚠️  docs/costs.json is from an earlier demo run: run `pnpm cost-report`.");

const check = process.argv.includes("--check");
let stale = 0;
for (const o of outputs) {
  const path = resolve(root, o.path);
  const before = existsSync(path) ? readFileSync(path, "utf8") : "";
  const after = o.render(before);
  if (after === before) {
    console.log(`✅ ${o.path} is up to date.`);
  } else if (check) {
    console.error(`❌ ${o.path} is out of date: run \`pnpm readme\` and commit the result.`);
    stale++;
  } else {
    writeFileSync(path, after);
    console.log(`${o.path} regenerated.`);
  }
}
if (stale) process.exit(1);
