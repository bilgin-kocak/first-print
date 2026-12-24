/**
 * Download the two documents in which the US National Hurricane Center gave Hurricane Patricia's pressure at landfall,
 * hash and extract them, and write fixtures/storms/index.json. Needs network access. A document already on disk is kept,
 * with what was recorded about its download, unless --refresh is given.
 *
 *   pnpm fetch:storms [--refresh]
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { NHC_EXTRACTOR_ID, SERIES, sha256Hex } from "@first-print/core";
import { extractLandfall } from "@first-print/core/extract";
import { repoRoot } from "@first-print/watcher";
import { download } from "./download";
import { type StormIndexEntry, type StormIndexFile, loadStormIndex } from "./storm-fixtures";

const SOURCES = [
  { url: "https://www.nhc.noaa.gov/archive/text/TCUEP5/2015/TCUEP5.201510232328.txt", label: "UPDATE", expected: 920n },
  { url: "https://www.nhc.noaa.gov/data/tcr/EP202015_Patricia.pdf", label: "REPORT", expected: 932n },
];

const refresh = process.argv.includes("--refresh");
const root = repoRoot();
const dir = join(root, "fixtures/storms");
mkdirSync(dir, { recursive: true });
const known = existsSync(join(dir, "index.json")) ? loadStormIndex(root).entries : [];

const entries: StormIndexEntry[] = [];
for (const { url, label, expected } of SOURCES) {
  const file = basename(url);
  const old = known.find((e) => e.file === file);
  const got = old && existsSync(join(dir, file)) && !refresh ? { bytes: readFileSync(join(dir, file)), meta: { retrieved_at: old.retrieved_at, http: old.http } } : download(url);
  const x = await extractLandfall(got.bytes);
  if (!x.ok) throw new Error(`refusing ${url}: ${x.reason}`);
  if (x.label !== label || x.value !== expected) throw new Error(`${url} reads ${x.label} ${x.value}, expected ${label} ${expected}`);
  writeFileSync(join(dir, file), got.bytes);
  entries.push({
    file,
    url,
    ...got.meta,
    size: got.bytes.length,
    sha256: sha256Hex(got.bytes),
    series: SERIES.NHC_LANDFALL_MB.id,
    period: x.period,
    label: x.label,
    storm: x.storm,
    name: x.name,
    value: x.value.toString(),
    released_at: new Date(x.releasedAt * 1000).toISOString().replace(/\.\d{3}Z$/, "Z"),
  });
  console.log(`✅ ${label} ${file}: ${x.value} mb, out ${entries.at(-1)!.released_at}`);
}

const out: StormIndexFile = {
  description:
    "US National Hurricane Center documents that give a hurricane's central pressure at landfall, byte for byte. Attested-only: the center posts no hash of them. The bulletin gives its own time. The report gives a date without an hour, so released_at is the end of that day, UTC.",
  generated_by: "scripts/fetch-storms.ts",
  extractor: NHC_EXTRACTOR_ID,
  entries,
};
writeFileSync(join(dir, "index.json"), `${JSON.stringify(out, null, 2)}\n`);
