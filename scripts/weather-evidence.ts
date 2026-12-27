/**
 * What fixtures/markets/weather.json holds: how much is bet on the weather, how often the official
 * high of a day in a US city changed after it was first given, and what Kalshi had paid on the days
 * that it changed. Pure; scripts/evidence/weather.ts reads the sources.
 */
import {
  type Reporter,
  bulletinText,
  dayPeriod,
  extractDailyHigh,
  periodDay,
} from "@first-print/core";
import { type KalshiMarket, type PolymarketEvent, volume } from "./market-evidence";
import type { KalshiSeries } from "./revision-rules";

/** A US city whose daily high Kalshi has markets on. */
export interface City extends Reporter {
  name: string;
  /** The station in the climate record of the regional climate centers. */
  record: string;
  /** Kalshi's series on its high, the present one first. */
  kalshi: string[];
}

const city = (
  name: string,
  code: string,
  office: string,
  place: string,
  ...kalshi: string[]
): City => ({ name, code, office, place, record: `K${code}`, kalshi });

export const CITIES: readonly City[] = [
  city("Atlanta", "ATL", "KFFC", "ATLANTA", "KXHIGHTATL"),
  city("Austin", "AUS", "KEWX", "AUSTIN BERGSTROM", "KXHIGHAUS"),
  city("Boston", "BOS", "KBOX", "BOSTON MA", "KXHIGHTBOS"),
  city("Chicago", "MDW", "KLOT", "CHICAGO-MIDWAY", "KXHIGHCHI"),
  city("Dallas", "DFW", "KFWD", "DALLAS/FORT WORTH", "KXHIGHTDAL"),
  city("Denver", "DEN", "KBOU", "DENVER CO", "KXHIGHDEN"),
  city("Houston", "HOU", "KHGX", "HOUSTON/HOBBY AIRPORT", "KXHIGHTHOU", "KXHIGHHOU"),
  city("Las Vegas", "LAS", "KVEF", "LAS VEGAS NV", "KXHIGHTLV"),
  city("Los Angeles", "LAX", "KLOX", "LOS ANGELES INTL AIRPORT CA", "KXHIGHLAX"),
  city("Miami", "MIA", "KMFL", "MIAMI", "KXHIGHMIA"),
  city("Minneapolis", "MSP", "KMPX", "TWIN CITIES MN", "KXHIGHTMIN"),
  city("New Orleans", "MSY", "KLIX", "NEW ORLEANS", "KXHIGHTNOLA"),
  city("New York", "NYC", "KOKX", "CENTRAL PARK NY", "KXHIGHNY"),
  city("Oklahoma City", "OKC", "KOUN", "OKLAHOMA CITY", "KXHIGHTOKC"),
  city("Philadelphia", "PHL", "KPHI", "PHILADELPHIA PA", "KXHIGHPHIL"),
  city("Phoenix", "PHX", "KPSR", "PHOENIX AZ", "KXHIGHTPHX"),
  city("San Antonio", "SAT", "KEWX", "SAN ANTONIO", "KXHIGHTSATX"),
  city("San Francisco", "SFO", "KMTR", "SAN FRANCISCO AIRPORT", "KXHIGHTSFO"),
  city("Seattle", "SEA", "KSEW", "SEATTLE-TACOMA WA AIRPORT", "KXHIGHTSEA"),
  city("Washington", "DCA", "KLWX", "WASHINGTON NATIONAL DC", "KXHIGHTDC"),
];

/** A day's high in its last report of the evening, its first of the next morning, and the record now. */
export interface Day {
  period: number;
  evening?: number;
  morning?: number;
  record?: number;
}

/** A day on which the record is no longer what the first morning report said, with its markets. */
export interface CorrectedDay {
  city: string;
  period: number;
  evening: number | null;
  morning: number;
  record: number;
  kalshi: {
    source_url: string;
    event: string;
    contracts: string;
    /** The range that Kalshi paid, and the one that the record is in. */
    paid: string;
    record_is_in: string;
  } | null;
}

