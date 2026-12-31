/**
 * What fixtures/cases/landfalls.json holds: a hurricane's pressure when it came ashore, as the US
 * National Hurricane Center first gave it in a bulletin and as its final report gives it, for every
 * storm of some years that made landfall as a major hurricane. Pure; scripts/evidence/landfalls.ts
 * reads the documents.
 *
 * Fail closed: a season or a report that doesn't read as expected stops the count. A storm whose
 * documents leave a doubt about one of its two figures is left out, with the reason.
 */
import { MONTHS, isoSeconds, utcDay } from "@first-print/core";
import { bulletinTime, only } from "../packages/core/src/bulletin";

/** The least wind of a major hurricane, in knots. The reports give it in steps of five. */
const MAJOR_KT = 100;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** With a coast under a warning, the center sends a new bulletin at least every three hours. */
const AROUND = 3 * HOUR;

/** A storm that the page of its season lists as a major hurricane. */
export interface MajorHurricane {
  /** The center's number for it: AL132025 */
  id: string;
  name: string;
  /** Its highest wind, in knots. */
  kt: number;
  /** Where on the center's site its final report is. */
  report: string;
}

/** A row of a report's best track table. */
interface Row {
  /** Of the month. */
  day: number;
  /** "0600", in UTC */
  time: string;
  mb: number;
  kt: number;
  /** Only in the row of a landfall, what stands behind that word: "near Cameron, Louisiana" */
  place?: string;
  /** As printed. */
  quote: string;
}
/** With its time in milliseconds. */
type LandfallRow = Row & { at: number; place: string };

interface Report {
  id: string;
  name: string;
  /** The day on the cover. */
  date: string;
  rows: Row[];
  landfalls: LandfallRow[];
  /** What the text says about landfalls. */
  sentences: string[];
}

interface Source {
  source_url: string;
  sha256: string;
}
export type Bulletin = Source & { text: string };

/** What there is to read on one storm. */
export interface Documents {
  report: Report;
  source: Source;
  /** Those sent around its strongest landfall, on other storms too. */
  bulletins: readonly Bulletin[];
}

interface Storm {
  id: string;
  name: string;
  /** The strongest one, as the final report has it. */
  landfall: { at: string; place: string; wind_kt: number };
}

export interface Compared extends Storm {
  /** With the headline that reports the landfall, and the line that gives the pressure. */
  first: Source & { mb: number; released_at: string; headline: string; quote: string };
  /** With the row of the table, and a sentence of the text that has the same pressure, if any. */
  final: Source & { mb: number; report_date: string; quote: string; sentence: string | null };
}

interface LeftOut extends Storm {
  /** The final report. */
  source_url: string;
  reason: string;
}

interface Totals {
  compared: number;
  differ: number;
  /** The final pressure was higher, so the storm weaker, or the other way round. */
  higher: number;
  lower: number;
  /** Of the differences without their signs, zeros included. */
  median_mb: number;
  largest_mb: number;
}

export interface Landfalls {
  description: string;
  retrieved_at: string;
  population: string;
  storms: Compared[];
  left_out: LeftOut[];
  totals: Totals;
}

/** Why a storm is left out. */
class Doubt extends Error {}

const flat = (text: string) => text.replace(/\s+/g, " ").trim();

/** In a season's list: a report, and a map whose name has the storm's number. */
const DOCUMENTS =
  /<li class="hdr">.*?href="\/([^"]+\.pdf)".*?best_track\/([a-z]{2}\d{6})_best_track\.kmz/g;
/** In its table: the storm's number that year, its name, its class, its dates, its highest wind. */
const MAJOR =
  /<tr><td>(\d+)<\/td><td>([^<]+)<\/td><td>MH(?:<b>\^<\/b>)?<\/td><td>[^<]+<\/td><td>(\d+)/g;

/** The major hurricanes on the page of a season. */
export function majorHurricanes(page: string, basin: string, year: number): MajorHurricane[] {
  const reports = new Map([...page.matchAll(DOCUMENTS)].map((m) => [m[2]!.toUpperCase(), m[1]!]));
  const rows = [...page.matchAll(MAJOR)];
  if (rows.length === 0 || rows.length !== page.split("<td>MH").length - 1)
    throw new Error(`can't read the major hurricanes of ${basin} ${year}`);
  return rows.map(([, number, name, kt]) => {
    const id = `${basin}${number!.padStart(2, "0")}${year}`;
    const report = reports.get(id);
    if (!report) throw new Error(`${name} (${id}) has no final report`);
    return { id, name: name!, kt: Number(kt), report };
  });
}

