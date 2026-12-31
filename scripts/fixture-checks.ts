/**
 * What `pnpm verify:fixtures` checks, without a network. Each check takes the
 * repository's root, so the tests can hand it a copy with one thing changed.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  checkPayemsLabel,
  extractPayemsChange,
  formatPeriod,
  formatQuarterPeriod,
  parisLastReport,
  scaled,
  sha256Hex,
  unixSeconds,
  type OfficialPosting,
} from "@first-print/core";
import {
  extractLandfall,
  extractReleaseFromPdf,
  type ReleaseFigures,
} from "@first-print/core/extract";
import {
  parisDocHash,
  paths,
  readJson,
  readParis,
  type BeaIndexEntry,
  type BeaIndexFile,
  type BeaSource,
  type PostingsFile,
} from "@first-print/watcher";
import { loadLaborIndex } from "./labor-fixtures";
import { loadParisIndex } from "./paris-fixtures";
import { loadStormIndex } from "./storm-fixtures";
import { loadWeatherIndex, readWeather, weatherHash } from "./weather-fixtures";

/** One line of the table that the command prints. */
export interface Row {
  release: string;
  label: string;
  value: string;
  prices: string;
  released: string;
  posted: string;
  hash: string;
  /** What the check showed, if there is no problem. */
  finding: string;
  problems: string[];
}

export const GOV_ANCHORED = "verified: government-anchored";
const NONE = "—";
const pct = (tenths: bigint) => `${scaled(tenths, 1)}%`;
/** 2026-10-29T12:30:00Z → 2026-10-29 12:30 */
const short = (iso: string) => iso.replace("T", " ").replace(/:\d{2}Z$/, "");

/** Reads a file and compares its hash with the one that was recorded when it was downloaded. */
function readRecorded(dir: string, entry: { file: string; sha256: string }) {
  const bytes = new Uint8Array(readFileSync(join(dir, entry.file)));
  const sha256 = sha256Hex(bytes);
  const problems =
    sha256 === entry.sha256
      ? []
      : [`file hash ${sha256.slice(0, 12)}… != index ${entry.sha256.slice(0, 12)}…`];
  return { bytes, sha256, problems };
}

/** Where the extractors, run now, read something else than what is recorded for the release. */
function misread({ growth, prices }: ReleaseFigures, expected: BeaSource["expected"]): string[] {
  const problems: string[] = [];
  if (
    prices.ok
      ? prices.extraction.value.toString() !== expected.prices
      : expected.prices !== undefined
  ) {
    problems.push(
      `prices ${prices.ok ? prices.extraction.value : prices.reason} != expected ${expected.prices ?? "none"}`,
    );
  }
  if (!growth.ok) return [...problems, `extractor refused: ${growth.reason}`];
  for (const k of ["label", "period", "value"] as const) {
    const read = growth.extraction[k].toString();
    if (read !== String(expected[k])) problems.push(`${k} ${read} != expected ${expected[k]}`);
  }
  return problems;
}

/** Compares a document's hash with the memo of the posting that belongs to it. */
function againstMemo(
  sha256: string,
  { growth }: ReleaseFigures,
  posting: OfficialPosting,
  source: BeaSource | undefined,
) {
  if (posting.memo_hex === sha256) {
    const early = growth.ok && growth.extraction.releasedAt > unixSeconds(posting.posted_at);
    return {
      hash: "✅ = memo",
      finding: GOV_ANCHORED,
      problems: early ? ["posted before the release time"] : [],
    };
  }
  const hash = "❌ ≠ memo";
  // The one file that BEA replaced after Commerce had posted its hash. The proof that we would
  // refuse it.
  if (source?.expected_posting_tx === posting.tx_hash)
    return { hash, finding: "refused as expected: document replaced after posting", problems: [] };
  return {
    hash,
    finding: NONE,
    problems: [`memo ${posting.memo_hex.slice(0, 12)}… != sha256 ${sha256.slice(0, 12)}…`],
  };
}

/** BEA's PDFs: their hashes, what the extractors read in them, and Commerce's postings. */
export async function checkBea(root: string) {
  const p = paths(root);
  const index = readJson<BeaIndexFile>(p.beaIndex);
  const { account, postings } = readJson<PostingsFile>(p.postings);
  const { sources } = readJson<{ sources: BeaSource[] }>(p.beaSources);
  const figures = new Map<string, ReleaseFigures>();

  const check = async (entry: BeaIndexEntry): Promise<Row> => {
    const { bytes, sha256, problems } = readRecorded(p.beaDir, entry);
    const read = await extractReleaseFromPdf(bytes);
    figures.set(entry.file, read);
    problems.push(...misread(read, entry.expected));
    const posting = postings.find((x) => x.tx_hash === entry.posting?.tx_hash);
    if (entry.posting && !posting)
      problems.push(`posting ${entry.posting.tx_hash} missing from postings.json`);
    const source = sources.find((s) => s.file === entry.file);
    const memo = posting
      ? againstMemo(sha256, read, posting, source)
      : { hash: "no posting", finding: "extractor test only", problems: [] };
    const x = read.growth.ok ? read.growth.extraction : undefined;
    return {
      release: `${formatQuarterPeriod(entry.expected.period)} ${entry.file}`,
      label: x?.label ?? NONE,
      value: x ? pct(x.value) : NONE,
      prices: read.prices.ok ? pct(read.prices.extraction.value) : NONE,
      released: x ? short(x.releasedAtIso) : NONE,
      posted: posting ? short(posting.posted_at) : NONE,
      hash: memo.hash,
      finding: memo.finding,
      problems: [...problems, ...memo.problems],
    };
  };

  const rows: Row[] = [];
  for (const entry of index.entries) rows.push(await check(entry));
  const known = new Set(index.entries.map((e) => e.posting?.tx_hash));
  for (const x of postings) {
    if (known.has(x.tx_hash)) continue;
    const blank = { label: NONE, value: NONE, prices: NONE, released: NONE, finding: NONE };
    rows.push({
      ...blank,
      release: `posting ${x.tx_hash.slice(0, 12)}…`,
      posted: short(x.posted_at),
      hash: "no fixture",
      problems: ["official posting without a fixture"],
    });
  }
  return {
    rows,
    figures,
    account,
    pdfs: index.entries.length,
    postings: postings.length,
    pdfjs: index.pdfjs_dist,
  };
}

