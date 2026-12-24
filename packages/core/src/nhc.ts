/**
 * A hurricane's central pressure at landfall (series NHC_LANDFALL_MB), from the US National Hurricane Center.
 * Attested-only: the center posts no hash of its documents.
 *
 * It publishes the figure twice. The bulletin of that hour, a "Tropical Cyclone Update", gives the one everybody acts
 * on. The "Tropical Cyclone Report" months later gives the one that stands once all the data has been studied. Bonds
 * and insurance that pay on storms name one of the two.
 *
 * Fail closed: the document's title gives the label, the figure has to be stated exactly once, and in the report the
 * text and the table have to agree. Anything else is refused, never repaired.
 */
import { stormPeriod } from "./constants";

export const NHC_EXTRACTOR_ID = "nhc-landfall-pressure/1";

export type LandfallExtraction =
  | {
      ok: true;
      extractor: typeof NHC_EXTRACTOR_ID;
      label: "UPDATE" | "REPORT";
      /** As printed: PATRICIA */
      name: string;
      /** The center's number for the storm: EP202015 */
      storm: string;
      period: number;
      /** Millibars */
      value: bigint;
      /** Unix seconds */
      releasedAt: number;
    }
  | { ok: false; reason: string };

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAYS = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
/** Hours behind UTC, for the zones in the center's bulletins. */
const ZONES: Readonly<Record<string, number>> = { AST: 4, EDT: 4, EST: 5, CDT: 5, CST: 6, MDT: 6, MST: 7, PDT: 7, PST: 8, HST: 10 };

const UPDATE_TITLE = /^HURRICANE ([A-Z]+) TROPICAL CYCLONE UPDATE$/gm;
const UPDATE_STORM = /^NWS NATIONAL HURRICANE CENTER MIAMI FL +([A-Z]{2}\d{6})$/gm;
const UPDATE_TIME = /^(\d{1,2})(\d{2}) (AM|PM) ([A-Z]{3}) ([A-Z]{3}) ([A-Z]{3}) (\d{1,2}) (\d{4})$/gm;
const UPDATE_PRESSURE = /^MINIMUM CENTRAL PRESSURE\.\.\.(\d{3,4}) MB\.\.\.\d{2}\.\d{2} INCHES$/gm;

const REPORT_TITLE = /^TROPICAL CYCLONE REPORT\nHURRICANE ([A-Z]+)\n\(([A-Z]{2}\d{6})\)$/gm;
/** The mark of a footnote can stand right behind the year. */
const REPORT_DATE = /^National Hurricane Center\n(\d{1,2}) ([A-Z][a-z]+) (\d{4})1?$/gm;
const REPORT_SENTENCE = /\bminimum central pressure of (\d{3,4}) mb at landfall\b/gi;
/** A row of the best track table: day / time, latitude, longitude, pressure, wind, and what happened. */
const REPORT_ROW = /\b\d{2} \/ \d{4} \d{1,2}\.\d \d{1,3}\.\d (\d{3,4}) \d{2,3} landfall\b/g;

const refuse = (reason: string): LandfallExtraction => ({ ok: false, reason });

/** The one match of a pattern, or nothing when there are none or several. */
function only(text: string, re: RegExp): RegExpExecArray | undefined {
  const all = [...text.matchAll(re)];
  return all.length === 1 ? all[0] : undefined;
}

/** A date that exists, at 00:00 UTC in milliseconds. */
function utcDay(year: number, month: number, day: number): number | undefined {
  const at = new Date(Date.UTC(year, month, day));
  return month >= 0 && at.getUTCMonth() === month && at.getUTCDate() === day ? at.getTime() : undefined;
}

/** The bulletin's text file, as the center's archive serves it. */
export function extractLandfallUpdate(text: string): LandfallExtraction {
  const title = only(text, UPDATE_TITLE);
  if (!title) return refuse("this isn't one Tropical Cyclone Update on a hurricane");
  const storm = only(text, UPDATE_STORM)?.[1];
  if (!storm) return refuse("the bulletin doesn't name one storm");
  const time = only(text, UPDATE_TIME);
  if (!time) return refuse("the bulletin doesn't give one time");
  const [, hour, minute, half, zone, weekday, month, day, year] = time as unknown as string[];
  const behind = ZONES[zone!];
  const midnight = utcDay(Number(year), MONTHS.findIndex((m) => m.slice(0, 3).toUpperCase() === month), Number(day));
  if (behind === undefined || midnight === undefined || Number(hour) < 1 || Number(hour) > 12 || Number(minute) > 59) {
    return refuse(`can't read the time "${time[0]}"`);
  }
  if (WEEKDAYS[new Date(midnight).getUTCDay()] !== weekday) return refuse("the weekday doesn't match its date");
  if (!/\bmade landfall\b/.test(text)) return refuse("the bulletin doesn't report a landfall");
  const pressure = only(text, UPDATE_PRESSURE)?.[1];
  if (!pressure) return refuse("the bulletin doesn't give one central pressure");
  return {
    ok: true,
    extractor: NHC_EXTRACTOR_ID,
    label: "UPDATE",
    name: title[1]!,
    storm,
    period: stormPeriod(storm),
    value: BigInt(pressure),
    releasedAt: midnight / 1000 + ((Number(hour) % 12) + (half === "PM" ? 12 : 0) + behind) * 3600 + Number(minute) * 60,
  };
}

/**
 * The report's text, a string per page. Its cover gives a date without an hour, so it counts as out at the end of that
 * day (UTC): a contract that asks as of an earlier hour never gets a figure that may not have been public yet.
 */
export function extractLandfallReport(pages: readonly string[]): LandfallExtraction {
  const cover = pages[0] ?? "";
  const title = only(cover, REPORT_TITLE);
  if (!title) return refuse("this isn't the cover of one Tropical Cyclone Report on a hurricane");
  const date = only(cover, REPORT_DATE);
  const midnight = date && utcDay(Number(date[3]), MONTHS.indexOf(date[2]!), Number(date[1]));
  if (midnight === undefined) return refuse("the cover doesn't give one date");
  const flat = pages.join("\n").replace(/\s+/g, " ");
  const said = only(flat, REPORT_SENTENCE)?.[1];
  if (!said) return refuse("the text doesn't give one central pressure at landfall");
  const row = only(flat, REPORT_ROW)?.[1];
  if (!row) return refuse("the best track table doesn't have one landfall");
  if (said !== row) return refuse(`the text says ${said} mb and the table ${row} mb`);
  return {
    ok: true,
    extractor: NHC_EXTRACTOR_ID,
    label: "REPORT",
    name: title[1]!,
    storm: title[2]!,
    period: stormPeriod(title[2]!),
    value: BigInt(said),
    releasedAt: midnight / 1000 + 86_399,
  };
}
