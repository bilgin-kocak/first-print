/**
 * The question that the page opens with: one quarter's growth, a line, and the two official
 * estimates that answer it differently. The figures come from BEA's documents and the settled
 * markets from the demo run.
 */
import type { Outcome } from "@first-print/chain/records";
import type { Bet } from "./both-ways";
import { GDP, release, type Deployment, type FixtureDoc } from "./data";
import { scaled } from "./format";
import { EXAMPLE, holds, testMarket, yesNo } from "./question";

export const QUESTION = { period: EXAMPLE, cmp: "Gt", threshold: 40 } as const;
export const THRESHOLD = `${scaled(BigInt(QUESTION.threshold), GDP.scale)}%`;

/** The same question to a contract that pays from a line upwards: "above 4.0" is "at least 4.1". */
export const GROWTH_BET: Bet = {
  series: GDP,
  period: QUESTION.period,
  labels: ["ADV", "SECOND"],
  line: BigInt(QUESTION.threshold + 1),
};

interface HeadlineSide {
  label: string;
  value: string;
  doc: FixtureDoc;
  outcome: Outcome;
  /** The settlement of the demo market that names this estimate, when the build has one. */
  settleTx?: string;
}

export function headline(demo: Deployment | undefined): HeadlineSide[] {
  return GROWTH_BET.labels.map((label) => {
    const doc = release(QUESTION.period, label)!;
    const value = BigInt(doc.extraction.value!);
    const outcome = yesNo(holds(value, QUESTION.cmp, BigInt(QUESTION.threshold)));
    const settleTx = testMarket(demo, { ...QUESTION, label })?.tx;
    return { label, value: scaled(value, GDP.scale), doc, outcome, settleTx };
  });
}
