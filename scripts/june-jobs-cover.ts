/** The offer of cover that the demo and the live deployment both sell and settle. */
import type { CoverSpec } from "@first-print/chain";
import { SERIES } from "@first-print/core";

/** What is covered, in stroops: 100 XLM. */
export const COVERED = 1_000_000_000n;

/**
 * June 2025's jobs: the first figure was 147,000 and Kalshi paid YES on "above 100,000". The price
 * is how often a later figure changed an answer this close to its line, 18 times in 54
 * (fixtures/markets/revised-answers.json).
 */
export const juneJobsCover = (writer: string, until: bigint): CoverSpec => ({
  name: "june-2025-jobs",
  question: "Did the US add more than 100,000 jobs in June 2025?",
  series: SERIES.US_PAYEMS_CHG.id,
  period: 202506,
  cmp: "Gt",
  threshold: 100n,
  scale: SERIES.US_PAYEMS_CHG.scale,
  paidOn: { tag: "FirstPrint", values: undefined },
  later: ["REV1", "REV2"].map((label) => ({ tag: "Label", values: [label] })),
  writer,
  limit: COVERED,
  priceBps: 3_300n,
  salesCloseAt: until,
  fallbackAt: until,
});
