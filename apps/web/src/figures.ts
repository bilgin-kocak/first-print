/** The official figures a visitor can ask the oracle about, and how each one is written. */
import { GDP, PAYEMS, PRICES, STORMS, jobs, monthName, periodName, scaled, stormOf } from "./data";

export interface Figure {
  series: typeof GDP | typeof PRICES | typeof PAYEMS | typeof STORMS;
  /** Names its row of buttons. */
  name: string;
  /** Who publishes it, as the subject of a sentence. */
  by: string;
  period(p: number): string;
  /** The figure and its period, for a short link. */
  brief(period: number): string;
  /** The question up to the comparison. */
  ask(period: number): string;
  value(v: number | bigint): string;
  threshold(v: number | bigint): string;
  /** Short label names for the scale. */
  short: Record<string, string>;
  /** Where the threshold starts, how far one step of the slider moves it, and how far the scale runs past the outer versions. */
  start: number;
  step: number;
  room: number;
  /** Said next to the answers: what the figure is, or what stands behind it. */
  note?: { lead: string; text: string };
}

const percent = (v: number | bigint) => `${scaled(BigInt(v), GDP.scale)}%`;

export const GDP_GROWTH: Figure = {
  series: GDP,
  name: "GDP growth",
  by: "BEA",
  period: periodName,
  brief: periodName,
  ask: (p) => `Was ${periodName(p)} real GDP growth`,
  value: percent,
  threshold: percent,
  short: { ADV: "First", SECOND: "Second", THIRD: "Third" },
  start: 40,
  step: 1,
  room: 10,
};

export const INFLATION: Figure = {
  ...GDP_GROWTH,
  series: PRICES,
  name: "Inflation",
  brief: (p) => periodName(p) + " inflation",
  ask: (p) => `Was ${periodName(p)} PCE inflation`,
  start: 50,
  note: {
    lead: "PCE prices, the quarter’s change at an annual rate.",
    text: "BEA states them in the same document as GDP growth, so one government hash backs both figures.",
  },
};

export const JOBS: Figure = {
  series: PAYEMS,
  name: "Jobs figures",
  by: "BLS",
  period: monthName,
  brief: (p) => monthName(p) + " jobs",
  ask: (p) => `Was US job growth in ${monthName(p)}`,
  value: (v) => jobs(BigInt(v)),
  // The series counts thousands.
  threshold: (v) => (BigInt(v) === 0n ? "0" : `${BigInt(v) < 0n ? "−" : ""}${BigInt(v) < 0n ? -BigInt(v) : BigInt(v)},000`),
  short: { FIRST: "First", REV1: "1st revision", REV2: "2nd revision", BENCH: "Benchmark" },
  start: 0,
  step: 5,
  room: 60,
  note: {
    lead: "Jobs figures are attested-only.",
    text: "BLS posts no hash of its releases, so only the attestors’ signatures stand behind these values.",
  },
};

const millibars = (v: number | bigint) => `${v} mb`;

export const STORM: Figure = {
  series: STORMS,
  name: "Hurricanes",
  by: "The US National Hurricane Center",
  period: (p) => `${stormOf(p).name}, ${stormOf(p).year}`,
  brief: (p) => `Hurricane ${stormOf(p).name}`,
  ask: (p) => `Was Hurricane ${stormOf(p).name}’s pressure at landfall`,
  value: millibars,
  threshold: millibars,
  short: { UPDATE: "Bulletin", REPORT: "Final report" },
  start: 920,
  step: 1,
  room: 6,
  note: {
    lead: "Hurricane figures are attested-only.",
    text: "The center posts no hash of its documents. The lower the pressure, the stronger the storm. Mexico had a bond that paid $100 million at 920 mb or less, and half of it up to 932 mb.",
  },
};

export const FIGURES: readonly Figure[] = [GDP_GROWTH, INFLATION, JOBS, STORM];
