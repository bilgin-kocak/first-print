/** What the live deployment still waits for, read from its deployment file. */
import {
  isVersion,
  settledOutcome,
  versionName,
  type CoverRecord,
  type Deployment,
  type MarketRecord,
  type VersionKey,
} from "@first-print/chain";
import { SERIES } from "@first-print/core";

/** The release the live watch is for: BEA's third estimate of Q3 2026. */
export const AWAITED = {
  series: SERIES.US_REAL_GDP_SAAR.id,
  period: 20263,
  label: "THIRD",
} as const;

/**
 * The figures that one official release gives the oracle. A GDP document also has the PCE price
 * index, for an oracle with that series.
 */
function figuresOf(d: Deployment, { series, period, label }: VersionKey): VersionKey[] {
  const prices = SERIES.US_PCE_PRICES_SAAR.id;
  const both = series === SERIES.US_REAL_GDP_SAAR.id && d.series?.some((s) => s.id === prices);
  return (both ? [series, prices] : [series]).map((id) => ({ series: id, period, label }));
}

/** Recorded, and not thrown out after a challenge. */
const onRecord = (d: Deployment, f: VersionKey) =>
  d.vintages.some((v) => isVersion(f)(v) && !v.voided_tx);

/**
 * Those of them that the oracle still lacks. One that was thrown out after a challenge is among
 * them again. One that was skipped isn't, because it will never come.
 */
export function missingFigures(d: Deployment, r: VersionKey): VersionKey[] {
  return figuresOf(d, r).filter((f) => !d.skipped?.some(isVersion(f)) && !onRecord(d, f));
}

/**
 * The figures to skip because this release will never give them. One that was skipped already is
 * still among them, so that a run which was cut off can be repeated.
 */
export function figuresToSkip(d: Deployment, r: VersionKey): VersionKey[] {
  const figures = figuresOf(d, r).filter((f) => !onRecord(d, f));
  if (figures.length === 0)
    throw new Error(`${versionName(r)} is on record, so it can't be skipped`);
  return figures;
}

/** Settled, with every stake it owes paid out. A void market owes all of them. */
export function marketClosed(m: MarketRecord): boolean {
  const outcome = settledOutcome(m);
  if (!outcome) return false;
  const owed = m.bets.filter((b) => outcome === "VOID" || outcome === b.side.toUpperCase());
  return owed.every((b) => m.claims.some((c) => c.role === b.role));
}

/** Settled, with everything paid that it owes to our accounts. Visitors collect for themselves. */
export function coverClosed(c: CoverRecord): boolean {
  if (!c.settle) return false;
  const owed = c.settle.outcome === "Stood" ? [] : c.bought.map((b) => b.role);
  return [...owed, c.writer].every((role) => c.paid.some((p) => p.role === role));
}

export type Period = Pick<VersionKey, "series" | "period">;

/** The periods that these markets or offers of cover ask about, each once. */
export function periodsOf(asking: readonly Period[]): Period[] {
  const periods = new Map(
    asking.map(({ series, period }) => [`${series} ${period}`, { series, period }]),
  );
  return [...periods.values()];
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
  const recorded = missingFigures(d, AWAITED).length === 0;
  return (recorded || now >= until) && watchedMarkets(d, until).every(marketClosed);
}