/** Day and time, latitude, longitude, pressure, wind. */
const ROW = /\b(\d{1,2}) ?\/ ?(\d{4}) \d{1,2}\.\d \d{1,3}\.\d (\d{3,4}) (\d{2,3})\b/g;

/** The best track table in a report's pages. What a row says at its end can take several lines. */
export function bestTrack(pages: readonly string[], storm: MajorHurricane): Row[] {
  const rows = pages.map(flat).flatMap((page) => {
    const found = [...page.matchAll(ROW)];
    return found.map((m, i): Row => {
      // The next table can begin on the same page.
      const quote = page
        .slice(m.index, found[i + 1]?.index)
        .split(/ Table \d/)[0]!
        .trim();
      const place = /\blandfall\b ?(.*)$/i.exec(quote)?.[1];
      return { day: Number(m[1]), time: m[2]!, mb: Number(m[3]), kt: Number(m[4]), place, quote };
    });
  });
  const highest = Math.max(...rows.map((r) => r.kt));
  if (highest !== storm.kt)
    throw new Error(`${storm.name} had ${storm.kt} kt, its table reads up to ${highest} kt`);
  return rows;
}

export const cameAshoreMajor = (rows: readonly Row[]) =>
  rows.some((r) => r.place !== undefined && r.kt >= MAJOR_KT);

/** The storm, its first and its last day, the authors, and the date with the mark of a footnote. */
const COVER =
  /TROPICAL CYCLONE REPORT HURRICANE ([A-Z]+) \(([A-Z]{2}\d{6})(?:, [A-Z]{2}\d+)?\) (\d{1,2})(?: ([A-Z][a-z]+))? ?[–-] ?(\d{1,2}) ([A-Z][a-z]+) (\d{4}) .+? National Hurricane Center (\d{1,2}) ([A-Z][a-z]+) (\d{4})[1-9]?\b/g;
/** A full stop ends one, unless something stands right behind it or it shortens "Figure". */
const SENTENCE = /(?:[^.]|\.(?=\S)|(?<=\bFigs?)\.)+\./g;

function midnight(day?: string, month?: string, year?: string): number {
  const at = utcDay(Number(year), (MONTHS as readonly string[]).indexOf(month ?? ""), Number(day));
  if (at === undefined) throw new Error(`"${day} ${month} ${year}" isn't a date`);
  return at;
}

/** The table names no month, and can go on for some days after the last one on the cover. */
function timeOf({ day, time, quote }: Row, first: number, last: number): number {
  const days: number[] = [];
  for (let at = first; at <= last + 3 * DAY; at += DAY)
    if (new Date(at).getUTCDate() === day) days.push(at);
  if (days.length !== 1) throw new Error(`can't tell the month of "${quote}"`);
  return days[0]! + (Number(time.slice(0, 2)) + Number(time.slice(2)) / 60) * HOUR;
}

export function readReport(pages: readonly string[], rows: Row[], storm: MajorHurricane): Report {
  const { id, name } = storm;
  const cover = only(flat(pages[0] ?? ""), COVER);
  if (cover?.[1] !== name.toUpperCase() || cover[2] !== id)
    throw new Error(`${storm.report} doesn't have the cover of the report on ${name} (${id})`);
  const [from, fromMonth, to, month, year, ...date] = cover.slice(3);
  const first = midnight(from, fromMonth ?? month, year);
  const last = midnight(to, month, year);
  return {
    id,
    name,
    date: isoSeconds(midnight(date[0], date[1], date[2])).slice(0, 10),
    rows,
    landfalls: rows.flatMap((r) =>
      r.place === undefined ? [] : [{ ...r, place: r.place, at: timeOf(r, first, last) }],
    ),
    sentences: (flat(pages.join(" ")).match(SENTENCE) ?? [])
      .map((s) => s.trim())
      .filter((s) => /\blandfall/i.test(s)),
  };
}

/** The landfall at the lowest pressure, and of several at the same one the first. */
export const strongest = ({ landfalls }: Report): LandfallRow =>
  landfalls.reduce((a, b) => (b.mb < a.mb || (b.mb === a.mb && b.at < a.at) ? b : a));

