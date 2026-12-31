/**
 * New York's days on the page (Bets.tsx): the markets on the coming ones, what became of the last
 * ones, and the check of a figure against the weather service's own report.
 */
import { useEffect, useState } from "react";
import {
  STATIONS,
  bulletinText,
  bytesToHex,
  extractCorrectedHigh,
  extractDailyHigh,
  iowaAnswers,
  periodDay,
  sha256Hex,
  utf8,
  type Station,
} from "@first-print/core";
import { readPeriod } from "./chain";
import { NEW_YORK, type Deployment, type VintageRecord } from "./data";
import { TOMORROW } from "./figures";
import { labelName, monthDay } from "./format";
import type { MarketChain } from "./market-chain";
import { owed, type Contest, type Pair } from "./next";

const HOUR = 3_600;
/** When the two reports usually come out, in hours after the day began in New York. */
const USUAL = { EVENING: 16.5, MORNING: 25.5 };
/** Our job reads a report within the hour, and then anyone can challenge the figure for another. */
const UNTIL_FINAL = 2 * HOUR;

const iso = (seconds: number) => new Date(seconds * 1000).toISOString();

/** A day's name on the page: "Dec 28". */
export const dayName = (period: number) => monthDay(periodDay(period)! / 1000);

/** The pairs of markets on New York's days, the earliest day first. */
export function dayPairs(d: Deployment): Pair[] {
  const markets = d.markets.filter((m) => m.series === NEW_YORK.id);
  return markets
    .flatMap((onFirst): Pair[] => {
      const onLater = markets.find(
        (m) => m.period === onFirst.period && m.policy === "Label(MORNING)",
      );
      if (onFirst.policy !== "FirstPrint" || !onLater) return [];
      // Betting ends as the day begins.
      const begins = onFirst.betting_closes_at;
      const contest = (record: typeof onFirst, label: keyof typeof USUAL): Contest => {
        const out = begins + USUAL[label] * HOUR;
        return {
          record,
          version: labelName(label),
          releasedAt: iso(out),
          about: true,
          settlesFrom: out + UNTIL_FINAL,
        };
      };
      return [
        {
          figure: TOMORROW,
          period: onFirst.period,
          question: onFirst.question,
          closesAt: begins,
          contests: [contest(onFirst, "EVENING"), contest(onLater, "MORNING")],
        },
      ];
    })
    .sort((a, b) => a.period - b.period);
}

/** One of New York's days: the figures that the oracle has of it, and its markets. */
export interface Day {
  period: number;
  reports: VintageRecord[];
  pair?: Pair;
}

/** The days that have begun, the last one first. `now` in unix seconds. */
export function pastDays(d: Deployment, now: number): Day[] {
  const pairs = dayPairs(d).filter((p) => p.closesAt <= now);
  const reports = d.vintages.filter((v) => v.series === NEW_YORK.id && !v.voided_tx);
  const periods = new Set([...pairs, ...reports].map((x) => x.period));
  return [...periods]
    .sort((a, b) => b - a)
    .map((period) => ({
      period,
      reports: reports.filter((v) => v.period === period),
      pair: pairs.find((p) => p.period === period),
    }));
}

/** What a visitor's bet on a day has come to: it waits for a report, it won, or it lost. */
export type BetDay = "waits" | "won" | "lost";

/** How often the days that aren't decided are asked for again, and those that gave no answer. */
export const AGAIN_MS = { waits: 60_000, failed: 10_000 };

/** What `user` has in one market, or nothing once it is collected. */
async function betIn(chain: MarketChain, id: bigint, user: string): Promise<BetDay | undefined> {
  const p = await chain.position(id, user);
  if (p.claimed || p.yes + p.no === 0n) return undefined;
  const m = await chain.market(id);
  if (m.state.tag === "Open") return "waits";
  return owed(m, p) > 0n ? "won" : "lost";
}

