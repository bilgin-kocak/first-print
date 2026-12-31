/**
 * Storm aid on two official figures: the storms on record, the plans a fund can choose, and what
 * each figure decides. The contract (examples/aid) works the same out on testnet: send-aid.ts.
 */
import type { Policy } from "@first-print/bindings/oracle";
import { isVersion } from "@first-print/chain/records";
import bond from "../../../fixtures/cases/mexico-storm-bond-2015.json";
import { STORMS, STORM_DOCS, firstOut, stormOf, type Deployment, type StormDoc } from "./data";

/** In mb. Mexico's storm bond of 2012 paid in full at this pressure or a lower one. */
export const LINE = BigInt(bond.all_up_to_mb);
export const FAMILIES = 10;
/** What the fund sets aside for each family. USDC and XLM both have seven decimals. */
export const EACH = 20n * 10_000_000n;
export const TOTAL = EACH * BigInt(FAMILIES);

/** The bulletin of the day, and the final report months later. */
export type Print = "first" | "final";

/** The version of the series that each of them is, and how a contract asks for it. */
export const VERSION: Record<Print, { label: string; policy: Policy }> = {
  first: { label: "UPDATE", policy: { tag: "FirstPrint", values: undefined } },
  final: { label: "REPORT", policy: { tag: "Label", values: ["REPORT"] } },
};

export interface Storm extends Record<Print, StormDoc> {
  period: number;
  name: string;
  year: number;
  /** When the final report first came out. */
  reported: string;
}

/** The storms whose two figures the deployment has recorded, oldest first. */
export function storms(d: Deployment | undefined): Storm[] {
  const doc = (period: number, print: Print) => {
    const { label } = VERSION[print];
    return d?.vintages.some(isVersion({ series: STORMS.id, period, label }))
      ? STORM_DOCS.find((s) => s.period === period && s.label === label)
      : undefined;
  };
  return [...new Set(STORM_DOCS.map((s) => s.period))].sort().flatMap((period) => {
    const [first, final] = [doc(period, "first"), doc(period, "final")];
    if (!first || !final) return [];
    return [{ period, ...stormOf(period), first, final, reported: firstOut(final) }];
  });
}

/** Whole days from one date to another. */
export const daysBetween = (from: string, to: string): number => {
  const date = (t: string) => Date.parse(t.slice(0, 10));
  return (date(to) - date(from)) / 86_400_000;
};

/** Which figure the money hangs on: all of it on one of them, or half on each. */
export type Plan = Print | "both";
export const PLANS: readonly Plan[] = ["first", "both", "final"];

export const printsOf = (plan: Plan): readonly Print[] =>
  plan === "both" ? ["first", "final"] : [plan];

/** What each family gets if one of those figures reaches the line. */
export const share = (plan: Plan): bigint => EACH / BigInt(printsOf(plan).length);

/** The lower the pressure, the stronger the storm. */
export const reaches = (storm: Storm, print: Print): boolean => BigInt(storm[print].value) <= LINE;
