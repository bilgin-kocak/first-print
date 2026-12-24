/**
 * pnpm readme [--check] — regenerate the tables in README.md from
 * deployments/*.json, the files in fixtures/ and docs/costs.json, and
 * docs/LIVE_CAPTURE.md from the live deployment and ops/live/logs/.
 * --check changes nothing and exits 1 if either file is out of date (CI).
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Deployment } from "@first-print/chain";
import { type LogFile, renderLiveCapture } from "./live-capture";
import { DEMO_PATH, type Inputs, LIVE_PATH, costsBlock, renderBlocks, splice } from "./readme-blocks";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = <T>(rel: string): T | undefined => {
  const p = resolve(root, rel);
  return existsSync(p) ? (JSON.parse(readFileSync(p, "utf8")) as T) : undefined;
};

const inputs: Inputs = {
  fixtures: read<{ entries: Inputs["fixtures"] }>("fixtures/bea/index.json")!.entries,
  labor: read<{ entries: Inputs["labor"] }>("fixtures/labor/index.json")?.entries ?? [],
  demo: read<Deployment>(DEMO_PATH),
  live: read<Deployment>(LIVE_PATH),
  markets: read<Inputs["markets"]>("fixtures/markets/gdp-q3-2026.json")!,
  answers: read<Inputs["answers"]>("fixtures/markets/revised-answers.json")!,
  cancelled: read<Inputs["cancelled"]>("fixtures/markets/gdp-q3-2025.json")!,
  jobs: read<Inputs["jobs"]>("fixtures/markets/jobs-june-2025.json")!,
  totals: read<Inputs["totals"]>("fixtures/markets/kalshi-totals.json")!,
  onChain: read<Inputs["onChain"]>("fixtures/markets/polymarket-totals.json")!,
  treasury: read<Inputs["treasury"]>("fixtures/rules/us-tips.json")!,
  indices: read<Inputs["indices"]>("fixtures/rules/inflation-swaps.json")!,
  guide: read<Inputs["guide"]>("fixtures/rules/bls-price-adjustment.json")!,
  hedge: read<Inputs["hedge"]>("fixtures/third-party/stellar-hedge/source.json")!,
  feed: read<Inputs["feed"]>("fixtures/feeds/chainlink-us-gdp.json")!,
  revision: read<Inputs["revision"]>("fixtures/feeds/ampleforth-bea-revision.json")!,
  court: read<Inputs["court"]>("fixtures/cases/argentina-gdp-2013.json")!,
  examples: {
    note: readFileSync(resolve(root, "examples/note/src/lib.rs"), "utf8"),
    swap: readFileSync(resolve(root, "examples/swap/src/lib.rs"), "utf8"),
  },
  costs: read<NonNullable<Inputs["costs"]>>("docs/costs.json"),
};

const logDir = resolve(root, "ops/live/logs");
const logs: LogFile[] = existsSync(logDir)
  ? readdirSync(logDir)
      .filter((n) => n.endsWith(".log"))
      .map((name) => ({ name, text: readFileSync(resolve(logDir, name), "utf8") }))
  : [];

const outputs: Array<{ path: string; render: (before: string) => string }> = [
  { path: "README.md", render: (before) => splice(before, renderBlocks(inputs)) },
  { path: "docs/LIVE_CAPTURE.md", render: () => renderLiveCapture(inputs.live, logs) },
];

if (costsBlock(inputs).stale) console.warn("⚠️  docs/costs.json is from an earlier demo run: run `pnpm cost-report`.");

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