interface BetDays {
  days: ReadonlyMap<number, BetDay>;
  /** Some days gave no answer. They are asked for again. */
  failed: boolean;
}
const NONE: BetDays = { days: new Map(), failed: false };

/** The days among `pairs` on which `user` has a bet and hasn't collected it. */
export function useBetDays(
  chain: MarketChain | undefined,
  pairs: readonly Pair[],
  user: string | undefined,
): BetDays {
  const [found, setFound] = useState<BetDays & { of?: string }>(NONE);
  // The page's clock makes a new list every few seconds, mostly of the same days.
  const ids = pairs.map((p) => `${p.period}:${p.contests.map((c) => c.record.id).join(",")}`);
  const key = ids.join(" ");
  useEffect(() => {
    if (!chain || !user || !key) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const days = new Map<number, BetDay>();
    const look = async (asked: readonly string[]) => {
      const again: string[] = [];
      let failed = false;
      await Promise.all(
        asked.map(async (day) => {
          const [name, markets] = day.split(":") as [string, string];
          const period = Number(name);
          try {
            const has = await Promise.all(
              markets.split(",").map((id) => betIn(chain, BigInt(id), user)),
            );
            const is = (["won", "waits", "lost"] as const).find((x) => has.includes(x));
            if (is) days.set(period, is);
            else days.delete(period);
            if (is && is !== "lost") again.push(day);
          } catch (e) {
            console.warn(e);
            failed = true;
            again.push(day);
          }
        }),
      );
      if (!live) return;
      setFound({ of: user, days: new Map(days), failed });
      if (again.length > 0)
        timer = setTimeout(() => void look(again), failed ? AGAIN_MS.failed : AGAIN_MS.waits);
    };
    void look(key.split(" "));
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [chain, user, key]);
  return found.of === user ? found : NONE;
}

const stationOf = (series: string): Station | undefined =>
  Object.values(STATIONS).find((s) => s.series === series);

/** What a report says, read as the attestors read it, and the hash of its text. */
export function readReport(raw: string, v: Pick<VintageRecord, "series" | "period" | "label">) {
  const station = stationOf(v.series);
  if (!station) throw new Error(`no station for ${v.series}`);
  const x =
    v.label === "CORRECTED"
      ? extractCorrectedHigh(raw, station, v.period)
      : extractDailyHigh(raw, station);
  const text = bulletinText(raw);
  if (!x.ok || !text || x.period !== v.period || x.label !== v.label) return undefined;
  return { value: x.value, hash: sha256Hex(utf8(text)) };
}

export interface ReportCheck {
  ok: boolean;
  text: string;
}

/**
 * Downloads the reports behind a day's figures and compares each one with what the oracle holds:
 * the high, and the hash of the text. Throws if the archive or the oracle can't be read.
 */
export async function checkReports(
  d: Deployment,
  records: readonly VintageRecord[],
): Promise<ReportCheck> {
  const { series, period } = records[0]!;
  const [stored, ...reports] = await Promise.all([
    readPeriod(d, series, period),
    ...records.map(async (v) => {
      const res = await fetch(iowaAnswers(v.source_url!));
      if (!res.ok) throw new Error(`${v.source_url} answered ${res.status}`);
      return readReport(await res.text(), v);
    }),
  ]);
  const wrong = records.find((v, i) => {
    const report = reports[i];
    const on = stored.vintages.findLast(
      (x) => x.input.label === v.label && x.status.tag !== "Voided",
    )?.input;
    return !report || on?.value !== report.value || bytesToHex(on.doc_sha256) !== report.hash;
  });
  if (wrong)
    return {
      ok: false,
      text: `The ${labelName(wrong.label).toLowerCase()} doesn’t say what the oracle holds.`,
    };
  const [one] = records;
  return {
    ok: true,
    text:
      records.length === 1
        ? `Your browser read the ${labelName(one!.label).toLowerCase()} and the oracle. The high and the text’s hash match.`
        : "Your browser read the reports and the oracle. The highs and the texts’ hashes match.",
  };
}
