/** The question a market asks ("was growth above 4.0%?") and how one oracle answer decides it. */
import type { Policy, Resolution } from "@first-print/bindings/oracle";
import { DEPLOYMENTS, GDP, release, scaled, type Deployment, type FixtureDoc, type MarketRecord } from "./data";
import type { Figure } from "./figures";

export type Cmp = "Gt" | "Gte";
export const CMP_WORDS: Record<Cmp, string> = { Gt: "above", Gte: "at least" };

/** `value cmp threshold`, as the market contract compares them. Both are at the series' scale. */
export function holds(value: bigint, cmp: Cmp, threshold: bigint): boolean {
  return cmp === "Gt" ? value > threshold : value >= threshold;
}

/**
 * The question a period opens with: the roundest threshold that its versions, in release order, fall on both sides of,
 * compared so that the answer changes as often as it can.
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

export type Verdict = "YES" | "NO" | "WAIT" | "VOID";

/** What a market does with the answer: Pending waits (and voids at its deadline), Unavailable voids. */
export function verdict(r: Resolution, cmp: Cmp, threshold: bigint): Verdict {
  if (r.tag === "Pending") return "WAIT";
  if (r.tag === "Unavailable") return "VOID";
  return holds(r.values[0], cmp, threshold) ? "YES" : "NO";
}

/** How a market settled, as the run that settled it recorded. */
export function settledAs(m: MarketRecord): "YES" | "NO" | "VOID" | undefined {
  if (!m.settle) return undefined;
  const state = JSON.parse(m.settle.state) as { tag: string; values?: Array<{ tag: string }> };
  if (state.tag === "Void") return "VOID";
  return state.values?.[0]?.tag === "Yes" ? "YES" : "NO";
}

export function policyCode(p: Policy): string {
  if (p.tag === "FirstPrint") return "FirstPrint";
  return `${p.tag}(${p.values[0]})`;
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

/** What the oracle still holds: a version thrown out after a challenge has no value to settle on. */
const standing = (d: Deployment, series: Series) => d.vintages.filter((v) => v.series === series.id && !v.voided_tx);

/** Values recorded on a deployment for one period, in release order. They place the marks on the scale. */
export function knownValues(d: Deployment, series: Series, period: number): KnownValue[] {
  return series.labels.flatMap((label) => {
    const v = standing(d, series).filter((x) => x.period === period && x.label === label).at(-1);
    return v ? [{ label, value: Number(v.value), releasedAt: v.released_at }] : [];
  });
}

/** Periods of a series with at least one version on the deployment's oracle, newest first. */
export function askablePeriods(d: Deployment, series: Series): number[] {
  return [...new Set(standing(d, series).map((v) => v.period))].sort((a, b) => b - a);
}

export interface HeadlineSide {
  label: string;
  value: string;
  doc: FixtureDoc;
  yes: boolean;
  /** The demo market that settled this way on testnet, when the build has one. */
  settleTx?: string;
}

export const HEADLINE = { period: 20263, cmp: "Gt" as Cmp, threshold: 40n };

/** The two sides of the page's opening example, from BEA's documents and the demo run's settled markets. */
export function headline(deployments: readonly Deployment[] = DEPLOYMENTS): HeadlineSide[] {
  const demo = deployments.find((d) => d.kind === "demo");
  return [
    { label: "ADV", policy: "FirstPrint" },
    { label: "SECOND", policy: "Label(SECOND)" },
  ].flatMap(({ label, policy }) => {
    const doc = release(HEADLINE.period, label);
    if (!doc?.extraction.value) return [];
    const yes = holds(BigInt(doc.extraction.value), HEADLINE.cmp, HEADLINE.threshold);
    const market = demo?.markets.find(
      (m) =>
        m.series === GDP.id &&
        m.period === HEADLINE.period &&
        m.policy === policy &&
        m.cmp === HEADLINE.cmp &&
        m.threshold === String(HEADLINE.threshold) &&
        m.settle?.state.includes(yes ? '"Yes"' : '"No"'),
    );
    return [{ label, value: scaled(doc.extraction.value, GDP.scale), doc, yes, settleTx: market?.settle?.tx }];
  });
}
