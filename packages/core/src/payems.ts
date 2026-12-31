/**
 * US total nonfarm payroll change (series US_PAYEMS_CHG), attested-only.
 *
 * No government hash exists for BLS releases, and bls.gov refuses automated
 * downloads, so the documents are ALFRED vintages of PAYEMS: the St. Louis
 * Fed's archive of the series exactly as BLS published it on each release
 * day. The CSV holds levels in thousands; the monthly change is
 * level(month) − level(month − 1) in that vintage.
 *
 * Fail closed: any header, row or month sequence other than the expected one
 * is refused, never repaired.
 */
import { easternOffsetHours, utcDay } from "./calendar";

export const PAYEMS_EXTRACTOR_ID = "alfred-payems-change/1";

/**
 * ALFRED's CSV of PAYEMS as published on `vintage` (YYYY-MM-DD), starting at `from` (YYYY-MM-01).
 */
export function alfredPayemsUrl(vintage: string, from: string): string {
  return `https://alfred.stlouisfed.org/graph/alfredgraph.csv?id=PAYEMS&vintage_date=${vintage}&cosd=${from}`;
}

export type PayemsExtraction =
  | {
      ok: true;
      extractor: typeof PAYEMS_EXTRACTOR_ID;
      /** Release date of this vintage, YYYY-MM-DD. */
      vintage: string;
      /** YYYYMM */
      period: number;
      /** Change in thousands of jobs. */
      value: bigint;
      level: bigint;
      previous: bigint;
      /**
       * Months published after `period` in this vintage: 0 for the first print, 1 and 2 for the
       * monthly revisions.
       */
      monthsAfter: number;
    }
  | { ok: false; reason: string };

const HEADER = /^observation_date,PAYEMS_(\d{4})(\d{2})(\d{2})$/;
const ROW = /^(\d{4})-(\d{2})-01,(\d+|\.)$/;

type Refusal = { ok: false; reason: string };
const refuse = (reason: string): Refusal => ({ ok: false, reason });

/** The day that a file is of, and its months, each one after the last. */
type Levels = {
  ok: true;
  vintage: string;
  rows: Array<{ month: number; level: bigint | null }>;
};

function readLevels(csv: string): Levels | Refusal {
  if (csv.includes("\r")) return refuse("unexpected carriage returns");
  const lines = csv.replace(/\n$/, "").split("\n");
  const head = HEADER.exec(lines[0] ?? "");
  if (!head) return refuse(`unexpected header ${JSON.stringify(lines[0] ?? "")}`);
  const vintage = `${head[1]}-${head[2]}-${head[3]}`;

  const rows: Levels["rows"] = [];
  for (const line of lines.slice(1)) {
    const m = ROW.exec(line);
    if (!m) return refuse(`unexpected row ${JSON.stringify(line)}`);
    const month = Number(m[1]) * 12 + Number(m[2]) - 1;
    const prev = rows.at(-1);
    if (prev && month !== prev.month + 1)
      return refuse(`rows are not consecutive months at ${line}`);
    rows.push({ month, level: m[3] === "." ? null : BigInt(m[3]!) });
  }
  return { ok: true, vintage, rows };
}

export function extractPayemsChange(csv: string, period: number): PayemsExtraction {
  const file = readLevels(csv);
  if (!file.ok) return file;
  const { vintage, rows } = file;
  const year = Math.floor(period / 100);
  const mon = period % 100;
  if (!Number.isInteger(period) || mon < 1 || mon > 12) return refuse(`bad period ${period}`);
  const target = year * 12 + mon - 1;
  const i = rows.findIndex((r) => r.month === target);
  if (i < 1)
    return refuse(
      i === -1
        ? `${period} is not in this vintage`
        : `the month before ${period} is not in this vintage`,
    );
  const level = rows[i]!.level;
  const previous = rows[i - 1]!.level;
  if (level === null || previous === null)
    return refuse(`a level for ${period} or the month before is missing`);

  return {
    ok: true,
    extractor: PAYEMS_EXTRACTOR_ID,
    vintage,
    period,
    value: level - previous,
    level,
    previous,
    monthsAfter: rows.length - 1 - i,
  };
}

/**
 * FIRST, REV1 and REV2 follow from how many later months the vintage holds; BENCH comes after that.
 */
export function checkPayemsLabel(label: string, monthsAfter: number): string | undefined {
  const expected: Record<string, (n: number) => boolean> = {
    FIRST: (n) => n === 0,
    REV1: (n) => n === 1,
    REV2: (n) => n === 2,
    BENCH: (n) => n >= 3,
  };
  const ok = expected[label];
  if (!ok) return `unknown label ${label}`;
  return ok(monthsAfter)
    ? undefined
    : `${label} doesn't fit a vintage with ${monthsAfter} later month(s)`;
}

/** The day before one, both as YYYY-MM-DD. */
export const dayBefore = (date: string): string =>
  new Date(Date.parse(date) - 86_400_000).toISOString().slice(0, 10);

/**
 * Why a file isn't the one of the day on which this version came out, if it isn't. ALFRED answers
 * for any day with the levels that stood then. So the same file of the day before has to have one
 * month less. Benchmarks come out every February, and the version is the first one after the two
 * revisions.
 */
export function checkPayemsRelease(label: string, csv: string, eve: string): string | undefined {
  const [file, before] = [readLevels(csv), readLevels(eve)];
  if (!file.ok) return file.reason;
  if (!before.ok) return before.reason;
  const day = file.vintage;
  if (before.vintage !== dayBefore(day)) return `${before.vintage} isn't the day before ${day}`;
  if (before.rows.length !== file.rows.length - 1) return `nothing new came out on ${day}`;
  // The file begins with the month before the version's own.
  const monthsAfter = file.rows.length - 2;
  if (label === "BENCH" && !(day.slice(5, 7) === "02" && monthsAfter < 15))
    return `${day} isn't the first benchmark after the revisions`;
  return undefined;
}

/**
 * 08:30 in New York on `date` (YYYY-MM-DD), as unix seconds: when the Employment Situation comes
 * out.
 */
export function blsReleaseTime(date: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const [y, mo, d] = [Number(m?.[1]), Number(m?.[2]) - 1, Number(m?.[3])];
  const midnight = m ? utcDay(y, mo, d) : undefined;
  if (midnight === undefined) throw new Error(`bad date ${date}`);
  return midnight / 1000 + (8 + easternOffsetHours(y, mo, d)) * 3600 + 30 * 60;
}
