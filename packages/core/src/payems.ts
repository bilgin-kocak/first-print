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
export const PAYEMS_EXTRACTOR_ID = "alfred-payems-change/1";

/** ALFRED's CSV of PAYEMS as published on `vintage` (YYYY-MM-DD), starting at `from` (YYYY-MM-01). */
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
      /** Months published after `period` in this vintage: 0 for the first print, 1 and 2 for the monthly revisions. */
      monthsAfter: number;
    }
  | { ok: false; reason: string };

const HEADER = /^observation_date,PAYEMS_(\d{4})(\d{2})(\d{2})$/;
const ROW = /^(\d{4})-(\d{2})-01,(\d+|\.)$/;

export function extractPayemsChange(csv: string, period: number): PayemsExtraction {
  const refuse = (reason: string): PayemsExtraction => ({ ok: false, reason });
  if (csv.includes("\r")) return refuse("unexpected carriage returns");
  const lines = csv.replace(/\n$/, "").split("\n");
  const head = HEADER.exec(lines[0] ?? "");
  if (!head) return refuse(`unexpected header ${JSON.stringify(lines[0] ?? "")}`);
  const vintage = `${head[1]}-${head[2]}-${head[3]}`;

  const rows: Array<{ month: number; level: bigint | null }> = [];
  for (const line of lines.slice(1)) {
    const m = ROW.exec(line);
    if (!m) return refuse(`unexpected row ${JSON.stringify(line)}`);
    const month = Number(m[1]) * 12 + Number(m[2]) - 1;
    const prev = rows.at(-1);
    if (prev && month !== prev.month + 1) return refuse(`rows are not consecutive months at ${line}`);
    rows.push({ month, level: m[3] === "." ? null : BigInt(m[3]!) });
  }

  const year = Math.floor(period / 100);
  const mon = period % 100;
  if (!Number.isInteger(period) || mon < 1 || mon > 12) return refuse(`bad period ${period}`);
  const target = year * 12 + mon - 1;
  const i = rows.findIndex((r) => r.month === target);
  if (i < 1) return refuse(i === -1 ? `${period} is not in this vintage` : `the month before ${period} is not in this vintage`);
  const level = rows[i]!.level;
  const previous = rows[i - 1]!.level;
  if (level === null || previous === null) return refuse(`a level for ${period} or the month before is missing`);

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

/** FIRST, REV1 and REV2 follow from how many later months the vintage holds; BENCH comes after that. */
export function checkPayemsLabel(label: string, monthsAfter: number): string | undefined {
  const expected: Record<string, (n: number) => boolean> = {
    FIRST: (n) => n === 0,
    REV1: (n) => n === 1,
    REV2: (n) => n === 2,
    BENCH: (n) => n >= 3,
  };
  const ok = expected[label];
  if (!ok) return `unknown label ${label}`;
  return ok(monthsAfter) ? undefined : `${label} doesn't fit a vintage with ${monthsAfter} later month(s)`;
}

/**
 * 08:30 America/New_York on `date` (YYYY-MM-DD), as unix seconds: BLS's
 * Employment Situation release time. US daylight time runs from the second
 * Sunday of March to the first Sunday of November.
 */
export function blsReleaseTime(date: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) throw new Error(`bad date ${date}`);
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const nthSunday = (month: number, n: number) => {
    const first = new Date(Date.UTC(y, month - 1, 1)).getUTCDay();
    return 1 + ((7 - first) % 7) + 7 * (n - 1);
  };
  const day = Date.UTC(y, mo - 1, d);
  const dstStart = Date.UTC(y, 2, nthSunday(3, 2));
  const dstEnd = Date.UTC(y, 10, nthSunday(11, 1));
  const offsetHours = day >= dstStart && day < dstEnd ? 4 : 5;
  return Date.UTC(y, mo - 1, d, 8 + offsetHours, 30) / 1000;
}
