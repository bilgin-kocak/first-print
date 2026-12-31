/**
 * Where Paris's two numbers for a day come from (packages/core/src/paris.ts has the rules for
 * reading them): the airport's reports from Iowa State University's archive, and the climate record
 * from the weather service's own file of the last two years, under its open licence.
 *
 * The service puts that file out anew every morning, and no earlier edition stays there. So the
 * time of the edition that was read stands in fixtures/paris/index.json, with our copy of it. Later
 * the day still has to have the same line in the file.
 */
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import {
  SERIES,
  dayPeriod,
  isoSeconds,
  parisLastReport,
  parisMidnight,
  periodDay,
  readParisRecord,
  readParisReports,
  sha256Hex,
  unixSeconds,
  utf8,
  type ParisHigh,
} from "@first-print/core";
import type { AttestedFigure } from "./attest";
import { readJson, repoRoot } from "./fixtures";
import { RefusedError } from "./pipeline";

/** One of the two numbers for one day, in one of the files of fixtures/paris/. */
export interface ParisDocument {
  file: string;
  url: string;
  period: number;
  label: (typeof SERIES.PAR_HIGH_TEMP_C.labels)[number];
  /** Tenths of a degree Celsius */
  value: string;
  released_at: string;
  /** Of the lines that were read, which are the same in every edition: what the oracle stores. */
  doc_sha256: string;
}
type Which = Pick<ParisDocument, "period" | "label">;

const DAY = 86_400_000;

/** The archive's list of the airport's reports of one day. */
export function parisReportsUrl(period: number): string {
  const next = dayPeriod(periodDay(period)! + DAY);
  const [from, until] = [period, next].map(
    (day) => `${isoSeconds(parisMidnight(day) * 1000).slice(0, 16)}Z`,
  );
  return `https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py?station=LFPG&data=metar&sts=${from}&ets=${until}&format=onlycomma`;
}

/** The service's file with the days of `year` and of the year before. */
export const parisRecordUrl = (year: number): string =>
  `https://meteofrance.s3.sbg.io.cloud.ovh.net/data/synchro_ftp/BASE/QUOT/Q_95_latest-${year - 1}-${year}_RR-T-Vent.csv.gz`;

/** What a file says about the day. */
export function readParis({ period, label }: Which, file: Uint8Array): ParisHigh {
  const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
  if (label === "REPORTS") return readParisReports(text(file), period);
  try {
    return readParisRecord(text(gunzipSync(file)), period);
  } catch (e) {
    return { ok: false, reason: `the file can't be unpacked: ${(e as Error).message}` };
  }
}

export const parisDocHash = (x: { document: string }): string => sha256Hex(utf8(x.document));

/**
 * One of the numbers with its time: that of the day's last report, or that of the edition of the
 * climate record that our copy is from.
 */
export function parisFigure(
  which: Which,
  file: Uint8Array,
  url: string,
  root = repoRoot(),
): AttestedFigure {
  const { period, label } = which;
  const refuse = (why: string) => new RefusedError(`${url}: ${why}`);
  const x = readParis(which, file);
  if (!x.ok) throw refuse(x.reason);
  const docSha256 = parisDocHash(x);
  let releasedAt = parisLastReport(period);
  if (label === "RECORD") {
    const index = readJson<{ entries: ParisDocument[] }>(join(root, "fixtures/paris/index.json"));
    const copy = index.entries.find((d) => d.period === period && d.label === label);
    if (!copy) throw refuse(`there is no copy of the edition with ${period}`);
    if (copy.doc_sha256 !== docSha256) throw refuse(`the line of ${period} isn't our copy's`);
    releasedAt = unixSeconds(copy.released_at);
  }
  const { value, extractor } = x;
  return {
    series: SERIES.PAR_HIGH_TEMP_C.id,
    period,
    label,
    value,
    releasedAt,
    docSha256,
    extractor,
  };
}
