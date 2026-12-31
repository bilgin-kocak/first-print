/**
 * The evening on which the thermometer at a Paris airport jumped: its reports, one every half hour,
 * what the climate record of France's weather service says, and what was paid on it.
 */
import evidence from "../../../fixtures/markets/paris.json";
import reports from "../../../fixtures/paris/LFPG-20260415.csv?raw";
import documents from "../../../fixtures/paris/index.json";
import { PARIS } from "./data";
import { scaled } from "./format";

/** April 15, 2026, as a period of the oracle and as a date. */
export const EVENING = 20260415;
export const EVENING_DAY = "2026-04-15";

/** The two official numbers of that day, by their labels on the oracle. */
export type ParisLabel = (typeof PARIS.labels)[number];

function number(label: ParisLabel) {
  const doc = documents.entries.find((e) => e.period === EVENING && e.label === label)!;
  return { ...doc, label, value: BigInt(doc.value) };
}
/** The highest that the airport reported, and the highest in the official record. */
export const REPORTED = number("REPORTS");
export const RECORDED = number("RECORD");

/** 220 → "22 °C", 189 → "18.9 °C" */
export const celsius = (tenths: bigint) =>
  `${scaled(tenths, PARIS.scale).replace(/\.0$/, "")}\u00a0°C`;

/** The bet's line: at least this much, in tenths of a degree. */
export const LINE = 200n;

export interface Reading {
  /** Paris time, "21:30". */
  at: string;
  degrees: number;
}

const HALF_HOURS = 48;

/**
 * The temperature in each report of one day. `csv` starts at midnight in Paris, and extraction has
 * checked that no report is missing (packages/core/src/paris.ts).
 */
export function readings(csv: string): Reading[] {
  const lines = csv.trimEnd().split("\n").slice(1);
  if (lines.length !== HALF_HOURS) throw new Error(`${lines.length} reports in a day`);
  return lines.map((line, i) => {
    const said = / (M?\d{2})\/(?:M?\d{2})? Q\d{4}\b/.exec(line)?.[1];
    if (!said) throw new Error(`no temperature in "${line}"`);
    const hour = String(Math.floor(i / 2)).padStart(2, "0");
    return { at: `${hour}:${i % 2 ? "30" : "00"}`, degrees: Number(said.replace("M", "-")) };
  });
}

export const READINGS: readonly Reading[] = readings(reports);

/** The report that was paid on. */
export const JUMP = READINGS.findIndex((r) => BigInt(r.degrees * 10) === REPORTED.value);

const { polymarket, press, compared } = evidence;

/** What Polymarket paid on, and when. */
export const PAID = polymarket.days.find((d) => d.period === EVENING)!;
export const PAID_URL =
  "https://polymarket.com/event/highest-temperature-in-paris-on-april-15-2026";
/** Its rule on later corrections. */
export const NO_REVISIONS = polymarket.sentence;
/** What one trader made of it, as NPR reported. */
export const TRADER = {
  stake: "$119",
  profit: "$21,398",
  url: press.find((p) => p.quote.includes("the trader netted"))!.url,
};
/** The report on the complaint to the police. */
export const COMPLAINT = press.find((p) => p.quote.includes("a complaint had been filed"))!;
/** When both numbers went onto the live oracle: the bets on them are replays. */
export const ON_ORACLE = "2026-12-31";
/** How the two numbers compare on all other days. */
export const COMPARED = compared;
