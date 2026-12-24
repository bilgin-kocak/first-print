/**
 * Markets on figures that aren't out yet (PLAN C33), and what the hourly job
 * behind them (.github/workflows/due.yml) still has to put on the oracle.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Deployment, MarketSpec } from "@first-print/chain";
import { SERIES } from "@first-print/core";
import { marketClosed } from "./live-state";

/** One entry of fixtures/schedule/next.json: an official release that a market waits for. */
export interface Release {
  series: string;
  period: number;
  label: string;
  released_at: string;
}

export const SCHEDULE_PATH = "fixtures/schedule/next.json";

export function loadSchedule(root: string, path = SCHEDULE_PATH): Release[] {
  return (JSON.parse(readFileSync(resolve(root, path), "utf8")) as { releases: Release[] }).releases;
}

const DAY = 86_400;
const unix = (iso: string) => Date.parse(iso) / 1000;
/** Ours, the same on both sides, so that the first person to bet has something to win. Their bets make the odds. */
const START = 500_000_000n;

/**
 * One question under two rules. Both markets close a minute before the first figure is out, so the gap between their
 * odds is what the bettors expect the revision to change. Each waits a week for its figure, then refunds everyone.
 */
export function pair(
  q: { name: string; question: string; scale: number; threshold: bigint },
  first: Release,
  revised: Release,
): MarketSpec[] {
  const common = {
    question: q.question,
    series: first.series,
    period: first.period,
    cmp: "Gt" as const,
    threshold: q.threshold,
    scale: q.scale,
    bettingClosesAt: BigInt(unix(first.released_at) - 60),
    bets: [
      { role: "bettor-yes" as const, side: "Yes" as const, amount: START },
      { role: "bettor-no" as const, side: "No" as const, amount: START },
    ],
  };
  const deadline = (r: Release) => BigInt(unix(r.released_at) + 7 * DAY);
  return [
    { ...common, name: `${q.name}-first`, policy: { tag: "FirstPrint", values: undefined }, resolveBy: deadline(first) },
    { ...common, name: `${q.name}-revised`, policy: { tag: "Label", values: [revised.label] }, resolveBy: deadline(revised) },
  ];
}

/** The four live markets: December's jobs report and fourth-quarter growth, each on its first figure and on the next one. */
export function nextMarkets(releases: readonly Release[]): MarketSpec[] {
  const release = (series: string, label: string) => {
    const r = releases.find((x) => x.series === series && x.label === label);
    if (!r) throw new Error(`the schedule has no ${series} ${label}`);
    return r;
  };
  const { US_PAYEMS_CHG: jobs, US_REAL_GDP_SAAR: growth } = SERIES;
  return [
    ...pair(
      { name: "us-jobs-2026-12-gt-75", question: "Did the US add more than 75,000 jobs in December 2026?", scale: jobs.scale, threshold: 75n },
      release(jobs.id, "FIRST"),
      release(jobs.id, "REV1"),
    ),
    ...pair(
      { name: "us-gdp-2026q4-gt-1.5", question: "Was Q4 2026 US real GDP growth above 1.5%?", scale: growth.scale, threshold: 15n },
      release(growth.id, "ADV"),
      release(growth.id, "SECOND"),
    ),
  ];
}

/** Figures that are out by `now`, that an open market waits for, and that the oracle doesn't hold yet. Oldest first: it takes them in order. */
export function dueReleases(d: Deployment, releases: readonly Release[], now: number): Release[] {
  const same = (r: Release) => (x: { series: string; period: number }) => x.series === r.series && x.period === r.period;
  return releases
    .filter((r) => Date.parse(r.released_at) <= now)
    .filter((r) => !d.vintages.some((v) => same(r)(v) && v.label === r.label))
    .filter((r) => d.markets.some((m) => same(r)(m) && !marketClosed(m)))
    .sort((a, b) => a.released_at.localeCompare(b.released_at));
}