/**
 * For a figure without a government hash: only the file's own hash and the extraction can be
 * checked.
 */
const ATTESTED_ONLY = {
  prices: NONE,
  posted: NONE,
  hash: "no gov. hash",
  finding: "verified: attested-only",
};

/** The payroll figures from the St. Louis Fed's archive. */
export function checkLabor(root: string): Row[] {
  return loadLaborIndex(root).entries.map((entry) => {
    const { bytes, problems } = readRecorded(join(root, "fixtures/labor"), entry);
    const x = extractPayemsChange(new TextDecoder().decode(bytes), entry.period);
    if (!x.ok) problems.push(`extractor refused: ${x.reason}`);
    else {
      if (x.value.toString() !== entry.expected)
        problems.push(`value ${x.value} != expected ${entry.expected}`);
      if (x.vintage !== entry.vintage) problems.push(`vintage ${x.vintage} != ${entry.vintage}`);
      const misfit = checkPayemsLabel(entry.label, x.monthsAfter);
      if (misfit) problems.push(misfit);
    }
    const value = x.ok ? `${x.value > 0n ? "+" : ""}${x.value}K` : NONE;
    return {
      ...ATTESTED_ONLY,
      release: `${formatPeriod(entry.period)} ${entry.file}`,
      label: entry.label,
      value,
      released: short(entry.released_at),
      problems,
    };
  });
}

/** The National Hurricane Center's two documents on one landfall. */
export async function checkStorms(root: string): Promise<Row[]> {
  const rows: Row[] = [];
  for (const entry of loadStormIndex(root).entries) {
    const { bytes, problems } = readRecorded(join(root, "fixtures/storms"), entry);
    const x = await extractLandfall(bytes);
    if (!x.ok) problems.push(`extractor refused: ${x.reason}`);
    else {
      const read = `${x.period} ${x.label} ${x.value} ${x.releasedAt}`;
      const recorded = `${entry.period} ${entry.label} ${entry.value} ${unixSeconds(entry.released_at)}`;
      if (read !== recorded) problems.push(`reads ${read}, the index says ${recorded}`);
    }
    rows.push({
      ...ATTESTED_ONLY,
      release: `${entry.storm} ${entry.file}`,
      label: entry.label,
      value: x.ok ? `${x.value} mb` : NONE,
      released: short(entry.released_at),
      problems,
    });
  }
  return rows;
}

/** The National Weather Service's reports on a day's highest temperature. */
export function checkWeather(root: string): Row[] {
  return loadWeatherIndex(root).entries.map((entry) => {
    const { bytes, problems } = readRecorded(join(root, "fixtures/weather"), entry);
    const raw = new TextDecoder().decode(bytes);
    if (weatherHash(raw) !== entry.doc_sha256)
      problems.push("the bulletin's hash isn't the index's");
    const x = readWeather(raw, entry);
    if (!x.ok) problems.push(`extractor refused: ${x.reason}`);
    else {
      const read = `${x.value} ${x.releasedAt}`;
      const recorded = `${entry.value} ${unixSeconds(entry.released_at)}`;
      if (read !== recorded) problems.push(`reads ${read}, the index says ${recorded}`);
    }
    return {
      ...ATTESTED_ONLY,
      release: `${formatPeriod(entry.period)} ${entry.file}`,
      label: entry.label,
      value: x.ok ? `${x.value}°F` : NONE,
      released: short(entry.released_at),
      problems,
    };
  });
}

/** Paris's highest temperature on two days, in the airport's reports and in the climate record. */
export function checkParis(root: string): Row[] {
  return loadParisIndex(root).entries.map((entry) => {
    const { period, label } = entry;
    const { bytes, problems } = readRecorded(join(root, "fixtures/paris"), entry);
    const x = readParis(entry, bytes);
    if (!x.ok) problems.push(`extractor refused: ${x.reason}`);
    else {
      const edition = Date.parse(entry.http.last_modified ?? "") / 1000;
      const released = label === "REPORTS" ? parisLastReport(period) : edition;
      const read = `${x.value} ${released} ${parisDocHash(x)}`;
      const recorded = `${entry.value} ${unixSeconds(entry.released_at)} ${entry.doc_sha256}`;
      if (read !== recorded) problems.push(`reads ${read}, the index says ${recorded}`);
    }
    return {
      ...ATTESTED_ONLY,
      release: `${formatPeriod(period)} ${entry.file}`,
      label,
      value: x.ok ? `${scaled(x.value, 1)}°C` : NONE,
      released: short(entry.released_at),
      problems,
    };
  });
}
