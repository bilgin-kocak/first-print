/**
 * Download the two documents in which the US National Hurricane Center gave a hurricane's pressure
 * at landfall, for Patricia (Mexico, 2015) and Melissa (Jamaica, 2025), hash and extract them, and
 * write fixtures/storms/index.json. Needs network access. Documents already there are kept unless
 * --refresh is given.
 *
 *   pnpm fetch:storms [--refresh]
 */
import { existsSync, mkdirSync } from "node:fs";
import { basename, join } from "node:path";
import { NHC_EXTRACTOR_ID, SERIES, isoSeconds, sha256Hex } from "@first-print/core";
import { extractLandfall, pdfToPages } from "@first-print/core/extract";
import { repoRoot, writeJson } from "@first-print/watcher";
import { download, keepOrFetch, recordedDownload } from "./download";
import {
  type StormIndexEntry,
  type StormIndexFile,
  firstDated,
  loadStormIndex,
} from "./storm-fixtures";

const SOURCES = [
  {
    url: "https://www.nhc.noaa.gov/archive/text/TCUEP5/2015/TCUEP5.201510232328.txt",
    label: "UPDATE",
    expected: 920n,
  },
  {
    url: "https://www.nhc.noaa.gov/data/tcr/EP202015_Patricia.pdf",
    label: "REPORT",
    expected: 932n,
  },
  {
    url: "https://www.nhc.noaa.gov/archive/text/TCUAT3/2025/TCUAT3.202510281701.txt",
    label: "UPDATE",
    expected: 892n,
  },
  {
    url: "https://www.nhc.noaa.gov/data/tcr/AL132025_Melissa.pdf",
    label: "REPORT",
    expected: 897n,
  },
];

const root = repoRoot();
const dir = join(root, "fixtures/storms");
mkdirSync(dir, { recursive: true });
const known = existsSync(join(dir, "index.json")) ? loadStormIndex(root).entries : [];

const entries: StormIndexEntry[] = [];
for (const { url, label, expected } of SOURCES) {
  const file = basename(url);
  const old = recordedDownload(known.find((e) => e.file === file));
  const { bytes, meta } = await keepOrFetch(join(dir, file), old, () => download(url));
  const x = await extractLandfall(bytes);
  if (!x.ok) throw new Error(`refusing ${url}: ${x.reason}`);
  if (x.label !== label || x.value !== expected)
    throw new Error(`${url} reads ${x.label} ${x.value}, expected ${label} ${expected}`);
  const [cover] = label === "REPORT" ? await pdfToPages(bytes) : [];
  entries.push({
    file,
    url,
    ...meta,
    size: bytes.length,
    sha256: sha256Hex(bytes),
    series: SERIES.NHC_LANDFALL_MB.id,
    period: x.period,
    label: x.label,
    storm: x.storm,
    name: x.name,
    value: x.value.toString(),
    released_at: isoSeconds(x.releasedAt * 1000),
    first_dated: cover && firstDated(cover),
  });
  console.log(`✅ ${label} ${file}: ${x.value} mb, out ${entries.at(-1)!.released_at}`);
}

const out: StormIndexFile = {
  description:
    "US National Hurricane Center documents that give a hurricane's central pressure at landfall, byte for byte. Attested-only: the center posts no hash of them. The bulletin gives its own time. The report gives a date without an hour, so released_at is the end of that day, UTC. Both reports are later versions; first_dated is the day of the first one, from the cover.",
  generated_by: "scripts/fetch-storms.ts",
  extractor: NHC_EXTRACTOR_ID,
  entries,
};
writeJson(join(dir, "index.json"), out);
