/**
 * What the bulletins of the US National Weather Service have in common, the hurricane center's
 * included: the way they write a time, and one match or a refusal.
 */
import { MONTHS, WEEKDAYS, utcDay } from "./calendar";

/** The one match of a pattern, or nothing when there are none or several. */
export function only(text: string, re: RegExp): RegExpExecArray | undefined {
  const all = [...text.matchAll(re)];
  return all.length === 1 ? all[0] : undefined;
}

/** The bulletins shorten the names of days and months: OCT, FRI. */
const short = (name: string) => name.slice(0, 3).toUpperCase();
/** Hours behind UTC, for the zones in the bulletins. */
const ZONES: Readonly<Record<string, number>> = {
  AST: 4,
  EDT: 4,
  EST: 5,
  CDT: 5,
  CST: 6,
  MDT: 6,
  MST: 7,
  PDT: 7,
  PST: 8,
  HST: 10,
};

/** "625 PM CDT FRI OCT 23 2015", alone on its line. */
const TIME = /^(\d{1,2})(\d{2}) (AM|PM) ([A-Z]{3}) ([A-Z]{3}) ([A-Z]{3}) (\d{1,2}) (\d{4})$/gm;

/** When a bulletin came out: the moment, and the date it was there, as midnight UTC of that date. */
export type BulletinTime =
  | {
      ok: true;
      /** Unix seconds */
      at: number;
      /** Unix seconds */
      day: number;
    }
  | { ok: false; reason: string };

export function bulletinTime(text: string): BulletinTime {
  const time = only(text, TIME);
  if (!time) return { ok: false, reason: "the bulletin doesn't give one time" };
  const [, hour, minute, half, zone, weekday, month, day, year] = time as unknown as string[];
  const behind = ZONES[zone!];
  const midnight = utcDay(
    Number(year),
    MONTHS.findIndex((m) => short(m) === month),
    Number(day),
  );
  if (
    behind === undefined ||
    midnight === undefined ||
    Number(hour) < 1 ||
    Number(hour) > 12 ||
    Number(minute) > 59
  ) {
    return { ok: false, reason: `can't read the time "${time[0]}"` };
  }
  if (short(WEEKDAYS[new Date(midnight).getUTCDay()]!) !== weekday)
    return { ok: false, reason: "the weekday doesn't match its date" };
  const seconds =
    ((Number(hour) % 12) + (half === "PM" ? 12 : 0) + behind) * 3600 + Number(minute) * 60;
  return { ok: true, at: midnight / 1000 + seconds, day: midnight / 1000 };
}
