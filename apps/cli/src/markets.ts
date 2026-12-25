/**
 * fp markets: what the chain says about each market of a deployment, and what
 * the oracle answers to its question right now. The answer is worked out a
 * second time here, from the oracle's public records and the rules in
 * packages/core/src/policy.ts, so it doesn't rest on the contract's word.
 */
import type { Market } from "@first-print/bindings/market";
import type { PeriodState, Policy, Resolution } from "@first-print/bindings/oracle";
import {
  resolvePolicy,
  xlm,
  type Policy as MirrorPolicy,
  type Resolution as MirrorResolution,
} from "@first-print/core";
import { parsePolicy, type MarketRecord } from "@first-print/chain/records";

/** A contract enum as text: {tag: "Resolved", values: [{tag: "No"}]} → "Resolved(No)". */
export function enumText(v: unknown): string {
  if (v && typeof v === "object" && "tag" in v) {
    const { tag, values } = v as { tag: string; values?: unknown[] };
    return values?.length ? `${tag}(${values.map(enumText).join(", ")})` : tag;
  }
  return String(v);
}

/** The oracle's read functions, as `fp markets` uses them. */
export interface OracleReads {
  resolve(series: string, period: number, policy: Policy): Promise<Resolution>;
  period(series: string, period: number): Promise<PeriodState>;
  labels(series: string): Promise<string[]>;
  asOfGrace(): Promise<bigint>;
  /** When the latest ledger closed, in unix seconds. */
  now(): Promise<bigint>;
}

const mirrorPolicy = (p: Policy): MirrorPolicy =>
  p.tag === "FirstPrint"
    ? { kind: "FirstPrint" }
    : p.tag === "Label"
      ? { kind: "Label", label: p.values[0] }
      : { kind: "AsOf", t: p.values[0] };

const mirrorText = (r: MirrorResolution) =>
  r.kind === "Ready" ? `Ready(${r.value}, ${r.label}, ${r.releasedAt})` : r.kind;

/** The oracle's answer to a market's question, and the one that follows from its records. */
export async function answers(
  oracle: OracleReads,
  m: Pick<MarketRecord, "series" | "period" | "policy">,
): Promise<{ oracle: string; records: string }> {
  const policy = parsePolicy(m.policy);
  const ask = async () => {
    const [answer, state, labels, grace, now] = await Promise.all([
      oracle.resolve(m.series, m.period, policy),
      oracle.period(m.series, m.period),
      oracle.labels(m.series),
      oracle.asOfGrace(),
      oracle.now(),
    ]);
    const vintages = state.vintages.map((v) => ({
      label: v.input.label,
      value: v.input.value,
      releasedAt: v.input.released_at,
      finalizesAt: v.finalizes_at,
      status: v.status.tag,
    }));
    const own = resolvePolicy(
      { labels, skipped: state.skipped, vintages },
      mirrorPolicy(policy),
      now,
      grace,
    );
    return { oracle: enumText(answer), records: mirrorText(own) };
  };
  const first = await ask();
  // A ledger may close between two of these reads, and make a figure final. Then the next try
  // agrees.
  return first.oracle === first.records ? first : ask();
}

const time = (unix: number) => new Date(unix * 1000).toISOString();

/** The lines for one market, and whether the oracle's answer is the one that its records give. */
export async function describeMarket(
  m: MarketRecord,
  onChain: Pick<Market, "state" | "answer" | "yes_pool" | "no_pool">,
  oracle: OracleReads,
): Promise<{ lines: string[]; ok: boolean }> {
  const now = await answers(oracle, m);
  const ok = now.oracle === now.records;
  const settled =
    onChain.answer.tag === "Answered" ? `, settled on ${enumText(onChain.answer.values[0])}` : "";
  return {
    ok,
    lines: [
      `#${m.id} ${m.question}`,
      `    ${m.series} ${m.period} ${m.policy} ${m.cmp} ${m.threshold}; betting closes ${time(m.betting_closes_at)}, resolve by ${time(m.resolve_by)}`,
      `    state ${enumText(onChain.state)}${settled}, pools YES ${xlm(onChain.yes_pool)} XLM / NO ${xlm(onChain.no_pool)} XLM`,
      `    ${ok ? "✅" : "❌"} the oracle answers ${now.oracle} now; ${ok ? "its records give the same" : `its records give ${now.records}`}`,
    ],
  };
}
