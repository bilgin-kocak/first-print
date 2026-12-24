/** The official figures a visitor can ask the oracle about, and how each one is written. */
import { GDP, PAYEMS, jobs, monthName, periodName, scaled } from "./data";

export interface Figure {
  series: typeof GDP | typeof PAYEMS;
  /** Names its row of buttons. */
  name: string;
  by: "BEA" | "BLS";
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
  /** Said next to the answers of a series that no government hash backs. */
  attestedOnly?: string;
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
  attestedOnly: "BLS posts no hash of its releases, so only the attestors’ signatures stand behind these values.",
};

export const FIGURES: readonly Figure[] = [GDP_GROWTH, JOBS];
