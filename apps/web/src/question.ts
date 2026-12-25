/** The question a market asks ("was growth above 4.0%?") and how one oracle answer decides it. */
import type { Market } from "@first-print/bindings/market";
import type { Resolution } from "@first-print/bindings/oracle";
import { settledOutcome, type Outcome } from "@first-print/chain/records";
import { DEPLOYMENTS, GDP, release, type Deployment, type FixtureDoc } from "./data";
import type { Figure } from "./figures";
import { scaled } from "./format";

export type Cmp = "Gt" | "Gte";
export const CMP_WORDS: Record<Cmp, string> = { Gt: "above", Gte: "at least" };

/** `value cmp threshold`, as the market contract compares them. Both are at the series' scale. */
export function holds(value: bigint, cmp: Cmp, threshold: bigint): boolean {
  return cmp === "Gt" ? value > threshold : value >= threshold;
}

/**
 * The question a period opens with: the roundest threshold that its versions, in release order,
 * fall on both sides of, compared so that the answer changes as often as it can.
 */
export function opening(values: readonly number[]): { cmp: Cmp; threshold: number } {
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
const standing = (d: Deployment, series: Series) =>
  d.vintages.filter((v) => v.series === series.id && !v.voided_tx);

/**
 * Values recorded on a deployment for one period, in release order. They place the marks on the
 * scale.
 */
export function knownValues(d: Deployment, series: Series, period: number): KnownValue[] {
  return series.labels.flatMap((label) => {
    const v = standing(d, series)
      .filter((x) => x.period === period && x.label === label)
      .at(-1);
    return v ? [{ label, value: Number(v.value), releasedAt: v.released_at }] : [];
  });
}

/** Periods of a series with at least one version on the deployment's oracle, newest first. */
export function askablePeriods(d: Deployment, series: Series): number[] {
  return [...new Set(standing(d, series).map((v) => v.period))].sort((a, b) => b - a);
}

interface HeadlineSide {
  label: string;
  value: string;
  doc: FixtureDoc;
  outcome: Outcome;
  /** The demo market that settled this way on testnet, when the build has one. */
  settleTx?: string;
}

export const HEADLINE = { period: 20263, cmp: "Gt" as Cmp, threshold: 40n };

/**
 * The two sides of the page's opening example, from BEA's documents and the demo run's settled
 * markets.
 */
export function headline(deployments: readonly Deployment[] = DEPLOYMENTS): HeadlineSide[] {
  const demo = deployments.find((d) => d.kind === "demo");
  return [
    { label: "ADV", policy: "FirstPrint" },
    { label: "SECOND", policy: "Label(SECOND)" },
  ].flatMap(({ label, policy }) => {
    const doc = release(HEADLINE.period, label);
    if (!doc?.extraction.value) return [];
    const value = BigInt(doc.extraction.value);
    const outcome = yesNo(holds(value, HEADLINE.cmp, HEADLINE.threshold));
    const market = demo?.markets.find(
      (m) =>
        m.series === GDP.id &&
        m.period === HEADLINE.period &&
        m.policy === policy &&
        m.cmp === HEADLINE.cmp &&
        m.threshold === String(HEADLINE.threshold) &&
        settledOutcome(m) === outcome,
    );
    return [{ label, value: scaled(value, GDP.scale), doc, outcome, settleTx: market?.settle?.tx }];
  });
}
