/** Markets on figures that aren't out yet (PLAN C33). The hourly job behind them is due.ts. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { MarketSpec } from "@first-print/chain";
import { SERIES, unixSeconds } from "@first-print/core";

/** One entry of fixtures/schedule/next.json: an official release that a market waits for. */
export interface Release {
  series: string;
  period: number;
  label: string;
  released_at: string;
}

export const SCHEDULE_PATH = "fixtures/schedule/next.json";

export function loadSchedule(root: string, path = SCHEDULE_PATH): Release[] {
  return (JSON.parse(readFileSync(resolve(root, path), "utf8")) as { releases: Release[] })
    .releases;
}

const DAY = 86_400;
/**
 * Ours, the same on both sides, so that the first person to bet has something to win. Their bets
 * make the odds.
 */
const START = 500_000_000n;

/** A question on one figure, with the two versions that can answer it. */
export interface Question {
  name: string;
  question: string;
  series: string;
  period: number;
  scale: number;
  threshold: bigint;
  bettingClosesAt: bigint;
  /** Each version's own deadline: without the figure by then, everybody gets their stake back. */
  first: { resolveBy: bigint };
  revised: { label: string; resolveBy: bigint };
}

/**
 * One question under two rules. Betting on both ends at the same moment, before the first figure is
 * out, so the gap between their odds is what the bettors expect the revision to change.
 */
export function pair({ name, first, revised, ...question }: Question): MarketSpec[] {
  const common = {
    ...question,
    cmp: "Gt" as const,
    bets: [
      { role: "bettor-yes" as const, side: "Yes" as const, amount: START },
      { role: "bettor-no" as const, side: "No" as const, amount: START },
    ],
  };
  return [
    {
      ...common,
      name: `${name}-first`,
      policy: { tag: "FirstPrint", values: undefined },
      resolveBy: first.resolveBy,
    },
    {
      ...common,
      name: `${name}-revised`,
      policy: { tag: "Label", values: [revised.label] },
      resolveBy: revised.resolveBy,
    },
  ];
}

/** Betting ends a minute before the first figure is out. Each market waits a week for its own. */
const between = (first: Release, revised: Release) => {
  const deadline = (r: Release) => BigInt(unixSeconds(r.released_at) + 7 * DAY);
  return {
    series: first.series,
    period: first.period,
    bettingClosesAt: BigInt(unixSeconds(first.released_at) - 60),
    first: { resolveBy: deadline(first) },
    revised: { label: revised.label, resolveBy: deadline(revised) },
  };
};

/**
 * The four live markets: December's jobs report and fourth-quarter growth, each on its first figure
 * and on the next one.
 */
export function nextMarkets(releases: readonly Release[]): MarketSpec[] {
  const release = (series: string, label: string) => {
    const r = releases.find((x) => x.series === series && x.label === label);
    if (!r) throw new Error(`the schedule has no ${series} ${label}`);
    return r;
  };
  const { US_PAYEMS_CHG: jobs, US_REAL_GDP_SAAR: growth } = SERIES;
  return [
    ...pair({
      name: "us-jobs-2026-12-gt-75",
      question: "Did the US add more than 75,000 jobs in December 2026?",
      scale: jobs.scale,
      threshold: 75n,
      ...between(release(jobs.id, "FIRST"), release(jobs.id, "REV1")),
    }),
    ...pair({
      name: "us-gdp-2026q4-gt-1.5",
      question: "Was Q4 2026 US real GDP growth above 1.5%?",
      scale: growth.scale,
      threshold: 15n,
      ...between(release(growth.id, "ADV"), release(growth.id, "SECOND")),
    }),
  ];
}
