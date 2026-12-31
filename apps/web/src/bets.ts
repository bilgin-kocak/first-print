/** Everything a visitor can bet on: New York's next days (weather.ts) and the next US figures. */
import type { Deployment } from "./data";
import { TOMORROW } from "./figures";
import { nextPairs, startWith, type Pair } from "./next";
import { accountPart, linksAccount } from "./test-account";
import { dayPairs } from "./weather";

export const isDay = (p: Pair) => p.figure === TOMORROW;

/** The pairs of markets, New York's days first. */
export const betPairs = (d: Deployment | undefined): Pair[] =>
  d ? [...nextPairs(d), ...dayPairs(d)] : [];

/** Whether anything can still be bet on, or nothing at all if there are no such markets. */
export function betting(d: Deployment | undefined, now: bigint): "open" | "closed" | undefined {
  const pairs = betPairs(d);
  if (pairs.length === 0) return undefined;
  return pairs.some((p) => Number(now) < p.closesAt) ? "open" : "closed";
}

/**
 * The pair to open with. An address that ends in "weather" asks for the next day in New York, and
 * otherwise it is a US figure, as long as one takes bets. `now` in unix seconds.
 */
export function opensWith(pairs: readonly Pair[], now: number, hash: string): Pair | undefined {
  const days = pairs.filter(isDay);
  const figures = pairs.filter((p) => !isDay(p));
  const figure = figures[startWith(figures, now)];
  const asked = linksAccount(hash) ? accountPart(hash) : hash.slice(1);
  const open = (p: Pair) => now < p.closesAt;
  const nextDay = days.find(open);
  if (asked === "weather" && nextDay) return nextDay;
  return figure && open(figure) ? figure : (nextDay ?? figure ?? days.at(-1));
}
