/** How much is bet on the weather, and how often an official high changed after it was given. */
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { isoSeconds } from "@first-print/core";
import type { PolymarketEvent } from "../market-evidence";
import type { KalshiSeries } from "../revision-rules";
import { KALSHI, json, kalshi, writeFixture as write } from "../sources";
import {
  CITIES,
  type City,
  type CorrectedDay,
  type Day,
  type HighMarket,
  changedLater,
  daysBetween,
  eventTicker,
  paidAnother,
  paidOn,
  recordedHighs,
  reportsByDay,
  toWeatherEvidence,
} from "../weather-evidence";

const REPORTS = "https://mesonet.agron.iastate.edu/cgi-bin/afos/retrieve.py";
const RECORD = "https://data.rcc-acis.org/StnData";
/** More than Polymarket has on one day. */
const AT_MOST = 100;
const POLYMARKET = `https://gamma-api.polymarket.com/events?tag_slug=daily-temperature&closed=true&limit=${AT_MOST}&order=endDate&ascending=true`;
const FROM = "2025-01-01";
/** Whole days of Polymarket's events. One that hasn't settled yet isn't counted. */
const POLYMARKET_DAYS = { from: "2026-12-01", to: "2026-12-25" };
const TO = "2026-12-25";

const period = (date: string) => Number(date.replaceAll("-", ""));
const dayAfter = (date: string) =>
  isoSeconds(Date.parse(`${date}T00:00:00Z`) + 86_400_000).slice(0, 10);

/** Every report on a city's days from the archive, half a year at a time. */
async function download(c: City): Promise<string> {
  const texts: string[] = [];
  const edges = [FROM, "2025-07-01", "2026-01-01", "2026-07-01", dayAfter(dayAfter(TO))];
  for (const [i, from] of edges.slice(0, -1).entries()) {
    const url = `${REPORTS}?pil=CLI${c.code}&sdate=${from}&edate=${edges[i + 1]}&limit=9999&fmt=text`;
    const args = [
      "-sS",
      "--fail",
      "--compressed",
      "--max-time",
      "100",
      "--retry",
      "5",
      "--retry-all-errors",
      url,
    ];
    const { stdout } = await promisify(execFile)("curl", args, { maxBuffer: 1 << 26 });
    texts.push(stdout);
  }
  return texts.join("\u0001");
}

async function daysOf(c: City): Promise<Day[]> {
  const query = { sid: c.record, sdate: FROM, edate: TO, elems: "maxt", output: "json" };
  const { data } = json<{ data: Array<[string, string]> }>(RECORD, query);
  const reports = reportsByDay(await download(c), c);
  return daysBetween(reports, recordedHighs(data), period(FROM), period(TO));
}

/** Kalshi's markets on a day's high, or none. */
async function marketsOn(c: City, day: Day): Promise<CorrectedDay["kalshi"]> {
  for (const series of c.kalshi)
    for (const path of ["historical/markets", "markets"]) {
      const event = eventTicker(series, day.period);
      const query = `${path}?event_ticker=${event}&limit=100`;
      const { markets } = await kalshi<{ markets: HighMarket[] }>(query);
      const source_url = `${KALSHI}/${query}`;
      if (markets.length > 0) return paidOn({ source_url, event, markets }, day.record!);
    }
  return null;
}

export async function weather(): Promise<void> {
  const list = "series?include_volume=true";
  const { series } = await kalshi<{ series: KalshiSeries[] }>(list);
  const events: PolymarketEvent[] = [];
  const { from, to } = POLYMARKET_DAYS;
  for (let day = from; day <= to; day = dayAfter(day)) {
    const url = `${POLYMARKET}&end_date_min=${day}&end_date_max=${dayAfter(day)}`;
    const found = json<PolymarketEvent[]>(url);
    if (found.length >= AT_MOST) throw new Error(`${day} may have more than ${AT_MOST} events`);
    events.push(...found);
  }

  const queue = [...CITIES];
  const read = new Map<string, Day[]>();
  const readNext = async () => {
    for (let c = queue.shift(); c; c = queue.shift()) read.set(c.code, await daysOf(c));
  };
  await Promise.all([readNext(), readNext()]);

  const corrected: CorrectedDay[] = [];
  for (const c of CITIES)
    for (const day of read.get(c.code)!.filter(changedLater))
      corrected.push({
        city: c.name,
        period: day.period,
        evening: day.evening ?? null,
        morning: day.morning!,
        record: day.record!,
        kalshi: await marketsOn(c, day),
      });
  const file = toWeatherEvidence(
    {
      kalshi: { source_url: `${KALSHI}/${list}`, series },
      polymarket: { source_url: POLYMARKET, from, to, events },
      highs: { reports_url: REPORTS, record_url: RECORD, from: FROM, to: TO },
      cities: CITIES.map((c) => ({ name: c.name, days: read.get(c.code)! })),
      corrected,
    },
    isoSeconds(),
  );
  write("markets/weather.json", file);
  const { highs, kalshi: k, polymarket: p } = file;
  console.log(`Kalshi: ${k.series} series on the weather, ${k.contracts} contracts`);
  console.log(`Polymarket: ${p.events} events from ${p.from} to ${p.to}, $${p.volume_usd}`);
  console.log(
    `The high changed by the morning on ${highs.changed_by_morning} of ${highs.days} days, and later on ${highs.changed_later} of ${highs.recorded}`,
  );
  const settled = corrected.filter((d) => d.kalshi);
  console.log(
    `Kalshi paid another range than the record's on ${settled.filter(paidAnother).length} of ${settled.length} corrected days`,
  );
}
