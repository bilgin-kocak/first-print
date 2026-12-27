/**
 * A city's highest temperature of one day, from the US National Weather Service. Attested-only: the
 * service posts no hash of its reports.
 *
 * It publishes the figure at least twice. The climate report of that afternoon gives the high so
 * far, and the one of the next morning the high of the whole day. When a reading turns out wrong,
 * the month's table (form F-6) gives a corrected one days later. Bets and insurance on the weather
 * name one of them.
 *
 * Fail closed: the report has to name its station, its date and its time, give the high exactly
 * once, and agree with itself: the high and the low with their average, and the table with its own
 * sum. Anything else is refused, never repaired.
 */
import { bulletinTime, only } from "./bulletin";
import { MONTHS, utcDay } from "./calendar";
import { SERIES } from "./constants";
import { dayPeriod } from "./periods";

export const NWS_EXTRACTOR_ID = "nws-daily-high/1";

/** One of the service's weather stations, as its documents name it. */
export interface Station {
  /** The oracle's series for its daily high. */
  series: string;
  city: string;
  /** The service's code for the city, in the name of each report: CLINYC, CF6NYC. */
  code: string;
  /** The office that issues them. */
  office: string;
  /** The station's name in them. */
  place: string;
  /** The square of the service's forecast map that it stands in. */
  grid: string;
  /** Its days begin at midnight standard time, all year: this many hours behind UTC. */
  hoursBehind: number;
}

/** What a report has to say about where it is from. */
export type Reporter = Pick<Station, "code" | "office" | "place">;

export const STATIONS = {
  NYC: {
    series: SERIES.NYC_HIGH_TEMP_F.id,
    city: "New York",
    code: "NYC",
    office: "KOKX",
    place: "CENTRAL PARK NY",
    grid: "OKX/34,45",
    hoursBehind: 5,
  },
  HOU: {
    series: SERIES.HOU_HIGH_TEMP_F.id,
    city: "Houston",
    code: "HOU",
    office: "KHGX",
    place: "HOUSTON/HOBBY AIRPORT",
    grid: "HGX/66,89",
    hoursBehind: 6,
  },
} as const satisfies Record<string, Station>;

export type DailyHigh =
  | {
      ok: true;
      extractor: typeof NWS_EXTRACTOR_ID;
      label: "EVENING" | "MORNING" | "CORRECTED";
      period: number;
      /** Degrees Fahrenheit */
      value: bigint;
      /** Unix seconds */
      releasedAt: number;
    }
  | { ok: false; reason: string };

/** The first line of a bulletin: what it is, who issued it, and the day and the time in UTC. */
const HEADING = /^[A-Z]{4}\d{2} [A-Z]{4} \d{6}(?: [A-Z]{3})?$/gm;

/**
 * The bulletin alone, from its heading to its last word, without spaces at the ends of lines. Each
 * archive puts something else around it, and this is the same in all of them. Its hash is the
 * document's.
 */
export function bulletinText(raw: string): string | undefined {
  const lines = raw.split(/\r?\n/).map((l) => l.trimEnd());
  const text = lines.join("\n");
  const heading = only(text, HEADING);
  return heading && `${text.slice(heading.index).trimEnd()}\n`;
}

const refuse = (reason: string): DailyHigh => ({ ok: false, reason });
const monthOf = (name: string) => MONTHS.findIndex((m) => m.toUpperCase() === name);
const DAY = 86_400;

/** The day and the time that the heading gives, as "272135". */
const stamp = (at: number) => {
  const [, day, time] = /^\d{4}-\d\d-(\d\d)T(\d\d:\d\d)/.exec(new Date(at * 1000).toISOString())!;
  return `${day}${time!.replace(":", "")}`;
};
/** How far the report's own time may be from the one in its heading, which is when it went out. */
const MINUTES_APART = 10;