export interface WeatherEvidence {
  retrieved_at: string;
  kalshi: { source_url: string; series: number; contracts: number };
  polymarket: {
    source_url: string;
    from: string;
    to: string;
    events: number;
    volume_usd: number;
    /** How many of the events have this sentence on later corrections. */
    with_sentence: number;
    sentence: string;
  };
  highs: {
    reports_url: string;
    record_url: string;
    from: string;
    to: string;
    /** Days with a report of the evening and one of the next morning, and those that differ. */
    days: number;
    changed_by_morning: number;
    /** Days with a morning report and a figure in the record, and those that differ. */
    recorded: number;
    changed_later: number;
    cities: Array<[name: string, days: number, changedByMorning: number, changedLater: number]>;
  };
  corrected: CorrectedDay[];
}

const DAY = 86_400_000;

/**
 * Some offices leave out TODAY in a report on the day so far. The reader refuses that, since New
 * York's and Houston's don't, and here it would miss their last report of an evening.
 */
const asOthersSayIt = (bulletin: string) =>
  bulletin.replace(/^VALID AS OF (?=\d{4} [AP]M LOCAL TIME\.\s*$)/m, "VALID TODAY AS OF ");

/**
 * What the reports of one download from the archive say. Some cities give a second report later in
 * the evening, and now and then a morning's comes again. The last of an evening counts, so that a
 * figure which the evening itself replaced isn't one that the morning changed, and the first of a
 * morning.
 */
export function reportsByDay(download: string, from: Reporter): Map<number, Day> {
  const days = new Map<number, Day>();
  const at = new Map<string, number>();
  for (const bulletin of download.split("\u0001")) {
    if (!bulletinText(bulletin)) continue;
    const x = extractDailyHigh(asOthersSayIt(bulletin), from);
    if (!x.ok) continue;
    const key = `${x.period} ${x.label}`;
    const before = at.get(key);
    const evening = x.label === "EVENING";
    const later = before !== undefined && x.releasedAt > before;
    if (before !== undefined && later !== evening) continue;
    at.set(key, x.releasedAt);
    const day = days.get(x.period) ?? { period: x.period };
    days.set(x.period, {
      ...day,
      [evening ? "evening" : "morning"]: Number(x.value),
    });
  }
  return days;
}

/** The climate record's highs by day: [["2025-01-01", "50"], …], with M where none is known. */
export function recordedHighs(rows: ReadonlyArray<readonly [string, string]>): Map<number, number> {
  return new Map(
    rows
      .filter(([, high]) => /^-?\d+$/.test(high))
      .map(([date, high]) => [dayPeriod(Date.parse(`${date}T00:00:00Z`)), Number(high)]),
  );
}

/** The days of both sources, from one to the other. */
export function daysBetween(
  reports: ReadonlyMap<number, Day>,
  record: ReadonlyMap<number, number>,
  from: number,
  to: number,
): Day[] {
  const days: Day[] = [];
  for (let period = from; period <= to; period = dayPeriod(periodDay(period)! + DAY))
    days.push({ ...reports.get(period), period, record: record.get(period) });
  return days;
}

export const changedByMorning = (d: Day) =>
  d.evening !== undefined && d.morning !== undefined && d.evening !== d.morning;
export const changedLater = (d: Day) =>
  d.morning !== undefined && d.record !== undefined && d.morning !== d.record;

/** Whether a high is in the range that a market names: "69° or below", "70° to 71°" */
export function inRange(range: string, high: number): boolean {
  const [, low, , top, open] = /^(-?\d+)°( to (-?\d+)°| or (above|below))$/.exec(range) ?? [];
  if (low === undefined) throw new Error(`"${range}" isn't a range of temperatures`);
  if (open === "above") return high >= Number(low);
  if (open === "below") return high <= Number(low);
  return high >= Number(low) && high <= Number(top);
}

