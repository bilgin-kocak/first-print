/**
 * pnpm readme [--check] — regenerate the tables in README.md from
 * deployments/*.json, fixtures/bea/index.json and docs/costs.json.
 * --check changes nothing and exits 1 if README.md is out of date (CI).
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Deployment } from "@first-print/chain";
import { DEMO_PATH, type Inputs, LIVE_PATH, costsBlock, renderBlocks, splice } from "./readme-blocks";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = <T>(rel: string): T | undefined => {
  const p = resolve(root, rel);
  return existsSync(p) ? (JSON.parse(readFileSync(p, "utf8")) as T) : undefined;
};

const inputs: Inputs = {
  fixtures: read<{ entries: Inputs["fixtures"] }>("fixtures/bea/index.json")!.entries,
  demo: read<Deployment>(DEMO_PATH),
  live: read<Deployment>(LIVE_PATH),
  costs: read<NonNullable<Inputs["costs"]>>("docs/costs.json"),
};

const path = resolve(root, "README.md");
const before = readFileSync(path, "utf8");
const after = splice(before, renderBlocks(inputs));

if (costsBlock(inputs).stale) console.warn("⚠️  docs/costs.json is from an earlier demo run: run `pnpm cost-report`.");

if (process.argv.includes("--check")) {
  if (after !== before) {
    console.error("❌ README.md is out of date: run `pnpm readme` and commit the result.");
    process.exit(1);
  }
  console.log("✅ README.md tables match the deployment files.");
} else if (after !== before) {
  writeFileSync(path, after);
  console.log("README.md tables updated.");
} else {
  console.log("README.md tables already up to date.");
}