/** When a bulletin was sent, by the name of its file: TCUAT3.202510281701.txt */
const sentAt = (file: string) =>
  Date.parse(file.replace(/^.*\.(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)\.txt$/, "$1-$2-$3T$4:$5:00Z"));

/** The bulletins in a listing of the archive that were sent within three hours of a moment. */
export function sentAround(listing: string, at: number): string[] {
  const files = [...listing.matchAll(/<a href="(TC[PU](?:AT|EP)\d\.\d{12}\.txt)">/g)];
  if (files.length === 0) throw new Error("this isn't a listing of bulletins");
  return files.map((m) => m[1]!).filter((file) => Math.abs(sentAt(file) - at) <= AROUND);
}

const STORM = /^NWS NATIONAL HURRICANE CENTER MIAMI FL +([A-Z]{2}\d{6})$/gm;
const PRESSURE = /^MINIMUM CENTRAL PRESSURE\.\.\.(\d{3,4}) MB\.\.\.\d{2}\.\d{2} INCHES$/gm;

/**
 * The bulletins on one storm in the order in which they were sent. They are read in capitals, as
 * the older ones are written, and without the spaces at the ends of their lines.
 */
function bulletinsOn(id: string, bulletins: readonly Bulletin[]): Bulletin[] {
  return bulletins
    .map((b) => ({ ...b, text: b.text.toUpperCase().replace(/[ \r]+$/gm, "") }))
    .filter(({ source_url, text }) => {
      const storm = only(text, STORM);
      if (!storm) throw new Error(`${source_url} doesn't name one storm`);
      return storm[1] === id;
    })
    .sort((a, b) => sentAt(a.source_url) - sentAt(b.source_url));
}

function pressureIn({ source_url, text }: Bulletin): { mb: number; quote: string } {
  const line = only(text, PRESSURE);
  if (!line) throw new Doubt(`${source_url} doesn't give one central pressure`);
  return { mb: Number(line[1]), quote: line[0] };
}

/** When a bulletin came out. That has to be nearer to this landfall than to the storm's others. */
function releasedAt({ source_url, text }: Bulletin, landfall: LandfallRow, report: Report): string {
  const time = bulletinTime(text);
  if (!time.ok) throw new Doubt(`${source_url}: ${time.reason}`);
  const at = time.at * 1000;
  const away = (l: LandfallRow) => Math.abs(l.at - at);
  if (report.landfalls.some((l) => l.at !== landfall.at && away(l) <= away(landfall)))
    throw new Doubt(`${source_url} can be on another landfall`);
  return isoSeconds(at);
}

/** What stands between dots above a bulletin's summary: "...ZETA MAKING LANDFALL IN LOUISIANA..." */
const headlines = (text: string) =>
  [...text.split(/^SUMMARY OF /m)[0]!.matchAll(/^\.{3}[^]*?\.{3}$/gm)]
    .flatMap(([lines]) => lines.split(/\.{3,}/))
    .map(flat);

/**
 * The figure of the first bulletin that reports the landfall. Its headline has to do so: the text
 * can speak of a landfall to come, of an earlier one, or of another storm's.
 */
function firstFigure({ report, bulletins }: Documents): Compared["first"] {
  const landfall = strongest(report);
  const name = report.name.toUpperCase();
  const reports = new RegExp(`\\b(?:${name}|AS IT) (?:MAKES|MADE|MAKING) LANDFALL\\b`);
  const own = bulletinsOn(report.id, bulletins);
  for (const b of own) {
    const headline = headlines(b.text).find((h) => reports.test(h));
    if (headline) {
      const { source_url, sha256 } = b;
      const { mb, quote } = pressureIn(b);
      const released_at = releasedAt(b, landfall, report);
      return { mb, released_at, source_url, sha256, headline, quote };
    }
    if (/\b(?:MADE|IS MAKING) LANDFALL\b/.test(flat(b.text)))
      throw new Doubt(`${b.source_url} speaks of a landfall, and no headline up to then does`);
  }
  const next = own.find((b) => sentAt(b.source_url) >= landfall.at);
  if (!next) throw new Error(`the archive has no bulletin on ${report.name} after its landfall`);
  const { mb } = pressureIn(next);
  throw new Doubt(
    `no bulletin within three hours says that it made landfall; the next one gave ${mb} mb (${next.source_url}), the report gives ${landfall.mb} mb`,
  );
}

