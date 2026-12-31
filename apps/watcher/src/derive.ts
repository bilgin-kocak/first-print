/**
 * Reads a recorded figure again from its official document, without a word from whoever recorded
 * it. The record only says which version is meant and where the document is. The run on GitHub that
 * contracts/witness asks for does this.
 *
 * Fail closed: the address has to be one where the agency, or the public archive of its documents,
 * keeps them. The document has to say by itself that it is this version, and a GDP figure needs
 * Commerce's hash of the document, read from mainnet. Anything else is refused.
 */
import { existsSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import {
  SERIES,
  STATIONS,
  alfredPayemsUrl,
  blsReleaseTime,
  checkPayemsLabel,
  checkPayemsRelease,
  dayBefore,
  extractCorrectedHigh,
  extractDailyHigh,
  extractPayemsChange,
  sha256Hex,
  utf8,
  type VintageInput,
} from "@first-print/core";
import { extractLandfall, type ReleaseFigure } from "@first-print/core/extract";
import type { VintageRecord, VersionKey } from "@first-print/chain";
import { attestedOnlyVintage, gdpVintage, type AttestedFigure } from "./attest";
import { downloadPdf } from "./bea";
import { paths, readJson, repoRoot, type PostingsFile } from "./fixtures";
import { HttpError, fetchWithRetry } from "./http";
import { RefusedError, prepareGdp } from "./pipeline";
import { archiveUrl, archivedBulletin } from "./weather";

/** Which version is meant, and where to look for it. */
export type Pointer = VersionKey & Pick<VintageRecord, "source_url" | "commerce_tx">;

export interface Sources {
  /** mainnet Horizon, for Commerce's postings */
  horizon: string;
  root?: string;
}

const BEA =
  /^https:\/\/www\.bea\.gov\/sites\/default\/files\/\d{4}-\d{2}\/gdp\dq\d{2}-[a-z0-9]+\.pdf$/;
const ALFRED = /&vintage_date=(\d{4}-\d{2}-\d{2})&cosd=(\d{4}-\d{2}-01)$/;
const NHC =
  /^https:\/\/www\.nhc\.noaa\.gov\/(?:archive\/text\/(TCU[A-Z]{2}\d)\/\d{4}\/\1\.\d{12}\.txt|data\/tcr\/[A-Z]{2}\d{6}_[A-Z][a-z]+\.pdf)$/;
const IOWA =
  /^https:\/\/mesonet\.agron\.iastate\.edu\/api\/1\/nwstext\/\d{12}-[A-Z]{4}-[A-Z]{4}\d{2}-[A-Z0-9]{6}(?:-[A-Z]{3})?$/;

const refuse = (url: string, why: string): never => {
  throw new RefusedError(`${url}: ${why}`);
};

/** The St. Louis Fed's server hangs up on a program that doesn't say what it is. */
const headers = { "User-Agent": "official-figure-reader/1.0" };

async function download(url: string): Promise<Uint8Array> {
  const res = await fetchWithRetry(url, { timeoutMs: 120_000, headers });
  if (!res.ok) throw new HttpError(url, res.status);
  return new Uint8Array(await res.arrayBuffer());
}

/**
 * A GDP release. Commerce's hash decides whether the file is the government's, so where BEA has
 * replaced it or can't be reached, our copy is as good as any.
 */
async function release(
  { period, label, commerce_tx }: Pointer,
  url: string,
  figure: ReleaseFigure,
  { horizon, root = repoRoot() }: Sources,
): Promise<{ series: string; vintage: VintageInput }> {
  if (!commerce_tx) return refuse(url, "the record names no posting of Commerce's");
  const { beaDir, postings } = paths(root);
  const known = readJson<PostingsFile>(postings).postings.find((p) => p.tx_hash === commerce_tx);
  const read = async (pdf: Uint8Array) => {
    // `prepareGdp` reads the memo from mainnet, and refuses if it isn't this file's hash.
    const posting = { tx_hash: commerce_tx, ledger: known?.ledger ?? 0, memo_hex: sha256Hex(pdf) };
    const g = await prepareGdp(pdf, { horizon, root, figure, postings: [posting] });
    const { extraction: x } = g;
    if (x.period !== period || x.label !== label) refuse(url, `it is ${x.label} of ${x.period}`);
    return { series: x.series, vintage: gdpVintage(x, g.docSha256, g.posting) };
  };
  const copy = join(beaDir, basename(url));
  return downloadPdf(url)
    .then((pdf) => read(pdf.bytes))
    .catch((e: unknown) => {
      if (existsSync(copy)) return read(new Uint8Array(readFileSync(copy)));
      throw e;
    });
}

/** One month's change in US jobs, from the St. Louis Fed's archive as it was on the release day. */
async function jobs({ period, label }: Pointer, url: string): Promise<AttestedFigure> {
  const [, vintage, from] = ALFRED.exec(url) ?? [];
  // The month before, because the figure is a change. With it, only the day is left to choose.
  const start = new Date(Date.UTC(Math.floor(period / 100), (period % 100) - 2, 1));
  if (
    !vintage ||
    from !== start.toISOString().slice(0, 10) ||
    alfredPayemsUrl(vintage, from) !== url
  )
    return refuse(url, "not an address of the archive for this month");
  const bytes = await download(url);
  const csv = new TextDecoder().decode(bytes);
  const x = extractPayemsChange(csv, period);
  if (!x.ok) return refuse(url, x.reason);
  if (x.vintage !== vintage) return refuse(url, `it is of ${x.vintage}`);
  const eve = await download(alfredPayemsUrl(dayBefore(vintage), from));
  const misfit =
    checkPayemsLabel(label, x.monthsAfter) ??
    checkPayemsRelease(label, csv, new TextDecoder().decode(eve));
  if (misfit) return refuse(url, misfit);
  const { value, extractor } = x;
  const series = SERIES.US_PAYEMS_CHG.id;
  const releasedAt = blsReleaseTime(vintage);
  return { series, period, label, value, releasedAt, extractor, docSha256: sha256Hex(bytes) };
}

/** A hurricane's pressure at landfall, from the center's bulletin or its final report. */
async function landfall(url: string): Promise<AttestedFigure> {
  const bytes = await download(url);
  const x = await extractLandfall(bytes);
  if (!x.ok) return refuse(url, x.reason);
  return { ...x, series: SERIES.NHC_LANDFALL_MB.id, docSha256: sha256Hex(bytes) };
}

/** A city's high of one day, from Iowa State University's archive of the service's reports. */
async function dailyHigh({ series, period, label }: Pointer, url: string): Promise<AttestedFigure> {
  const station = Object.values(STATIONS).find((s) => s.series === series)!;
  const text = await archivedBulletin(url);
  const x =
    label === "CORRECTED"
      ? extractCorrectedHigh(text, station, period)
      : extractDailyHigh(text, station);
  if (!x.ok) return refuse(url, x.reason);
  if (archiveUrl(text, x.releasedAt) !== url) return refuse(url, "it is another bulletin");
  return { ...x, series, docSha256: sha256Hex(utf8(text)) };
}

/** Where each series' documents may come from, and how to read them. */
const READERS: Record<string, { from: RegExp; read: typeof dailyHigh } | ReleaseFigure> = {
  [SERIES.US_REAL_GDP_SAAR.id]: "growth",
  [SERIES.US_GDP_2025Q3.id]: "growth",
  [SERIES.US_PCE_PRICES_SAAR.id]: "prices",
  [SERIES.US_PAYEMS_CHG.id]: { from: ALFRED, read: jobs },
  [SERIES.NHC_LANDFALL_MB.id]: { from: NHC, read: (_, url) => landfall(url) },
  ...Object.fromEntries(
    Object.values(STATIONS).map((s) => [s.series, { from: IOWA, read: dailyHigh }]),
  ),
};

/** What the document says about this version, as the oracle would have to hold it. */
export async function deriveVintage(v: Pointer, sources: Sources): Promise<VintageInput> {
  const { series, period, label, source_url: url } = v;
  if (!url) throw new RefusedError("the record names no document");
  const reader = READERS[series];
  if (!reader) throw new RefusedError(`no way to read ${series}`);
  if (typeof reader === "string") {
    if (!BEA.test(url)) return refuse(url, "not where BEA keeps its releases");
    const r = await release(v, url, reader, sources);
    return r.series === series ? r.vintage : refuse(url, `it is of ${r.series}`);
  }
  if (!reader.from.test(url)) return refuse(url, "not where these documents are kept");
  const x = await reader.read(v, url);
  if (x.period !== period || x.label !== label)
    return refuse(url, `it is ${x.label} of ${x.period}`);
  return attestedOnlyVintage(x);
}
