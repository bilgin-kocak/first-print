/** What the live deployment still waits for, read from its deployment file. */
import type { Deployment, MarketRecord } from "@first-print/chain";
import { SERIES } from "@first-print/core";

/** The release the live watch is for: BEA's third estimate of Q3 2026. */
export const AWAITED = { series: SERIES.US_REAL_GDP_SAAR.id, period: 20263, label: "THIRD" } as const;

/** Settled, with every stake it owes paid out. A void market owes all of them. */
export function marketClosed(m: MarketRecord): boolean {
  const state = m.settle?.state;
  if (!state) return false;
  const owed = m.bets.filter((b) => state.includes("Void") || state.includes(b.side));
  return owed.every((b) => m.claims.some((c) => c.role === b.role));
}

/** The markets a watch that ends at `until` has to see through. Those with a later deadline belong to due.yml. */
export function watchedMarkets(d: Deployment, until: number): MarketRecord[] {
  return d.markets.filter((m) => m.resolve_by * 1000 <= until);
}

/** When each watched market that is still open can be settled without the awaited record, in epoch milliseconds. */
export function openDeadlines(d: Deployment, until: number): number[] {
  return watchedMarkets(d, until)
    .filter((m) => !marketClosed(m))
    .map((m) => m.resolve_by * 1000);
}

/** True when a watch run would have nothing to do: every watched market is closed, and the record is on chain or its window is over. */
export function watchIsDone(d: Deployment, until: number, now: number): boolean {
  const recorded = d.vintages.some((v) => v.series === AWAITED.series && v.period === AWAITED.period && v.label === AWAITED.label);
  return (recorded || now >= until) && watchedMarkets(d, until).every(marketClosed);
}
