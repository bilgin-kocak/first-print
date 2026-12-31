/** The storm aid that the demo and the live deployment both open and pay. */
import type { AidSpec } from "@first-print/chain";
import { SERIES } from "@first-print/core";

/** Three throwaway accounts that stand for the families on a fund's list, and the fund. */
export const FAMILIES = ["family-1", "family-2", "family-3"];
export const AID_ROLES = ["fund", ...FAMILIES];

/** What each family gets for each half, in stroops: 10 XLM. */
export const EACH = 100_000_000n;

/**
 * Half on the first bulletin at 932 mb or lower, the other half on the final report at 920 mb or
 * lower. These are the two lines of Mexico's storm bond of 2012
 * (fixtures/cases/mexico-storm-bond-2015.json), which waited for the report and then paid half or
 * all. The figures of past storms are out, so the names of the versions do the work here: the
 * contract doesn't look at one before the oracle has it as final.
 */
export const stormAid = (storm: { name: string; period: number }, fallbackAt: bigint): AidSpec => ({
  name: storm.name.toLowerCase(),
  series: SERIES.NHC_LANDFALL_MB.id,
  period: storm.period,
  cmp: "Lte",
  scale: SERIES.NHC_LANDFALL_MB.scale,
  parts: [
    { on: [{ tag: "FirstPrint", values: undefined }], threshold: 932n, amount: EACH },
    { on: [{ tag: "Label", values: ["REPORT"] }], threshold: 920n, amount: EACH },
  ],
  fund: "fund",
  people: FAMILIES,
  fallbackAt,
});