/**
 * How the text of a report gives a pressure at landfall: "made landfall on Barbuda with a minimum
 * pressure of 914 mb", "landfall pressure of 968 mb", "897 mb at landfall", "pressure at landfall is
 * estimated at near 958 mb".
 */
const STATED = [
  /\bma(?:de|king) (?:[a-z]+ ){0,3}landfall\b.*?\bpressure of (?:[a-z]+ )?(\d{3,4}) mb\b/g,
  /\blandfall (?:central )?pressures? (?:[a-z]+ ){1,6}?(\d{3,4}) mb\b/g,
  /\b(\d{3,4})[ -]mb (?:[a-z]+ ){0,3}at (?:the (?:[A-Z][a-z]+ )*)?landfall\b/g,
  /\bpressure at landfall\b(?: (?!mb\b)\w+){1,8}? (\d{3,4}) mb\b/g,
];

/** The report's figure. Its table and its text have to agree. */
function finalFigure({ report, source }: Documents, first: Compared["first"]): Compared["final"] {
  const { mb, quote, day, time } = strongest(report);
  // Behind "Operationally" stands what the center said at the time.
  const sentences = report.sentences.filter((s) => !/\bOperationally\b/.test(s));
  const stated = sentences.flatMap((s) => STATED.flatMap((re) => [...s.matchAll(re)]));
  const other = stated.find((m) => !report.landfalls.some((l) => l.mb === Number(m[1])));
  if (other) throw new Doubt(`the report's text says "${other[0]}", and its table doesn't`);
  const same = new RegExp(`\\b${mb}[ -]mb\\b`);
  const sentence = sentences.find((s) => /\bpressure/i.test(s) && same.test(s)) ?? null;
  const twin = report.rows.find((r) => r.day === day && r.time === time && r.mb !== mb);
  if (twin && !sentence)
    throw new Doubt(
      `the report's table gives both ${mb} and ${twin.mb} mb for that moment, and its text neither; the first bulletin gave ${first.mb} mb (${first.source_url})`,
    );
  return { mb, report_date: report.date, ...source, quote, sentence };
}

export function count(storms: readonly Compared[]): Totals {
  const changes = storms.map((s) => s.final.mb - s.first.mb);
  const sizes = changes.map(Math.abs).sort((a, b) => a - b);
  const [low, high] = [sizes[(sizes.length - 1) >> 1], sizes[sizes.length >> 1]];
  if (low === undefined || high === undefined) throw new Error("no landfalls to count");
  return {
    compared: storms.length,
    differ: changes.filter((c) => c !== 0).length,
    higher: changes.filter((c) => c > 0).length,
    lower: changes.filter((c) => c < 0).length,
    median_mb: (low + high) / 2,
    largest_mb: sizes.at(-1)!,
  };
}

export function toLandfalls(
  documents: readonly Documents[],
  seasons: { from: number; to: number },
  retrieved_at: string,
): Landfalls {
  const storms: Compared[] = [];
  const left_out: LeftOut[] = [];
  const inOrder = [...documents].sort((a, b) => strongest(a.report).at - strongest(b.report).at);
  for (const d of inOrder) {
    const { id, name } = d.report;
    const { at, place, kt } = strongest(d.report);
    const storm: Storm = { id, name, landfall: { at: isoSeconds(at), place, wind_kt: kt } };
    try {
      const first = firstFigure(d);
      storms.push({ ...storm, first, final: finalFigure(d, first) });
    } catch (e) {
      if (!(e instanceof Doubt)) throw e;
      left_out.push({ ...storm, source_url: d.source.source_url, reason: e.message });
    }
  }
  return {
    description:
      "A major hurricane's central pressure at landfall in millibars, as the US National Hurricane Center gave it first and last. First: in its first bulletin with a headline that reports the landfall, a Tropical Cyclone Update or a Public Advisory; released_at is the time printed in it. Final: in the best track table of its Tropical Cyclone Report. The center can put a later version in a report's place; this is the one it had at retrieved_at. sentence is from the same report, or null where its text doesn't give the figure.",
    retrieved_at,
    population: `Every storm of ${seasons.from} to ${seasons.to} in the Atlantic (AL) and the Eastern Pacific (EP) whose final report has a landfall at ${MAJOR_KT} knots or more in its best track table. A storm counts once, with its landfall at the lowest pressure, and with the first of several at the same one.`,
    storms,
    left_out,
    totals: count(storms),
  };
}
