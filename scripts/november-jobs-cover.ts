/**
 * The live offer of cover on a figure that hasn't been revised yet (PLAN C43): November 2026's
 * jobs. Anyone can buy until a minute before the first revision, and due.ts settles it.
 */
import type { CoverSpec } from "@first-print/chain";
import { SERIES, unixSeconds } from "@first-print/core";
import type { Release } from "./next-markets";

const { id: series, scale } = SERIES.US_PAYEMS_CHG;
const period = 202611;

/** Out on Dec 4, 2026: 6,000 jobs lost, so Kalshi paid NO on "above 0". */
export const NOVEMBER_JOBS: Release = {
  series,
  period,
  label: "FIRST",
  released_at: "2026-12-04T13:30:00Z",
};

const label = (name: string) => ({ tag: "Label" as const, values: [name] as const });
const DAY = 86_400;

/**
 * The price is how often a later figure changed an answer this close to its line, 27 times in 54
 * (fixtures/markets/revised-answers.json). The offer waits a week for the last figure, as the
 * markets do, then gives the buyers their price back.
 */
export function novemberJobsCover(writer: string, releases: readonly Release[]): CoverSpec {
  const outAt = (l: string) => {
    const r = releases.find((x) => x.series === series && x.period === period && x.label === l);
    if (!r) throw new Error(`the schedule has no ${series} ${period} ${l}`);
    return unixSeconds(r.released_at);
  };
  return {
    name: "november-2026-jobs",
    question: "Did the US add jobs in November 2026?",
    series,
    period,
    cmp: "Gt",
    threshold: 0n,
    scale,
    paidOn: label(NOVEMBER_JOBS.label),
    later: [label("REV1"), label("REV2")],
    writer,
    // Thirty visitors at 100 XLM each.
    limit: 30_000_000_000n,
    priceBps: 5_000n,
    salesCloseAt: BigInt(outAt("REV1") - 60),
    fallbackAt: BigInt(outAt("REV2") + 7 * DAY),
  };
}