const MONTH = "JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC".split(" ");
/** Kalshi's name for a day's markets: KXHIGHNY-25FEB22 */
export function eventTicker(series: string, period: number): string {
  const p = String(period);
  return `${series}-${p.slice(2, 4)}${MONTH[Number(p.slice(4, 6)) - 1]}${p.slice(6)}`;
}

export type HighMarket = KalshiMarket & { yes_sub_title: string };

/** What Kalshi paid on a day whose high was corrected, and the range that the record is in. */
export function paidOn(
  event: { source_url: string; event: string; markets: readonly HighMarket[] },
  record: number,
): CorrectedDay["kalshi"] {
  const { source_url, event: name, markets } = event;
  const paid = markets.filter((m) => m.status === "finalized" && m.result === "yes");
  const now = markets.filter((m) => inRange(m.yes_sub_title, record));
  if (paid.length !== 1 || now.length !== 1)
    throw new Error(`${name}: ${paid.length} ranges paid, and the record is in ${now.length}`);
  return {
    source_url,
    event: name,
    contracts: volume(markets),
    paid: paid[0]!.yes_sub_title,
    record_is_in: now[0]!.yes_sub_title,
  };
}

/** Whether a corrected day's markets paid another range than the record's. */
export const paidAnother = ({ kalshi }: CorrectedDay) =>
  kalshi !== null && kalshi.paid !== kalshi.record_is_in;

const WEATHER = "Climate and Weather";
/** The sentence in Polymarket's rules on what happens to a figure that is changed later. */
const SENTENCE =
  /Changes to observations within this market's timeframe will be considered until the first datapoint for the following date has been published, after which any alterations will not be considered\./;

export function toWeatherEvidence(
  from: {
    kalshi: { source_url: string; series: ReadonlyArray<KalshiSeries> };
    polymarket: { source_url: string; from: string; to: string; events: PolymarketEvent[] };
    highs: { reports_url: string; record_url: string; from: string; to: string };
    cities: ReadonlyArray<{ name: string; days: Day[] }>;
    corrected: CorrectedDay[];
  },
  retrievedAt: string,
): WeatherEvidence {
  const series = from.kalshi.series.filter((s) => s.category === WEATHER);
  const { events, ...asked } = from.polymarket;
  if (series.length === 0 || events.length === 0) throw new Error("no markets on the weather");
  const open = events.filter((e) => !e.closed);
  if (open.length) throw new Error(`${open[0]!.slug} is still open`);
  const texts = events.map((e) => [e.description, ...e.markets.map((m) => m.description)]);
  const found = texts.map((t) => t.map((x) => SENTENCE.exec(x ?? "")?.[0]).find(Boolean));
  const sentence = found.find(Boolean);
  if (!sentence) throw new Error("no rule on later corrections");
  const count = (days: Day[], what: (d: Day) => boolean) => days.filter(what).length;
  const all = from.cities.flatMap((c) => c.days);
  return {
    retrieved_at: retrievedAt,
    kalshi: {
      source_url: from.kalshi.source_url,
      series: series.length,
      contracts: Math.round(series.reduce((t, s) => t + Number(s.volume_fp), 0)),
    },
    polymarket: {
      ...asked,
      events: events.length,
      volume_usd: Math.round(events.reduce((t, e) => t + e.volume, 0)),
      with_sentence: found.filter(Boolean).length,
      sentence,
    },
    highs: {
      ...from.highs,
      days: count(all, (d) => d.evening !== undefined && d.morning !== undefined),
      changed_by_morning: count(all, changedByMorning),
      recorded: count(all, (d) => d.morning !== undefined && d.record !== undefined),
      changed_later: count(all, changedLater),
      cities: from.cities.map(({ name, days }) => [
        name,
        count(days, (d) => d.evening !== undefined && d.morning !== undefined),
        count(days, changedByMorning),
        count(days, changedLater),
      ]),
    },
    corrected: from.corrected,
  };
}
