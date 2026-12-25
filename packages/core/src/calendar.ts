/** Dates as the documents write them, and the time zone they are released in. */

export const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

export const WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

/**
 * A moment in UTC to the second, the way the files store it: 2026-11-25T16:54:50Z. Takes
 * milliseconds.
 */
export function isoSeconds(at: number = Date.now()): string {
  return new Date(at).toISOString().replace(/\.\d{3}Z$/, "Z");
}

/**
 * The other way round, in seconds since 1970, as the contracts count time. Throws unless `iso` is a
 * whole second.
 */
export function unixSeconds(iso: string): number {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms) || ms % 1000 !== 0) throw new Error(`not a whole second: ${iso}`);
  return ms / 1000;
}

/**
 * Midnight UTC of a date that exists, in milliseconds. `month` counts from 0, like the places in
 * MONTHS. The calendar carries a day that the month doesn't have over into another month, and reads
 * a year below 100 as one of the 1900s.
 */
export function utcDay(year: number, month: number, day: number): number | undefined {
  const at = new Date(Date.UTC(year, month, day));
  return at.getUTCFullYear() === year && at.getUTCMonth() === month ? at.getTime() : undefined;
}

/**
 * How many hours New York is behind UTC on a date, once the day has begun
 * there. Since 2007, daylight time runs from the second Sunday of March to the
 * first Sunday of November, and the clocks change at 2 a.m.
 */
export function easternOffsetHours(year: number, month: number, day: number): 4 | 5 {
  const sunday = (m: number, n: number) => {
    const first = new Date(Date.UTC(year, m, 1)).getUTCDay();
    return Date.UTC(year, m, 1 + ((7 - first) % 7) + 7 * (n - 1));
  };
  const at = Date.UTC(year, month, day);
  return at >= sunday(2, 2) && at < sunday(10, 1) ? 4 : 5;
}
