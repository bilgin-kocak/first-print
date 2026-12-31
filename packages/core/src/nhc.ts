/**
 * A hurricane's central pressure at landfall (series NHC_LANDFALL_MB), from the US National
 * Hurricane Center. Attested-only: the center posts no hash of its documents.
 *
 * It publishes the figure twice. The bulletin of that hour, a "Tropical Cyclone Update", gives the
 * one everybody acts on. The "Tropical Cyclone Report" months later gives the one that stands once
 * all the data has been studied. Bonds and insurance that pay on storms name one of the two.
 *
 * A storm that comes ashore more than once counts where it was strongest, that is at the lowest
 * pressure.
 *
 * Fail closed: the document's title gives the label, the bulletin has to state one figure, and in
 * the report the text and the table have to agree. Anything else is refused, never repaired.
 */
import { bulletinTime, only } from "./bulletin";
import { MONTHS, utcDay } from "./calendar";
import { stormPeriod } from "./periods";

/**
 * Version 2 reads what version 1 did the same way, and also bulletins that aren't all in capitals
 * and storms with several landfalls.
 */
export const NHC_EXTRACTOR_ID = "nhc-landfall-pressure/2";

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

const UPDATE_TITLE = /^HURRICANE ([A-Z]+) TROPICAL CYCLONE UPDATE$/gm;
const UPDATE_STORM = /^NWS NATIONAL HURRICANE CENTER MIAMI FL +([A-Z]{2}\d{6})$/gm;
const UPDATE_PRESSURE = /^MINIMUM CENTRAL PRESSURE\.\.\.(\d{3,4}) MB\.\.\.\d{2}\.\d{2} INCHES$/gm;

const REPORT_TITLE = /^TROPICAL CYCLONE REPORT\nHURRICANE ([A-Z]+)\n\(([A-Z]{2}\d{6})\)$/gm;
/** The mark of a footnote can stand right behind the year. */
const REPORT_DATE = /^National Hurricane Center\n(\d{1,2}) ([A-Z][a-z]+) (\d{4})[1-9]?$/gm;
/** "minimum central pressure of 932 mb at landfall", "897 mb minimum central pressure at landfall" */
const REPORT_SENTENCE = /\b(\d{3,4}) mb (?:minimum central pressure )?at landfall\b/gi;
/**
 * A row of the best track table: day / time, latitude, longitude, pressure, wind, and what
 * happened.
 */
const REPORT_ROW = /\b\d{2} \/ \d{4} \d{1,2}\.\d \d{1,3}\.\d (\d{3,4}) \d{2,3} landfall\b/gi;

const refuse = (reason: string): LandfallExtraction => ({ ok: false, reason });

/** The bulletin's text file, as the center's archive serves it. */
export function extractLandfallUpdate(printed: string): LandfallExtraction {
  // Its titles were all in capitals until 2016.
  const text = printed.toUpperCase();
  const title = only(text, UPDATE_TITLE);
  if (!title) return refuse("this isn't one Tropical Cyclone Update on a hurricane");
  const storm = only(text, UPDATE_STORM)?.[1];
  if (!storm) return refuse("the bulletin doesn't name one storm");
  const time = bulletinTime(text);
  if (!time.ok) return refuse(time.reason);
  if (!/\bMADE LANDFALL\b/.test(text)) return refuse("the bulletin doesn't report a landfall");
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
    releasedAt: time.at,
  };
}

/**
 * The report's text, a string per page. Its cover gives a date without an hour, so it counts as out
 * at the end of that day (UTC): a contract that asks as of an earlier hour never gets a figure that
 * may not have been public yet.
 */
export function extractLandfallReport(pages: readonly string[]): LandfallExtraction {
  const cover = pages[0] ?? "";
  const title = only(cover, REPORT_TITLE);
  if (!title) return refuse("this isn't the cover of one Tropical Cyclone Report on a hurricane");
  const date = only(cover, REPORT_DATE);
  const midnight =
    date &&
    utcDay(
      Number(date[3]),
      MONTHS.findIndex((m) => m === date[2]),
      Number(date[1]),
    );
  if (midnight === undefined) return refuse("the cover doesn't give one date");
  const flat = pages.join("\n").replace(/\s+/g, " ");
  const said = new Set([...flat.matchAll(REPORT_SENTENCE)].map((m) => Number(m[1])));
  if (said.size !== 1) return refuse("the text doesn't give one central pressure at landfall");
  const [value] = [...said];
  const rows = [...flat.matchAll(REPORT_ROW)].map((m) => Number(m[1]));
  if (!rows.length) return refuse("the best track table doesn't have a landfall");
  const lowest = Math.min(...rows);
  if (value !== lowest) return refuse(`the text says ${value} mb and the table ${lowest} mb`);
  return {
    ok: true,
    extractor: NHC_EXTRACTOR_ID,
    label: "REPORT",
    name: title[1]!,
    storm: title[2]!,
    period: stormPeriod(title[2]!),
    value: BigInt(lowest),
    releasedAt: midnight / 1000 + 86_399,
  };
}
