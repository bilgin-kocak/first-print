/** The question a market asks ("was growth above 4.0%?") and how one oracle answer decides it. */
import type { Market } from "@first-print/bindings/market";
import type { Resolution } from "@first-print/bindings/oracle";
import { settledOutcome, type Outcome } from "@first-print/chain/records";
import { GDP, type Deployment } from "./data";
import type { Figure } from "./figures";

export type Cmp = "Gt" | "Gte";
export const CMP_WORDS: Record<Cmp, string> = { Gt: "above", Gte: "at least" };

/** `value cmp threshold`, as the market contract compares them. Both are at the series' scale. */
export function holds(value: bigint, cmp: Cmp, threshold: bigint): boolean {
  return cmp === "Gt" ? value > threshold : value >= threshold;
}

/** Where a question draws its line: "above 4.0%". The threshold is at the series' scale. */
export interface Line {
  cmp: Cmp;
  threshold: number;
}

/**
 * The question a period opens with: the roundest threshold that its versions, in release order,
 * fall on both sides of, compared so that the answer changes as often as it can.
 */
export function opening(values: readonly number[]): Line {
  const [low, high] = [Math.min(...values), Math.max(...values)];
  const round = [100, 50, 10, 5, 1].find((n) => Math.ceil(low / n) * n < high);
  // Every version is the same: any round number under it. `|| 0` turns −0 into 0.
  const threshold = (round ? Math.ceil(low / round) * round : Math.floor((low - 1) / 10) * 10) || 0;
  const flips = (cmp: Cmp) => {
    const answers = values.map((v) => holds(BigInt(v), cmp, BigInt(threshold)));
    return answers.filter((a, i) => i > 0 && a !== answers[i - 1]).length;
  };
  return { cmp: flips("Gte") > flips("Gt") ? "Gte" : "Gt", threshold };
}

/** The outcome of a question, or that it has none yet. */
export type Verdict = Outcome | "WAIT";

export const yesNo = (yes: boolean): Outcome => (yes ? "YES" : "NO");

/**
 * What a market does with the answer: Pending waits (and voids at its deadline), Unavailable voids.
 */
export function verdict(r: Resolution, cmp: Cmp, threshold: bigint): Verdict {
  if (r.tag === "Pending") return "WAIT";
  if (r.tag === "Unavailable") return "VOID";
  return yesNo(holds(r.values[0], cmp, threshold));
}

/** How a market stands, by its contract. */
export function verdictOf({ state }: Pick<Market, "state">): Verdict {
  if (state.tag === "Open") return "WAIT";
  return state.tag === "Void" ? "VOID" : yesNo(state.values[0].tag === "Yes");
}

/**
 * What a market settled on: the value, its label and its release time. Nothing if the oracle had no
 * final value for it.
 */
export function settledOn({ answer }: Pick<Market, "answer">) {
  return answer.tag === "Answered" && answer.values[0].tag === "Ready"
    ? answer.values[0].values
    : undefined;
}

export function resolutionCode(r: Resolution): string {
  return r.tag === "Ready" ? `Ready(${r.values.join(", ")})` : r.tag;
}

/** The end of a UTC day in unix seconds: "as of Nov 10" includes everything released on Nov 10. */
export function endOfDay(day: string): bigint {
  return BigInt(Date.parse(`${day}T23:59:59Z`) / 1000);
}

type Series = Figure["series"];

/** One version of a figure that the selected oracle has a record of. */
export interface KnownValue {
  label: string;
  value: number;
  releasedAt: number;
}

/**
 * What the oracle still holds: a version thrown out after a challenge has no value to settle on.
 */
const recorded = (d: Deployment, series: Series) =>
  d.vintages.filter((v) => v.series === series.id && !v.voided_tx);

/**
 * Values recorded on a deployment for one period, in release order. They place the marks on the
 * scale.
 */
export function knownValues(d: Deployment, series: Series, period: number): KnownValue[] {
  return series.labels.flatMap((label) => {
    const v = recorded(d, series)
      .filter((x) => x.period === period && x.label === label)
      .at(-1);
    return v ? [{ label, value: Number(v.value), releasedAt: v.released_at }] : [];
  });
}

/** Periods of a series with at least one version on the deployment's oracle, newest first. */
export function askablePeriods(d: Deployment, series: Series): number[] {
  return [...new Set(recorded(d, series).map((v) => v.period))].sort((a, b) => b - a);
}

/** The quarter that the examples ask about. */
export const EXAMPLE = 20263;

/** The question that a quarter's estimates of growth answer, if the oracle has any of them. */
export function growthQuestion(
  d: Deployment | undefined,
  period: number,
): (Line & { /** Whether they disagree on it. */ split: boolean }) | undefined {
  const values = d ? knownValues(d, GDP, period).map((k) => k.value) : [];
  if (values.length === 0) return undefined;
  const { cmp, threshold } = opening(values);
  const answers = new Set(values.map((v) => holds(BigInt(v), cmp, BigInt(threshold))));
  return { cmp, threshold, split: answers.size > 1 };
}

/** How the demo run's market on this question and this estimate settled, if it has one. */
export function testMarket(
  demo: Deployment | undefined,
  { period, label, cmp, threshold }: Line & { period: number; label: string },
): { outcome: Outcome; tx: string } | undefined {
  const policy = label === GDP.labels[0] ? "FirstPrint" : `Label(${label})`;
  const market = demo?.markets.find(
    (m) =>
      m.series === GDP.id &&
      m.period === period &&
      m.policy === policy &&
      m.cmp === cmp &&
      m.threshold === String(threshold),
  );
  const outcome = market && settledOutcome(market);
  const tx = market?.settle?.tx;
  return outcome && tx ? { outcome, tx } : undefined;
}
