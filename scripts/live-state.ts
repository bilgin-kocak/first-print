/** What the live deployment still waits for, read from its deployment file. */
import { settledOutcome, type Deployment, type MarketRecord } from "@first-print/chain";
import { SERIES } from "@first-print/core";

/** The release the live watch is for: BEA's third estimate of Q3 2026. */
export const AWAITED = {
  series: SERIES.US_REAL_GDP_SAAR.id,
  period: 20263,
  label: "THIRD",
} as const;

/**
 * Whether the oracle holds everything a release gives it. A GDP document also has the PCE price
 * index, for an oracle with that series.
 */
export function isRecorded(
  d: Deployment,
  r: { series: string; period: number; label: string },
): boolean {
  const prices = SERIES.US_PCE_PRICES_SAAR.id;
  const both = r.series === SERIES.US_REAL_GDP_SAAR.id && d.series?.some((s) => s.id === prices);
  return (both ? [r.series, prices] : [r.series]).every((id) =>
    d.vintages.some((v) => v.series === id && v.period === r.period && v.label === r.label),
  );
}

/** Settled, with every stake it owes paid out. A void market owes all of them. */
export function marketClosed(m: MarketRecord): boolean {
  const outcome = settledOutcome(m);
  if (!outcome) return false;
  const owed = m.bets.filter((b) => outcome === "VOID" || outcome === b.side.toUpperCase());
  return owed.every((b) => m.claims.some((c) => c.role === b.role));
}

/**
 * The markets a watch that ends at `until` has to see through. Those with a later deadline belong
 * to due.yml.
 */
export function watchedMarkets(d: Deployment, until: number): MarketRecord[] {
  return d.markets.filter((m) => m.resolve_by * 1000 <= until);
}

/**
 * When each watched market that is still open can be settled without the awaited record, in epoch
 * milliseconds.
 */
export function openDeadlines(d: Deployment, until: number): number[] {
  return watchedMarkets(d, until)
    .filter((m) => !marketClosed(m))
    .map((m) => m.resolve_by * 1000);
}

/**
 * True when a watch run would have nothing to do: every watched market is closed, and the record is
 * on chain or its window is over.
 */
export function watchIsDone(d: Deployment, until: number, now: number): boolean {
  return (isRecorded(d, AWAITED) || now >= until) && watchedMarkets(d, until).every(marketClosed);
}
