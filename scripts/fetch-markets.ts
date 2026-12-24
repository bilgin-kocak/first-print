/**
 * Record how two public prediction markets settled Q3 2026 GDP, from their own
 * APIs, into fixtures/markets/gdp-q3-2026.json. The README and the web app
 * quote that file. Needs network access; needs no account.
 *
 *   pnpm fetch:markets
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { repoRoot } from "@first-print/watcher";
import { type KalshiMarket, type MarketEvidence, type PolymarketEvent, toEvidence } from "./market-evidence";

// Kalshi moves settled markets from /markets/ to /historical/markets/.
const KALSHI = "https://api.elections.kalshi.com/trade-api/v2/historical/markets/KXGDP-26OCT30-T4.0";
const POLYMARKET = "https://gamma-api.polymarket.com/events?slug=us-gdp-growth-in-q3-2026-20260730144539767";

const get = <T>(url: string): T =>
  JSON.parse(execFileSync("curl", ["-sS", "--fail-with-body", "--max-time", "30", "--retry", "3", url], { encoding: "utf8" })) as T;

const evidence: MarketEvidence = toEvidence(
  { url: KALSHI, body: get<{ market: KalshiMarket }>(KALSHI).market },
  { url: POLYMARKET, body: get<PolymarketEvent[]>(POLYMARKET)[0] },
  new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
);
const dir = join(repoRoot(), "fixtures/markets");
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, "gdp-q3-2026.json"), `${JSON.stringify(evidence, null, 2)}\n`);
console.log(`Kalshi ${evidence.kalshi.ticker}: ${evidence.kalshi.result} at ${evidence.kalshi.expiration_value}, ${evidence.kalshi.volume_contracts} contracts`);
console.log(`Polymarket ${evidence.polymarket.slug}: "${evidence.polymarket.outcome}", ${evidence.polymarket.volume_usd} USD`);
