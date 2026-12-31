/**
 * Download the two documents that disagree about Paris's highest temperature on April 6 and April
 * 15, 2026: the reports of Charles de Gaulle airport of those days, from Iowa State University's
 * archive, and the climate record of France's weather service. Extracts both and writes
 * fixtures/paris/index.json. Needs network access. Documents already there are kept unless --refresh
 * is given.
 *
 *   pnpm fetch:paris [--refresh]
 */
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import {
  PARIS_RECORD_ID,
  PARIS_REPORTS_ID,
  isoSeconds,
  parisLastReport,
  sha256Hex,
} from "@first-print/core";
import {
  parisDocHash,
  parisRecordUrl,
  parisReportsUrl,
  readParis,
  repoRoot,
  writeJson,
} from "@first-print/watcher";
import { download, keepOrFetch, recordedDownload } from "./download";
import { loadParisIndex, type ParisIndexEntry, type ParisIndexFile } from "./paris-fixtures";

const DAYS = [
  { period: 20260406, REPORTS: 210n, RECORD: 178n },
  { period: 20260415, REPORTS: 220n, RECORD: 189n },
];

const root = repoRoot();
const dir = join(root, "fixtures/paris");
mkdirSync(dir, { recursive: true });
const known = existsSync(join(dir, "index.json")) ? loadParisIndex(root).entries : [];

const entries: ParisIndexEntry[] = [];
for (const { period, ...expected } of DAYS) {
  for (const label of ["REPORTS", "RECORD"] as const) {
    const url =
      label === "REPORTS" ? parisReportsUrl(period) : parisRecordUrl(Math.floor(period / 10_000));
    const file = label === "REPORTS" ? `LFPG-${period}.csv` : url.split("/").at(-1)!;
    const had = [...entries, ...known].find((e) => e.file === file);
    const { bytes, meta } = await keepOrFetch(join(dir, file), recordedDownload(had), () =>
      download(url),
    );
    const x = readParis({ period, label }, bytes);
    if (!x.ok) throw new Error(`refusing ${url}: ${x.reason}`);
    if (x.value !== expected[label])
      throw new Error(`${url} reads ${x.value} for ${period}, expected ${expected[label]}`);
    const edition = meta.http.last_modified;
    if (label === "RECORD" && !edition) throw new Error(`${url} doesn't say when it came out`);
    const out = label === "REPORTS" ? parisLastReport(period) * 1000 : Date.parse(edition!);
    entries.push({
      file,
      url,
      ...meta,
      size: bytes.length,
      sha256: sha256Hex(bytes),
      doc_sha256: parisDocHash(x),
      period,
      label,
      value: x.value.toString(),
      released_at: isoSeconds(out),
    });
    console.log(`✅ ${period} ${label} ${file}: ${Number(x.value) / 10} °C, ${isoSeconds(out)}`);
  }
}

const out: ParisIndexFile = {
  description:
    "Paris's highest temperature on two days, twice: in the half-hourly reports of Charles de Gaulle airport (REPORTS), as Iowa State University's archive has them, and in the climate record of France's weather service (RECORD). Attested-only: neither has a hash that the service posted. doc_sha256 is the hash of the lines that were read: the day's 48 reports, or the names of the record's columns and the station's line. The service puts the record out anew every morning; released_at is the time of the edition that is here. The values are in tenths of a degree Celsius.",
  generated_by: "scripts/fetch-paris.ts",
  extractors: [PARIS_REPORTS_ID, PARIS_RECORD_ID],
  licence:
    "The climate record is Météo-France's “Données climatologiques de base - quotidiennes”, under the Licence Ouverte / Open Licence 2.0 (https://www.data.gouv.fr/datasets/donnees-climatologiques-de-base-quotidiennes).",
  entries,
};
writeJson(join(dir, "index.json"), out);
