/** What bets on Paris's temperature paid on in April 2026, and what the record says. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { isoSeconds } from "@first-print/core";
import { parisRecordUrl, repoRoot } from "@first-print/watcher";
import {
  BEGINS,
  compareDays,
  paidDay,
  quoted,
  reportedHighs,
  toParisEvidence,
  type ParisEvent,
  type Quoted,
} from "../paris-evidence";
import { curl, json, writeFixture as write } from "../sources";

const EVENTS = "https://gamma-api.polymarket.com/events?slug=";
const DAYS = [
  { period: 20260406, slug: "highest-temperature-in-paris-on-april-6-2026" },
  { period: 20260415, slug: "highest-temperature-in-paris-on-april-15-2026" },
];
const REPORTS =
  "https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py?station=LFPG&data=metar&sts=2025-01-01T06:00Z&ets=2026-12-31T06:00Z&format=onlycomma";
const NPR =
  "https://www.gpb.org/news/2026/04/24/french-police-probe-suspected-weather-device-tampering-after-odd-polymarket-bet";
const DECRYPT =
  "https://decrypt.co/365276/french-weather-agency-alerts-police-to-sensor-interference-after-35k-polymarket-payouts";
const PRESS: Quoted[] = [
  {
    publisher: "NPR",
    date: "2026-04-24",
    url: NPR,
    quote:
      "The trader bet $119 that the weather in Paris on April 15 would jump past the equivalent of 64 degrees Fahrenheit.",
  },
  {
    publisher: "NPR",
    date: "2026-04-24",
    url: NPR,
    quote: "After the temperature climb was logged, the trader netted $21,398 in profit.",
  },
  {
    publisher: "NPR",
    date: "2026-04-24",
    url: NPR,
    quote:
      "The French weather service, Météo-France, told NPR a complaint had been filed with airport police about possible tampering with its equipment.",
  },
  {
    publisher: "Decrypt",
    date: "2026-04-23",
    url: DECRYPT,
    quote:
      "spiked by more than three degrees Celsius before snapping back to normal within minutes, French broadcaster BFMTV reported",
  },
];

export function paris(): void {
  const days = DAYS.map(({ period, slug }) => {
    const [event] = json<ParisEvent[]>(EVENTS + slug);
    if (!event) throw new Error(`Polymarket has no ${slug}`);
    return paidDay(period, EVENTS + slug, event);
  });
  const pages = new Map([NPR, DECRYPT].map((url) => [url, curl(url).toString("utf8")]));
  const press = PRESS.map((q) => quoted(q, pages.get(q.url)!));
  // Our copy of the record, so that this is the edition that the oracle has its figures from.
  const recordUrl = parisRecordUrl(2026);
  const copy = readFileSync(join(repoRoot(), "fixtures/paris", recordUrl.split("/").at(-1)!));
  const table = gunzipSync(copy).toString("utf8");
  const reports = curl(REPORTS).toString("utf8");
  const found = compareDays(reportedHighs(reports), table);
  const calendar = compareDays(reportedHighs(reports, BEGINS.calendar), table);
  const compared = { reports_url: REPORTS, record_url: recordUrl, ...found, calendar };
  write("markets/paris.json", toParisEvidence({ days, press, compared }, isoSeconds()));
  for (const d of days)
    console.log(`${d.period}: Polymarket paid on ${d.paid} °C, $${d.volume_usd}`);
  const others = found.further_apart.map((d) => `${d.period} (${d.reports}, ${d.record})`);
  console.log(
    `The record rounds to the reports' degree on ${found.same} of ${found.days} days, and to the next one on ${found.one_apart}, never more than ${found.others_within} degrees away. The others: ${others.join(", ")}`,
  );
  console.log(`By the calendar day in Paris: on ${calendar.same} of ${calendar.days} days`);
}
