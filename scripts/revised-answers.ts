/**
 * How often a revision changes an answer that was already paid. Every question
 * Kalshi has settled on a US jobs report or on a quarter of US growth is
 * compared with the next two official estimates, as ALFRED (St. Louis Fed)
 * kept them. Pure functions; scripts/evidence/answers.ts does the downloads.
 * Anything that doesn't read as expected is refused, never skipped.
 */
import { MONTHS } from "@first-print/core";
import { type KalshiMarket, volume } from "./market-evidence";

/** A series as it stood on one release day: period ("2025-06", "2025-Q2") to figure. */
export interface Vintage {
  date: string;
  figures: ReadonlyMap<string, string>;
}

export interface Tally {
  reports: number;
  questions: number;
  contracts: string;
}

export interface Report {
  /** Kalshi's name for the set of questions on this report. */
  event: string;
  period: string;
  /** The figure Kalshi paid on. `official` is false when nothing had been published by then. */
  paid: { on: string; figure: string; official: boolean };
  /** The next two official estimates: [release day, figure]. The newest reports have fewer. */
  later: Array<[string, string]>;
  /** [above, what Kalshi paid, contracts traded] */
  questions: Array<[string, "yes" | "no", string]>;
  /** The questions that one of the later estimates answers the other way. */
  changed: string[];
}

export interface SeriesAnswers {
  questions_url: string;
  /** ALFRED's download of the series. Add a release day to it. */
  figures_url: string;
  /** Reports that at least one later estimate has followed. */
  followed: Tally;
  /** The part of them with a changed answer. */
  changed: Tally;
  reports: Report[];
}

export interface RevisedAnswers {
  retrieved_at: string;
  jobs: SeriesAnswers;
  growth: SeriesAnswers;
}

const JOBS = new RegExp(`^Will above (-?\\d+) jobs be added in (${MONTHS.join("|")}) (\\d{4})\\?$`);
const GROWTH = /^Will real GDP increase by more than (-?\d+(?:\.\d+)?)%(?: in (.+))?\?$/;
const LATER = 2;

/**
 * One ALFRED download: a column per release day, a row per period. Empty cells weren't published
 * yet.
 */
export function parseVintages(
  csv: string,
  id: string,
  dates: readonly string[],
  period: (day: string) => string,
): Vintage[] {
  const [head, ...rows] = csv
    .trimEnd()
    .split("\n")
    .map((line) => line.split(","));
  const expected = ["observation_date", ...dates.map((d) => `${id}_${d.replaceAll("-", "")}`)];
  if (head?.join() !== expected.join())
    throw new Error(`unexpected header for ${id}: ${head?.join().slice(0, 80)}`);
  return dates.map((date, i) => ({
    date,
    figures: new Map(
      rows.flatMap((row) => {
        const cell = row[i + 1];
        if (cell === undefined || !/^(-?\d+(\.\d+)?|\.|)$/.test(cell))
          throw new Error(`unexpected row for ${id}: ${row.join()}`);
        return cell === "" || cell === "." ? [] : [[period(row[0]!), cell] as const];
      }),
    ),
  }));
}

export const monthOf = (day: string) => day.slice(0, 7);
export const quarterOf = (day: string) =>
  `${day.slice(0, 4)}-Q${Math.ceil(Number(day.slice(5, 7)) / 3)}`;

const monthBefore = (month: string) =>
  new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)) - 2, 1))
    .toISOString()
    .slice(0, 7);

/** Employment in thousands of people becomes jobs added in the month, as the report states it. */
export function jobsAdded(levels: Vintage): Vintage {
  const figures = [...levels.figures].flatMap(([month, level]) => {
    const before = levels.figures.get(monthBefore(month));
    return before === undefined
      ? []
      : [[month, String((Number(level) - Number(before)) * 1000)] as const];
  });
  return { date: levels.date, figures: new Map(figures) };
}

const next = (period: string) =>
  period.includes("Q")
    ? quarterOf(
        new Date(
          Date.UTC(Number(period.slice(0, 4)), Number(period.slice(6)) * 3, 1),
        ).toISOString(),
      )
    : monthOf(
        new Date(Date.UTC(Number(period.slice(0, 4)), Number(period.slice(5)), 1)).toISOString(),
      );

/**
 * Refuses a list of release days with a gap in it. Each period is the newest one in `releases` of
 * them, or in one fewer if the agency cancelled a release, as both did in autumn 2025.
 */
export function checkReleases(
  vintages: readonly Vintage[],
  releases: number,
  cancelled: string,
): void {
  const newest = vintages.map((v) => [...v.figures.keys()].sort().at(-1)!);
  const last = newest.at(-1)!;
  for (let p = newest[0]!; ; p = next(p)) {
    const seen = newest.filter((n) => n === p).length;
    const due = p === cancelled ? releases - 1 : releases;
    if (seen !== due && !(p === last && seen > 0 && seen < due))
      throw new Error(`${p} is the newest figure on ${seen} release days, not ${due}`);
    if (p === last) return;
  }
}

