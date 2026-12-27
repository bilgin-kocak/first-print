/**
 * The markets on New York's next days (PLAN C44) and what .github/workflows/weather.yml does about
 * them in one hourly pass: puts the weather service's reports that are out on the oracle, settles
 * the markets that wait for them, and opens the markets on tomorrow and the day after. Everything
 * runs on the live contracts. Only the records have a file of their own, because the live watch
 * works on a copy of the other one for hours.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  DeploymentFile,
  isVersion,
  versionName,
  type Deployment,
  type MarketRecord,
  type MarketSpec,
  type VersionKey,
} from "@first-print/chain";
import { MONTHS, SERIES, STATIONS, dayPeriod, isoSeconds, periodDay } from "@first-print/core";
import { canWait } from "./due";
import { marketClosed, type Period } from "./live-state";
import { pair } from "./next-markets";

export const WEATHER_PATH = "deployments/testnet-weather.json";
/** The city of the daily markets. */
export const CITY = STATIONS.NYC;

/** The first day that the oracle gets, and the last one with markets: ops/live/weather.json. */
export interface Season {
  first: string;
  last: string;
}

export const loadSeason = (root: string): Season =>
  JSON.parse(readFileSync(resolve(root, "ops/live/weather.json"), "utf8")) as Season;

/** The weather's own deployment file, on the contracts and with the accounts of the live one. */
export function weatherFile(path: string, live: DeploymentFile): DeploymentFile {
  const { oracle, market } = live.require("contracts");
  if (DeploymentFile.exists(path)) {
    const file = DeploymentFile.load(path);
    if (file.contract("oracle").id !== oracle?.id || file.contract("market").id !== market?.id)
      throw new Error(`${path} is about other contracts than ${live.path}`);
    return file;
  }
  const { kind, network, network_passphrase, rpc_url, key_source, accounts } = live.data;
  const { native_sac, attestors } = live.data;
  return DeploymentFile.create(path, {
    kind,
    network,
    network_passphrase,
    rpc_url,
    key_source,
    accounts,
    native_sac,
    attestors,
    contracts: { oracle, market },
  });
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** The weather service's own server keeps a report for seven days. */
const LOOKS_BACK = 6 * DAY;

const midnight = (date: string) => Date.parse(`${date}T00:00:00Z`);

/** When a day begins at the station. Betting on it ends then. */
export const beginsAt = (period: number): number => periodDay(period)! + CITY.hoursBehind * HOUR;

/**
 * Reports that can be out by `now` and that the oracle doesn't have, by day, oldest first: the
 * evening's from the afternoon on, and the morning's from the end of the day.
 */
export function dueReports(d: Deployment, season: Season, now: number): VersionKey[] {
  const due: VersionKey[] = [];
  const from = Math.max(midnight(season.first), utcDay0(now - LOOKS_BACK));
  for (let day = from; day <= midnight(season.last); day += DAY) {
    const period = dayPeriod(day);
    const out = { EVENING: beginsAt(period) + 15 * HOUR, MORNING: beginsAt(period) + DAY };
    for (const label of ["EVENING", "MORNING"] as const) {
      const v = { series: CITY.series, period, label };
      if (out[label] <= now && !d.vintages.some((x) => isVersion(v)(x) && !x.voided_tx))
        due.push(v);
    }
  }
  return due;
}

const utcDay0 = (ms: number) => ms - (((ms % DAY) + DAY) % DAY);

/** One question on a day's high, under both rules. The forecast is the line. */
export function dayMarkets(period: number, forecast: bigint): MarketSpec[] {
  const [year, month, day] = [
    Math.floor(period / 10_000),
    Math.floor(period / 100) % 100,
    period % 100,
  ];
  const date = `${MONTHS[month - 1]} ${day}, ${year}`;
  const iso = new Date(periodDay(period)!).toISOString().slice(0, 10);
  // Three days are enough for both reports. Without them, everybody gets their stake back.
  const resolveBy = BigInt((beginsAt(period) + 3 * DAY) / 1000);
  return pair({
    name: `nyc-high-${iso}`,
    question: `Will New York be warmer than ${forecast}°F on ${date}?`,
    series: CITY.series,
    period,
    scale: SERIES.NYC_HIGH_TEMP_F.scale,
    threshold: forecast,
    bettingClosesAt: BigInt(beginsAt(period) / 1000),
    first: { resolveBy },
    revised: { label: "MORNING", resolveBy },
  });
}

/**
 * The forecast that a day's markets ask about. It changes from hour to hour, so it is written down
 * before the first market opens, and a pass that was cut off goes on with the same one.
 */
export async function plannedHigh(
  file: DeploymentFile,
  period: number,
  forecast: () => Promise<bigint>,
): Promise<bigint> {
  const { series } = CITY;
  const forecasts = (file.data.forecasts ??= []);
  let planned = forecasts.find((f) => f.series === series && f.period === period);
  if (!planned) {
    const high = (await forecast()).toString();
    planned = { series, period, high, read_at: isoSeconds() };
    forecasts.push(planned);
    file.save();
  }
  return BigInt(planned.high);
}

/** How long before a day begins its markets still open. */
const LEAST_TIME_TO_BET = HOUR;

/** The next two days that still take bets and don't have both of their markets yet. */
export function daysToOpen(d: Deployment, season: Season, now: number): number[] {
  const next = [0, 1, 2, 3].map((n) => dayPeriod(utcDay0(now) + n * DAY));
  return next
    .filter((p) => beginsAt(p) - now >= LEAST_TIME_TO_BET)
    .slice(0, 2)
    .filter((p) => periodDay(p)! <= midnight(season.last))
    .filter((p) => {
      const names = dayMarkets(p, 0n).map((s) => s.name);
      const open = d.markets.filter((m) => names.includes(m.name) && m.bets.length === 2);
      return open.length < names.length;
    });
}

export interface WeatherSteps {
  /**
   * Finds, checks and proposes these reports on one day. Throws when one isn't there yet or
   * doesn't check out.
   */
  record(period: number, labels: readonly string[]): Promise<void>;
  settle(markets: readonly MarketRecord[]): Promise<void>;
  /** Opens both markets on a day. */
  open(period: number): Promise<void>;
  /** The figures of these periods that were challenged and that nobody has ruled on yet. */
  disputed(periods: readonly Period[]): Promise<VersionKey[]>;
  log(msg: string): void;
}

/** GitHub starts scheduled runs late now and then, so one hour a day could go by without a pass. */
const ALARM_HOURS = [8, 9];

/**
 * A report that can't be recorded yet, or a forecast that can't be read, is left for the next pass.
 * The run fails when a person has to look at something, but not before the rest is done: over a
 * figure that waits for a ruling, over any other error, and once a day over a market whose reports
 * are still missing a day after both should have been out.
 */
export async function weatherPass(
  d: Deployment,
  season: Season,
  now: number,
  s: WeatherSteps,
): Promise<void> {
  const errors: unknown[] = [];
  const attempt = async (step: Promise<void>, what: string) => {
    try {
      await step;
    } catch (e) {
      s.log(`${what}: ${(e as Error).message}`);
      if (!canWait(e)) errors.push(e);
    }
  };

  const due = dueReports(d, season, now);
  if (due.length === 0) s.log("no report is waiting to be recorded");
  for (const period of new Set(due.map((v) => v.period))) {
    const labels = due.filter((v) => v.period === period).map((v) => v.label);
    await attempt(s.record(period, labels), `${period} not recorded`);
  }

  const waiting = () =>
    d.markets.filter((m) => !marketClosed(m) && m.betting_closes_at * 1000 <= now);
  await s.settle(waiting()).catch((e: unknown) => errors.push(e));
  for (const period of daysToOpen(d, season, now))
    await attempt(s.open(period), `${period} not opened`);

  const disputed = await s.disputed(waiting()).catch((e: unknown) => {
    errors.push(e);
    return [];
  });
  if (disputed.length)
    errors.push(new Error(`challenged: ${disputed.map(versionName).join(", ")}`));
  const late = dueReports(d, season, now - DAY).filter((v) =>
    waiting().some((m) => m.period === v.period),
  );
  if (late.length && ALARM_HOURS.includes(new Date(now).getUTCHours()))
    errors.push(
      new Error(
        `still missing a day later: ${late.map(versionName).join(", ")}. Without them the markets of that day refund at their deadline.`,
      ),
    );
  if (errors.length)
    throw new AggregateError(errors, errors.map((e) => (e as Error).message).join("\n"));
}