/** The day's climate report ("CLINYC"), of the afternoon or of the next morning. */
export function extractDailyHigh(raw: string, station: Reporter): DailyHigh {
  const text = bulletinText(raw);
  const { code, office, place } = station;
  const sent =
    text && new RegExp(`^CDUS\\d\\d ${office} (\\d{6})(?: CC[A-Z])?\nCLI${code}\n`).exec(text)?.[1];
  if (!sent) return refuse(`this isn't one daily climate report for ${code} by ${office}`);
  const time = bulletinTime(text);
  if (!time.ok) return refuse(time.reason);
  const minutes = Array.from({ length: 2 * MINUTES_APART + 1 }, (_, i) => i - MINUTES_APART);
  const apart = minutes.find((m) => stamp(time.at + m * 60) === sent);
  if (apart === undefined) return refuse(`its heading says ${sent}, and its text another time`);

  const summary = only(
    text,
    /^\.\.\.THE (.+) CLIMATE SUMMARY FOR ([A-Z]+) (\d{1,2}) (\d{4})\.\.\.$/gm,
  );
  if (summary?.[1] !== place) return refuse(`the report isn't one summary for ${place}`);
  const day = utcDay(Number(summary[4]), monthOf(summary[2]!), Number(summary[3]));
  if (day === undefined) return refuse("the summary's date doesn't exist");
  const soFar = /^VALID TODAY AS OF \d{4} [AP]M LOCAL TIME\.$/m.test(text);
  if (day / 1000 !== time.day - (soFar ? 0 : DAY))
    return refuse(
      `it came out on another day than a report ${soFar ? "of the day" : "on the day before"}`,
    );

  const table = only(text, /^TEMPERATURE \(F\)\n *(TODAY|YESTERDAY)\n([^]*?)\n\n/gm);
  if (table?.[1] !== (soFar ? "TODAY" : "YESTERDAY"))
    return refuse("the report doesn't have one table with its day's temperatures");
  // R marks a record. MM, for a missing value, isn't a number.
  const [high, low, average] = ["MAXIMUM", "MINIMUM", "AVERAGE"].map((name) =>
    Number(only(table[2]!, new RegExp(`^ *${name} +(-?\\d{1,3})(?:R| |$)`, "gm"))?.[1] ?? NaN),
  ) as [number, number, number];
  if (Number.isNaN(high)) return refuse("the report doesn't give one high");
  // The service rounds halves up.
  if (Math.floor((high + low + 1) / 2) !== average)
    return refuse(`the average of ${high} and ${low} isn't ${average}`);
  return {
    ok: true,
    extractor: NWS_EXTRACTOR_ID,
    label: soFar ? "EVENING" : "MORNING",
    period: dayPeriod(day),
    value: BigInt(high),
    releasedAt: time.at + apart * 60,
  };
}

/** The month's table ("CF6NYC"), for a day whose high it corrects. */
export function extractCorrectedHigh(raw: string, station: Reporter, period: number): DailyHigh {
  const text = bulletinText(raw);
  const { code, office, place } = station;
  const sent =
    text && new RegExp(`^CXUS\\d\\d ${office} (\\d{6})(?: CC[A-Z])?\nCF6${code}\n`).exec(text)?.[1];
  if (!sent) return refuse(`this isn't one month's table for ${code} by ${office}`);
  // The second page repeats these lines.
  const said = (name: string) => {
    const all = [...text.matchAll(new RegExp(`^ *${name}: +(.+)$`, "gm"))].map((m) => m[1]!);
    return new Set(all).size === 1 ? all[0] : undefined;
  };
  if (said("STATION") !== place) return refuse(`the table isn't of ${place}`);
  const first = utcDay(Number(said("YEAR")), monthOf(said("MONTH") ?? ""), 1);
  if (first === undefined) return refuse("the table doesn't give one month");

  const rows = [...text.matchAll(/^([ \d]\d) +(-?\d{1,3}|M) +(-?\d{1,3}|M) /gm)];
  if (rows.some((r, i) => Number(r[1]) !== i + 1)) return refuse("the table's days have a gap");
  const highs = rows.map((r) => Number(r[2]));
  const sum = only(text, /^SM +(-?\d+) /gm)?.[1];
  if (highs.reduce((a, b) => a + b, 0) !== Number(sum ?? NaN))
    return refuse("the highs don't add up to the table's own sum");
  // It comes out on the morning after its last day.
  const after = first / 1000 + rows.length * DAY;
  if (stamp(after).slice(0, 2) !== sent.slice(0, 2))
    return refuse("the table didn't come out on the day after its last one");
  const index = highs.findIndex((_, i) => dayPeriod(first + i * DAY * 1000) === period);
  if (index < 0) return refuse(`the table doesn't have ${period}`);
  return {
    ok: true,
    extractor: NWS_EXTRACTOR_ID,
    label: "CORRECTED",
    period,
    value: BigInt(highs[index]!),
    releasedAt: after + Number(sent.slice(2, 4)) * 3600 + Number(sent.slice(4)) * 60,
  };
}