/** What one of Kalshi's questions asks: is the figure for `period` above `above`? */
export function asked(m: KalshiMarket): { period: string; above: string } {
  const title = m.title.replaceAll("*", "");
  const jobs = JOBS.exec(title);
  const growth = GROWTH.exec(title);
  const above = jobs?.[1] ?? growth?.[1];
  if (above === undefined) throw new Error(`Kalshi ${m.ticker} asks something else: ${title}`);
  if (m.floor_strike !== undefined && m.floor_strike !== Number(above))
    throw new Error(`Kalshi ${m.ticker} has the threshold ${m.floor_strike}, not ${above}`);
  if (jobs)
    return {
      period: `${jobs[3]}-${String(MONTHS.findIndex((name) => name === jobs[2]) + 1).padStart(2, "0")}`,
      above,
    };
  // The oldest titles leave the quarter or its year out. It is the last one that ended before
  // betting did.
  const closed = new Date(m.close_time);
  const period = quarterOf(
    new Date(Date.UTC(closed.getUTCFullYear(), closed.getUTCMonth() - 3, 1)).toISOString(),
  );
  const named = /Q[1-4]/.exec(growth![2] ?? "")?.[0];
  if (named && !period.endsWith(named))
    throw new Error(`Kalshi ${m.ticker} asks about ${named}, but closed after ${period}`);
  return { period, above };
}

const isAbove = (figure: string, above: string) => Number(figure) > Number(above);

/** `vintages` are the release days, oldest first. Questions that are still open are left out. */
export function toReports(
  markets: readonly KalshiMarket[],
  vintages: readonly Vintage[],
): Report[] {
  const events = new Map<string, KalshiMarket[]>();
  for (const m of markets)
    if (m.status === "finalized")
      events.set(m.event_ticker, [...(events.get(m.event_ticker) ?? []), m]);
  return [...events]
    .map(([event, all]) => {
      const { period } = asked(all[0]!);
      const on = all[0]!.settlement_ts.slice(0, 10);
      const known = vintages.flatMap((v): Array<[string, string]> =>
        v.figures.has(period) ? [[v.date, v.figures.get(period)!]] : [],
      );
      const first = known.filter(([date]) => date <= on);
      if (first.length > 1) throw new Error(`Kalshi paid ${event} after a revision`);
      const figure = first[0]?.[1] ?? all[0]!.expiration_value.replace(/[%,]/g, "");
      if (!/^-?\d+(\.\d+)?$/.test(figure)) throw new Error(`Kalshi paid ${event} on "${figure}"`);
      const later = known.slice(first.length, first.length + LATER);
      const questions = all.map((m): Report["questions"][number] => {
        const q = asked(m);
        if (q.period !== period || m.settlement_ts.slice(0, 10) !== on)
          throw new Error(`Kalshi ${m.ticker} did not settle with the rest of its event`);
        if (
          (m.result !== "yes" && m.result !== "no") ||
          isAbove(figure, q.above) !== (m.result === "yes")
        ) {
          throw new Error(
            `Kalshi ${m.ticker} paid ${m.result || "nobody"}, which ${figure} doesn't explain`,
          );
        }
        return [q.above, m.result, volume([m])];
      });
      questions.sort((a, b) => Number(b[0]) - Number(a[0]));
      return {
        event,
        period,
        paid: { on, figure, official: first.length > 0 },
        later,
        questions,
        changed: questions
          .filter(([above, paid]) => later.some(([, f]) => isAbove(f, above) !== (paid === "yes")))
          .map(([above]) => above),
      };
    })
    .sort((a, b) => a.period.localeCompare(b.period));
}

const cents = (contracts: string) => BigInt(contracts.replace(".", ""));

function tally(reports: readonly Report[], counts: (r: Report, above: string) => boolean): Tally {
  const chosen = reports.flatMap((r) =>
    r.questions.filter(([above]) => counts(r, above)).map((q) => ({ r, contracts: q[2] })),
  );
  const total = chosen
    .reduce((sum, c) => sum + cents(c.contracts), 0n)
    .toString()
    .padStart(3, "0");
  return {
    reports: new Set(chosen.map((c) => c.r)).size,
    questions: chosen.length,
    contracts: `${total.slice(0, -2)}.${total.slice(-2)}`,
  };
}

export function toSeriesAnswers(
  urls: Pick<SeriesAnswers, "questions_url" | "figures_url">,
  reports: Report[],
): SeriesAnswers {
  if (reports.length === 0) throw new Error(`no settled questions at ${urls.questions_url}`);
  return {
    ...urls,
    followed: tally(reports, (r) => r.later.length > 0),
    changed: tally(reports, (r, above) => r.changed.includes(above)),
    reports,
  };
}
