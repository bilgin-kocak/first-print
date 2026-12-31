/** The official figures a visitor can ask the oracle about, and how each one is written. */
import { SERIES, formatPeriod } from "@first-print/core";
import { GDP, HOUSTON, NEW_YORK, PAYEMS, PRICES, STORMS, stormOf } from "./data";
import { jobs, monthName, periodName, scaled } from "./format";

export interface Figure {
  series:
    typeof GDP | typeof PRICES | typeof PAYEMS | typeof STORMS | typeof HOUSTON | typeof NEW_YORK;
  /** On its button. */
  name: string;
  /** Who publishes it, as the subject of a sentence. */
  by: string;
  period(p: number): string;
  /** The question up to the comparison. */
  ask(period: number): string;
  value(v: number | bigint): string;
  threshold(v: number | bigint): string;
  /** Short label names for the scale. */
  short: Record<string, string>;
  /**
   * How far one step of the slider moves the threshold, and how far the scale runs past the outer
   * versions.
   */
  step: number;
  room: number;
  /** Its documents don't all give an hour, so only the day is said. */
  daysOnly?: boolean;
  /**
   * Said next to the answers: what the figure is, or what stands behind it. `lead` has no full
   * stop.
   */
  note?: { lead: string; text: string };
}

const percent = (v: number | bigint) => `${scaled(BigInt(v), GDP.scale)}%`;

export const GDP_GROWTH: Figure = {
  series: GDP,
  name: "GDP growth",
  by: "BEA",
  period: periodName,
  ask: (p) => `Was ${periodName(p)} real GDP growth`,
  value: percent,
  threshold: percent,
  short: { ADV: "First", SECOND: "Second", THIRD: "Third" },
  step: 1,
  room: 10,
};

const INFLATION: Figure = {
  ...GDP_GROWTH,
  series: PRICES,
  name: "Inflation",
  ask: (p) => `Was ${periodName(p)} PCE inflation`,
  note: {
    lead: "PCE prices, the quarter’s change at an annual rate",
    text: "BEA states them in the same document as GDP growth, so one government hash backs both figures.",
  },
};

export const JOBS: Figure = {
  series: PAYEMS,
  name: "Jobs",
  by: "BLS",
  period: monthName,
  ask: (p) => `Was US job growth in ${monthName(p)}`,
  value: (v) => jobs(BigInt(v)),
  // The series counts thousands.
  threshold: (v) =>
    BigInt(v) === 0n
      ? "0"
      : `${BigInt(v) < 0n ? "−" : ""}${BigInt(v) < 0n ? -BigInt(v) : BigInt(v)},000`,
  short: { FIRST: "First", REV1: "1st rev.", REV2: "2nd rev.", BENCH: "Benchmark" },
  step: 5,
  room: 60,
  note: {
    lead: "Jobs figures are attested-only",
    text: "BLS posts no hash of its releases, so only the attestors’ signatures stand behind these values.",
  },
};

const millibars = (v: number | bigint) => `${v} mb`;

export const STORM: Figure = {
  series: STORMS,
  name: "Hurricanes",
  by: "The US National Hurricane Center",
  period: (p) => `${stormOf(p).name}, ${stormOf(p).year}`,
  ask: (p) => `Was Hurricane ${stormOf(p).name}’s pressure at landfall`,
  value: millibars,
  threshold: millibars,
  short: { UPDATE: "Bulletin", REPORT: "Final" },
  step: 1,
  room: 6,
  daysOnly: true,
  note: {
    lead: "Hurricane figures are attested-only",
    text: "The center posts no hash of its documents. The lower the pressure, the stronger the storm. Mexico had a bond that paid $100 million at 920 mb or less, and half of it up to 932 mb.",
  },
};

const degrees = (v: number | bigint) => `${String(v).replace("-", "−")}°F`;

/** A day's highest temperature in Houston, which was corrected after it had been paid on. */
export const HEAT: Figure = {
  series: HOUSTON,
  name: "Temperature",
  by: "The US National Weather Service",
  period: formatPeriod,
  ask: (p) => `Was Houston’s high on ${formatPeriod(p)}`,
  value: degrees,
  threshold: degrees,
  short: { EVENING: "Evening", MORNING: "Morning", CORRECTED: "Corrected" },
  step: 1,
  room: 3,
  note: {
    lead: "Weather is attested-only",
    text: "The weather service posts no hash of its reports. Kalshi paid on the 99°F of the morning report, as its rules say. The month’s table has had 95°F since July 13.",
  },
};

/** The same in New York, on every day: Weather.tsx. */
export const TOMORROW: Figure = {
  ...HEAT,
  series: NEW_YORK,
  ask: (p) => `Was New York’s high on ${formatPeriod(p)}`,
  short: { EVENING: "Evening", MORNING: "Morning", CORRECTED: "Corrected" },
  note: undefined,
};

/** What a visitor can ask about in the question box. */
export const FIGURES: readonly Figure[] = [GDP_GROWTH, INFLATION, JOBS, HEAT, STORM];

/** A value of any series, written in its unit. */
export function inUnits(series: string, value: bigint): string {
  const unit = Object.values(SERIES).find((s) => s.id === series)?.unit;
  return FIGURES.find((f) => f.series.unit === unit)?.value(value) ?? String(value);
}
