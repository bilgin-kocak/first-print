/** How the page writes dates, amounts, periods, estimates and rules. */
import { parsePolicy } from "@first-print/chain/records";
import { formatQuarterPeriod, periodDay, scaled, xlm as plainXlm } from "@first-print/core";

export { scaled };

const asDate = (t: string | number | bigint) =>
  typeof t === "string" ? new Date(t) : new Date(Number(t) * 1000);

/** "Oct 29, 2026, 12:30 UTC" */
export function utc(t: string | number | bigint): string {
  return `${day(t)}, ${asDate(t).toISOString().slice(11, 16)} UTC`;
}

/** "Oct 29, 2026", in UTC. */
export function day(t: string | number | bigint): string {
  return asDate(t).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** "Oct 29", in UTC. */
export function monthDay(t: string | number | bigint): string {
  return asDate(t).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

/** A length of time, rounded down: "14 days", "5 hours", "60 minutes" or "30 seconds". */
export function span(seconds: number): string {
  const [n, unit] =
    seconds >= 172_800
      ? [seconds / 86_400, "day"]
      : seconds >= 7_200
        ? [seconds / 3_600, "hour"]
        : seconds > 120
          ? [seconds / 60, "minute"]
          : [seconds, "second"];
  const whole = Math.max(1, Math.floor(n));
  return `${whole} ${unit}${whole === 1 ? "" : "s"}`;
}

/** The same words, never broken across lines: a whole date, or a figure with its unit. */
export const oneLine = (text: string): string => text.replaceAll(" ", "\u00a0");

/** 20263 → "Q3 2026". */
export const periodName = (period: number) => formatQuarterPeriod(period);

/** 202506 → "June 2025". */
export function monthName(period: number): string {
  const d = new Date(Date.UTC(Math.floor(period / 100), (period % 100) - 1, 1));
  return d.toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
}

/** 20110303 → "Mar 3, 2011". */
export const dayOf = (period: number) => day(periodDay(period)! / 1000);

/** A payroll change in thousands: "147" → "+147K", "-13" → "−13K". */
export function jobs(value: string | bigint): string {
  const v = BigInt(value);
  return v > 0n ? `+${v}K` : v < 0n ? `−${-v}K` : "0K";
}

/** An amount in XLM with thousands separators: "1,000" or "44.5". */
export function xlm(stroops: string | bigint): string {
  return plainXlm(stroops).replace(/^-?\d+/, (whole) => BigInt(whole).toLocaleString("en-US"));
}

const LABEL_NAMES: Record<string, string> = {
  ADV: "Advance estimate",
  SECOND: "Second estimate",
  THIRD: "Third estimate",
  INITIAL: "Initial estimate",
  UPDATED: "Updated estimate",
  FIRST: "First print",
  REV1: "First revision",
  REV2: "Second revision",
  BENCH: "Benchmark revision",
  UPDATE: "Landfall bulletin",
  REPORT: "Final report",
  EVENING: "Evening report",
  MORNING: "Morning report",
  CORRECTED: "Corrected figure",
};

/** "SECOND" → "Second estimate". A label without a name stands for itself. */
export const labelName = (label: string) => LABEL_NAMES[label] ?? label;

/** "FirstPrint", "Label(SECOND)" or "AsOf(1797…)", as the scripts record them, in words. */
export function ruleName(policy: string): string {
  const p = parsePolicy(policy);
  if (p.tag === "FirstPrint") return "First print";
  return p.tag === "Label" ? labelName(p.values[0]) : `As of ${utc(Number(p.values[0]))}`;
}
