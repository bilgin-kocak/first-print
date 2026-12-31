/**
 * How much is bet on the weather, and how often an official high changed after it was given: the
 * page's words for fixtures/markets/weather.json (`pnpm fetch:evidence weather`).
 */
import { billions, millions, periodDay } from "@first-print/core";
import weather from "../../../fixtures/markets/weather.json";
import { monthDay } from "./format";

const { kalshi, polymarket, highs } = weather;
const DAY = 86_400_000;
const midnight = (date: string) => Date.parse(`${date}T00:00:00Z`);
const dateOf = (date: string) => monthDay(midnight(date) / 1000);
const withYear = (date: string) => `${dateOf(date)}, ${date.slice(0, 4)}`;

/** Contracts traded on Kalshi's markets on the weather, all of them. */
export const KALSHI_WEATHER = billions(kalshi.contracts);

/** Polymarket's events on a day's temperature somewhere, by the day they ended on. */
export const POLYMARKET_WEATHER = {
  volume: `$${millions(polymarket.volume_usd)}`,
  from: dateOf(polymarket.from),
  to: withYear(polymarket.to),
  perDay: Math.round(
    polymarket.events / ((midnight(polymarket.to) - midnight(polymarket.from)) / DAY + 1),
  ),
  /** Whether every one of them has the sentence on later corrections. */
  allSay: polymarket.with_sentence === polymarket.events,
  sentence: polymarket.sentence,
};

const count = (n: number) => n.toLocaleString("en-US");
/** The highs of the US cities that Kalshi has markets on. */
export const US_HIGHS = {
  cities: highs.cities.length,
  since: withYear(highs.from),
  days: count(highs.days),
  changed: count(highs.changed_by_morning),
  recorded: count(highs.recorded),
  changedLater: count(highs.changed_later),
};

type Corrected = (typeof weather.corrected)[number];
export type PaidDay = Corrected & { kalshi: NonNullable<Corrected["kalshi"]> };
/** Corrected days on which Kalshi had paid another range than the one the record is in now. */
export const PAID_ANOTHER = weather.corrected.filter(
  (d): d is PaidDay => d.kalshi !== null && d.kalshi.paid !== d.kalshi.record_is_in,
);

/** Houston on the Fourth of July, whose three highs are on the live oracle. */
const HOUSTON_DAY = PAID_ANOTHER.find((d) => d.city === "Houston" && d.period === 20260704)!;

const WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven"];

/** The corrected days around it, without a gap. */
function runAround({ city, period }: PaidDay) {
  const days = new Set(PAID_ANOTHER.filter((d) => d.city === city).map((d) => periodDay(d.period)));
  let from = periodDay(period)!;
  let to = from;
  while (days.has(from - DAY)) from -= DAY;
  while (days.has(to + DAY)) to += DAY;
  const long = (to - from) / DAY + 1;
  return {
    days: WORDS[long] ?? String(long),
    from: monthDay(from / 1000),
    to: monthDay(to / 1000),
  };
}
export const HOUSTON_RUN = runAround(HOUSTON_DAY);
