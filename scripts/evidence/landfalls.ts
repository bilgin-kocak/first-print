/** How often the hurricane center's final report gives another pressure than its first bulletin. */
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { isoSeconds, sha256Hex } from "@first-print/core";
import { pdfToPages } from "@first-print/core/extract";
import {
  type Bulletin,
  type Documents,
  type MajorHurricane,
  bestTrack,
  cameAshoreMajor,
  majorHurricanes,
  readReport,
  sentAround,
  strongest,
  toLandfalls,
} from "../landfalls";
import { curl, writeFixture as write } from "../sources";

const SITE = "https://www.nhc.noaa.gov";
const SEASONS = { from: 2015, to: 2025 };
/** What the site calls an ocean on the page of a season and in the names of bulletins. */
const BASINS = [
  { id: "AL", season: "atl", bulletins: "AT" },
  { id: "EP", season: "epac", bulletins: "EP" },
] as const;
/** Between two requests, in milliseconds. */
const PAUSE = 500;
/** The documents are 500 MB together, so a second run reads them from here. */
const CACHE = join(tmpdir(), "landfalls");

async function read(path: string): Promise<Buffer> {
  const file = join(CACHE, encodeURIComponent(path));
  if (!existsSync(file)) {
    await sleep(PAUSE);
    const bytes = curl(`${SITE}/${path}`);
    mkdirSync(CACHE, { recursive: true });
    writeFileSync(file, bytes);
  }
  return readFileSync(file);
}
const text = async (path: string) => (await read(path)).toString("utf8");

/** The updates (TCU) and advisories (TCP) on storms of one ocean, sent around a moment. */
async function bulletinsAround(ocean: string, at: number): Promise<Bulletin[]> {
  const year = new Date(at).getUTCFullYear();
  const found: Bulletin[] = [];
  for (const kind of ["TCU", "TCP"])
    for (const place of [1, 2, 3, 4, 5]) {
      const folder = `archive/text/${kind}${ocean}${place}/`;
      // There is no folder for a year without such bulletins.
      if (!(await text(folder)).includes(`href="${year}/"`)) continue;
      for (const file of sentAround(await text(`${folder}${year}/`), at)) {
        const path = `${folder}${year}/${file}`;
        const bytes = await read(path);
        const source = { source_url: `${SITE}/${path}`, sha256: sha256Hex(bytes) };
        found.push({ ...source, text: bytes.toString("utf8") });
      }
    }
  return found;
}

/** The documents on a storm, if it made landfall as a major hurricane. */
async function documentsOn(storm: MajorHurricane, ocean: string): Promise<Documents | undefined> {
  const pdf = await read(storm.report);
  const pages = await pdfToPages(new Uint8Array(pdf));
  const rows = bestTrack(pages, storm);
  if (!cameAshoreMajor(rows)) return undefined;
  const report = readReport(pages, rows, storm);
  return {
    report,
    source: { source_url: `${SITE}/${storm.report}`, sha256: sha256Hex(pdf) },
    bulletins: await bulletinsAround(ocean, strongest(report).at),
  };
}

/** Asks for one file at a time, on a first run for some 450. */
export async function landfalls(): Promise<void> {
  const reports = new Set<string>();
  const documents: Documents[] = [];
  for (let year = SEASONS.from; year <= SEASONS.to; year++)
    for (const { id, season, bulletins } of BASINS) {
      const page = await text(`data/tcr/index.php?season=${year}&basin=${season}`);
      for (const storm of majorHurricanes(page, id, year)) {
        // A storm that crossed into the other ocean is on both pages, with the same report.
        if (reports.has(storm.report)) continue;
        reports.add(storm.report);
        const found = await documentsOn(storm, bulletins);
        if (found) documents.push(found);
      }
    }
  // A document can be here from an earlier run.
  const oldest = Math.min(...readdirSync(CACHE).map((f) => statSync(join(CACHE, f)).mtimeMs));
  const evidence = toLandfalls(documents, SEASONS, isoSeconds(oldest));
  write("cases/landfalls.json", evidence);
  const { compared, differ, higher, lower, median_mb, largest_mb } = evidence.totals;
  console.log(
    `${reports.size} major hurricanes, ${documents.length} made landfall as one, ${compared} compared`,
  );
  console.log(
    `the final pressure differs for ${differ}: higher for ${higher}, lower for ${lower}; median ${median_mb} mb, largest ${largest_mb} mb`,
  );
  for (const { name, reason } of evidence.left_out) console.log(`left out: ${name}, ${reason}`);
}
