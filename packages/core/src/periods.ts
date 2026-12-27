/**
 * How the oracle numbers its periods: a quarter is YYYYQ, a month YYYYMM, a day YYYYMMDD, and a
 * storm YYYYBNN.
 */
import { MONTHS, isoSeconds, utcDay } from "./calendar";

/** Q3 2026 → 20263. */
export function quarterPeriod(year: number, quarter: number): number {
  if (!Number.isInteger(year) || year < 1900 || year > 9999) throw new Error(`bad year ${year}`);
  if (!Number.isInteger(quarter) || quarter < 1 || quarter > 4)
    throw new Error(`bad quarter ${quarter}`);
  return year * 10 + quarter;
}

/** Midnight UTC of a date, in milliseconds → its number: Dec 29, 2026 → 20261229. */
export const dayPeriod = (midnight: number): number =>
  Number(isoSeconds(midnight).slice(0, 10).replaceAll("-", ""));

/** The other way round, or nothing when there is no such day. */
export const periodDay = (period: number): number | undefined =>
  utcDay(Math.floor(period / 10_000), (Math.floor(period / 100) % 100) - 1, period % 100);

/**
 * The quarter or month after this one, for the feed. Storms are numbered, so none comes after
 * another, and the feed has no series of days.
 */
export function nextPeriod(period: number): number | undefined {
  if (period > 999_999) return undefined;
  const [unit, last] = period < 100_000 ? [10, 4] : [100, 12];
  return period % unit < last ? period + 1 : (Math.floor(period / unit) + 1) * unit + 1;
}

/**
 * The ocean basins in the National Hurricane Center's storm numbers: Atlantic, eastern and central
 * Pacific.
 */
const BASINS = ["AL", "EP", "CP"];

/** EP202015 → 2015220: the year, B for the basin, and NN for the storm's number that year. */
export function stormPeriod(storm: string): number {
  const m = /^([A-Z]{2})(\d{2})(\d{4})$/.exec(storm);
  const basin = m ? BASINS.indexOf(m[1]!) + 1 : 0;
  if (!m || basin === 0 || m[2] === "00") throw new Error(`bad storm number ${storm}`);
  return Number(m[3]) * 1000 + basin * 100 + Number(m[2]);
}

export function formatQuarterPeriod(period: number): string {
  return `Q${period % 10} ${Math.floor(period / 10)}`;
}

/**
 * A period of any kind, told apart by its length: 20263 → "Q3 2026", 202506 → "Jun 2025", 2015220 →
 * "EP202015", 20261229 → "Dec 29, 2026".
 */
export function formatPeriod(period: number): string {
  if (period >= 10_000_000 && period <= 99_999_999) {
    if (periodDay(period) === undefined) throw new Error(`bad daily period ${period}`);
    const month = MONTHS[(Math.floor(period / 100) % 100) - 1]!;
    return `${month.slice(0, 3)} ${period % 100}, ${Math.floor(period / 10_000)}`;
  }
  if (period >= 1_000_000 && period <= 9_999_999) {
    const basin = BASINS[(Math.floor(period / 100) % 10) - 1];
    const number = period % 100;
    if (!basin || number === 0) throw new Error(`bad storm period ${period}`);
    return `${basin}${String(number).padStart(2, "0")}${Math.floor(period / 1000)}`;
  }
  if (period >= 100_000 && period <= 999_999) {
    const month = MONTHS[(period % 100) - 1];
    if (!month) throw new Error(`bad monthly period ${period}`);
    return `${month.slice(0, 3)} ${Math.floor(period / 100)}`;
  }
  if (period >= 10_000 && period <= 99_999 && period % 10 >= 1 && period % 10 <= 4)
    return formatQuarterPeriod(period);
  throw new Error(`bad period ${period}`);
}
