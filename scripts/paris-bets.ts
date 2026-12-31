/**
 * Bets on the two days on which the thermometer at a Paris airport jumped, each settled on both of
 * the day's official numbers (examples/aid). The house puts in the same money for each number.
 */
import type { AidSpec } from "@first-print/chain";
import { SERIES } from "@first-print/core";

const PARIS = SERIES.PAR_HIGH_TEMP_C;

/** “Did it reach 20 °C?”, in tenths of a degree. */
export const LINE = 200n;
/** What the bettor gets for each number that reaches the line, in stroops: 100 XLM. */
export const STAKE = 1_000_000_000n;

/** `source` is the contract that the bet asks for the numbers. */
export const parisBet = (period: number, source: string, fallbackAt: bigint): AidSpec => ({
  name: `paris-${period}`,
  source,
  series: PARIS.id,
  period,
  cmp: "Gte",
  scale: PARIS.scale,
  parts: PARIS.labels.map((label) => ({
    on: [{ tag: "Label", values: [label] }],
    threshold: LINE,
    amount: STAKE,
  })),
  fund: "bettor-no",
  people: ["bettor-yes"],
  fallbackAt,
});
