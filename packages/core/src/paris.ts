/**
 * Paris's highest temperature of one day, twice: from the reports of its main airport, and from the
 * climate record of France's weather service, Météo-France. Attested-only: neither has a hash.
 *
 * The airport reports what its thermometer shows every half hour, in whole degrees, and nobody has
 * checked these numbers yet. Bets have paid on the highest of them. The service checks the data of
 * the airport's station later, and marks what it has checked. On the evening of April 15, 2026 one
 * report said 22 °C between two of 16 °C, and the service went to the police. In its record the
 * day's highest temperature is 18.9 °C.
 *
 * Fail closed: a day has to have all of its 48 reports, each with one temperature, and the record
 * has to be marked as checked and agree with itself. Anything else is refused, never repaired.
 */
import { isoSeconds } from "./calendar";
import { SERIES } from "./constants";
import { periodDay } from "./periods";

export const PARIS_REPORTS_ID = "metar-daily-high/1";
export const PARIS_RECORD_ID = "meteofrance-daily-high/1";

/** Charles de Gaulle airport: its code in the reports, and its number and name in the record. */
const AIRPORT = "LFPG";
const STATION = { number: "95527001", name: "ROISSY" };
const HALF_HOUR = 1_800;
const REPORTS_A_DAY = 48;

export type ParisHigh =
  | {
      ok: true;
      extractor: typeof PARIS_REPORTS_ID | typeof PARIS_RECORD_ID;
      label: (typeof SERIES.PAR_HIGH_TEMP_C.labels)[number];
      /** Tenths of a degree Celsius */
      value: bigint;
      /** The lines that were read, without the file around them. The oracle keeps their hash. */
      document: string;
    }
  | { ok: false; reason: string };

const refuse = (reason: string): ParisHigh => ({ ok: false, reason });

const paris = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Paris",
  dateStyle: "short",
  timeStyle: "short",
  hourCycle: "h23",
});

/** When a day begins in Paris, in Unix seconds: one or two hours before it does in UTC. */
export function parisMidnight(period: number): number {
  const utc = periodDay(period);
  if (utc === undefined) throw new Error(`bad daily period ${period}`);
  const midnight = `${isoSeconds(utc).slice(0, 10)}, 00:00`;
  const hours = [1, 2].find((h) => paris.format(utc - h * 3_600_000) === midnight)!;
  return utc / 1000 - hours * 3_600;
}

/** When the last report of a day in Paris goes out, in Unix seconds. */
export const parisLastReport = (period: number): number =>
  parisMidnight(period) + (REPORTS_A_DAY - 1) * HALF_HOUR;

/** `22/11 Q1020`: the temperature and the dew point stand before the air pressure. */
const TEMPERATURE = / (M?\d{2})\/(?:M?\d{2})? Q\d{4}\b/g;

/**
 * The highest temperature in the airport's reports of one day, midnight to midnight in Paris. `csv`
 * has one report in each line, after the airport and the time: the form in which Iowa State
 * University's archive gives them.
 */
export function readParisReports(csv: string, period: number): ParisHigh {
  const [heading, ...lines] = csv.trimEnd().split(/\r?\n/);
  if (heading !== "station,valid,metar") return refuse("not a list of an airport's reports");
  const reports = lines.map((line) => line.split(",").slice(2).join(",").trim());
  if (reports.length !== REPORTS_A_DAY)
    return refuse(`the day has ${reports.length} reports, not ${REPORTS_A_DAY}`);
  const midnight = parisMidnight(period);
  let highest = -Infinity;
  for (const [i, report] of reports.entries()) {
    const due = isoSeconds((midnight + i * HALF_HOUR) * 1000);
    const start = `${AIRPORT} ${due.slice(8, 10)}${due.slice(11, 13)}${due.slice(14, 16)}Z `;
    // A report sent again with a mistake put right begins with COR.
    if (!report.replace(/^COR /, "").startsWith(start))
      return refuse(`"${report}" isn't the report of ${due}`);
    const [found, another] = report.matchAll(TEMPERATURE);
    if (!found || another) return refuse(`"${report}" doesn't give one temperature`);
    highest = Math.max(highest, Number(found[1]!.replace("M", "-")));
  }
  return {
    ok: true,
    extractor: PARIS_REPORTS_ID,
    label: "REPORTS",
    value: BigInt(highest) * 10n,
    document: reports.join("\n"),
  };
}

/** Degrees with one decimal, as the record writes them, in tenths. */
const tenths = (text: string | undefined): bigint | undefined =>
  text && /^-?\d{1,2}\.\d$/.test(text) ? BigInt(text.replace(".", "")) : undefined;

/**
 * The day's maximum in the climate record: a table of the service's with a line for each station
 * and day. Its codes 0 and 1 say that a number has been checked.
 */
export function readParisRecord(csv: string, period: number): ParisHigh {
  const [heading = "", ...lines] = csv.split(/\r?\n/);
  const names = heading.split(";");
  const start = `${STATION.number};${STATION.name};`;
  const day = names.indexOf("AAAAMMJJ");
  const [line, another] = lines.filter(
    (l) => l.startsWith(start) && l.split(";")[day] === String(period),
  );
  if (!line || another) return refuse(`the table doesn't have one line for ${period}`);
  const cells = line.split(";");
  const checked = (name: string) => {
    const code = cells[names.indexOf(`Q${name}`)];
    return code === "0" || code === "1" ? tenths(cells[names.indexOf(name)]) : undefined;
  };
  // The maximum, the minimum, and how far they lie apart.
  const [high, low, range] = ["TX", "TN", "TAMPLI"].map(checked);
  if (high === undefined) return refuse(`no checked maximum for ${period}`);
  if (low === undefined || range !== high - low)
    return refuse(`the maximum of ${period} doesn't fit the minimum and their distance`);
  return {
    ok: true,
    extractor: PARIS_RECORD_ID,
    label: "RECORD",
    value: high,
    document: `${heading}\n${line}`,
  };
}
