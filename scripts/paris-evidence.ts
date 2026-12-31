/**
 * Two evenings in April 2026 on which the thermometer at Charles de Gaulle airport jumped by
 * several degrees: what Polymarket paid on, what France's weather service has on record, what the
 * press wrote, and on how many other days the airport's reports and the record disagree.
 */
import { dayPeriod, parisMidnight, periodDay, readParisRecord } from "@first-print/core";
import { htmlToText } from "@first-print/core/extract-html";
import type { PolymarketEvent } from "./market-evidence";

/** An event on Paris's high, with one market for each whole degree. */
export type ParisEvent = Omit<PolymarketEvent, "markets"> & {
  markets: Array<
    PolymarketEvent["markets"][number] & { groupItemTitle: string; closedTime: string }
  >;
};

export interface PaidDay {
  period: number;
  url: string;
  title: string;
  volume_usd: number;
  /** The degree that was paid on, in °C. */
  paid: number;
  paid_at: string;
}

export interface Quoted {
  publisher: string;
  date: string;
  url: string;
  quote: string;
}

/** Every day with all of its reports and a checked maximum on record. */
export interface ComparedDays {
  from: number;
  to: number;
  days: number;
  /** On these the reports' whole degree is the record's, rounded. */
  same: number;
  /** On these the record is one degree higher or lower. */
  one_apart: number;
  further_apart: Array<{ period: number; reports: number; record: number }>;
  /** How many degrees the two are apart at most on the other days, without rounding. */
  others_within: number;
}

export interface ParisEvidence {
  retrieved_at: string;
  polymarket: {
    /** Its rule on what is changed later. */
    sentence: string;
    days: PaidDay[];
  };
  press: Quoted[];
  /** The reports cut into the record's days, and in `calendar` into Paris's own. */
  compared: { reports_url: string; record_url: string; calendar: ComparedDays } & ComparedDays;
}

const SENTENCE =
  "Any revisions to temperatures recorded after data is finalized for this market's timeframe will not be considered for this market's resolution.";
const HALF_HOUR = 1_800_000;
const DAY = 86_400_000;

/** The temperature in a report of the airport's: it stands before the dew point and the pressure. */
export function reportedDegrees(report: string): number | undefined {
  const said = / (M?\d{2})\/(?:M?\d{2})? Q\d{4}\b/.exec(report)?.[1];
  return said === undefined ? undefined : Number(said.replace("M", "-"));
}

/** When a day begins, in milliseconds. */
export const BEGINS = {
  /** The record's days run from 6:00 UTC to 6:00 UTC. */
  record: (period: number) => periodDay(period)! + 6 * 3_600_000,
  /** Polymarket's days, and those of the oracle's `REPORTS`, from midnight to midnight in Paris. */
  calendar: (period: number) => parisMidnight(period) * 1_000,
};

/**
 * The highest whole degree in the airport's reports of each day, for the days of 24 hours that have
 * a report every half hour. Cut elsewhere than the record's days, a warm night counts for another
 * day than in the record.
 */
export function reportedHighs(csv: string, begins = BEGINS.record): Map<number, number> {
  const degrees = new Map<number, number>();
  for (const line of csv.trimEnd().split(/\r?\n/).slice(1)) {
    const [, time, report] = /^LFPG,(\d{4}-\d{2}-\d{2} \d{2}:\d{2}),(.*)$/.exec(line) ?? [];
    const value = reportedDegrees(report ?? "");
    if (value !== undefined) degrees.set(Date.parse(`${time}Z`), value);
  }
  const highs = new Map<number, number>();
  const times = [...degrees.keys()].sort((a, b) => a - b);
  for (let utc = Math.floor(times[0]! / DAY) * DAY; utc <= times.at(-1)!; utc += DAY) {
    const [at, next] = [begins(dayPeriod(utc)), begins(dayPeriod(utc + DAY))];
    const day = Array.from({ length: 48 }, (_, i) => degrees.get(at + i * HALF_HOUR));
    if (next - at === DAY && day.every((d) => d !== undefined))
      highs.set(dayPeriod(utc), Math.max(...day));
  }
  return highs;
}

/** Sets them against the record of the same days, in the service's file. */
export function compareDays(reports: Map<number, number>, table: string): ComparedDays {
  const days = [...reports].flatMap(([period, high]) => {
    const x = readParisRecord(table, period);
    return x.ok ? [{ period, reports: high, record: Number(x.value) / 10 }] : [];
  });
  const apart = (d: (typeof days)[number]) => Math.abs(d.reports - Math.round(d.record));
  const others = days.filter((d) => apart(d) <= 1);
  const within = Math.max(...others.map((d) => Math.abs(d.reports - d.record)));
  return {
    from: days[0]!.period,
    to: days.at(-1)!.period,
    days: days.length,
    same: days.filter((d) => apart(d) === 0).length,
    one_apart: days.filter((d) => apart(d) === 1).length,
    further_apart: days.filter((d) => apart(d) > 1),
    others_within: Math.round(10 * within) / 10,
  };
}

/** What an event paid on, if it was settled by the rule that is quoted. */
export function paidDay(period: number, url: string, e: ParisEvent): PaidDay {
  if (!e.closed) throw new Error(`${e.slug} is still open`);
  if (!e.description.includes(SENTENCE) || !e.description.includes("Charles de Gaulle"))
    throw new Error(`${e.slug} has other rules`);
  const won = e.markets.filter((m) => (JSON.parse(m.outcomePrices) as string[])[0] === "1");
  const degree = /^(\d+)°C$/.exec(won[0]?.groupItemTitle ?? "")?.[1];
  if (won.length !== 1 || !degree) throw new Error(`${e.slug} didn't pay on one degree`);
  return {
    period,
    url,
    title: e.title,
    volume_usd: Math.round(Number(e.volume)),
    paid: Number(degree),
    paid_at: `${won[0]!.closedTime.slice(0, 19).replace(" ", "T")}Z`,
  };
}

/** Refuses an article that doesn't have the sentence. */
export function quoted(q: Quoted, html: string): Quoted {
  if (!htmlToText(html).includes(q.quote)) throw new Error(`${q.url} doesn't say "${q.quote}"`);
  return q;
}

export function toParisEvidence(
  from: Pick<ParisEvidence, "press" | "compared"> & { days: PaidDay[] },
  retrievedAt: string,
): ParisEvidence {
  return {
    retrieved_at: retrievedAt,
    polymarket: { sentence: SENTENCE, days: from.days },
    press: from.press,
    compared: from.compared,
  };
}
