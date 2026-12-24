/**
 * Offline check of every committed fixture (no network):
 *  1. each PDF still hashes to the SHA-256 recorded in fixtures/bea/index.json;
 *  2. the extractors, run again now, give the expected label, period, growth and PCE prices;
 *  3. the SHA-256 equals the memo of the Commerce posting for that release (fixtures/commerce/postings.json),
 *     or, for the one release BEA replaced after it was posted, the mismatch is detected and the document refused;
 *  4. every official posting is accounted for by a fixture;
 *  5. each labor CSV (fixtures/labor/, attested-only: no government hash exists) still hashes to its
 *     recorded SHA-256 and extracts to its expected payroll change, with a label that fits the vintage;
 *  6. the hurricane center's two documents on one landfall (fixtures/storms/, attested-only too) still hash and
 *     extract as recorded;
 *  7. BEA's web page for each release (fixtures/bea-html/) gives the same figures as its PDF.
 * Prints a table and exits 1 on any unexpected result.
 *
 *   pnpm verify:fixtures
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { checkPayemsLabel, extractPayemsChange, formatPeriod, formatQuarterPeriod, sha256Hex } from "@first-print/core";
import { extractLandfall, extractReleaseFromPdf, type ReleaseFigures } from "@first-print/core/extract";
import { paths, readJson, repoRoot, type BeaIndexFile, type BeaSource, type PostingsFile } from "@first-print/watcher";
import { loadLaborIndex } from "./labor-fixtures";
import { checkReleasePages } from "./release-pages";
import { loadStormIndex } from "./storm-fixtures";

const p = paths();
const index = readJson<BeaIndexFile>(p.beaIndex);
const postings = readJson<PostingsFile>(p.postings);
const { sources } = readJson<{ sources: BeaSource[] }>(p.beaSources);

const pct = (scaled: string | bigint) => {
  const v = BigInt(scaled);
  const sign = v < 0n ? "-" : "";
  const a = v < 0n ? -v : v;
  return `${sign}${a / 10n}.${a % 10n}%`;
};
const short = (iso: string) => iso.replace("T", " ").replace(/:\d{2}Z$/, "");

interface Row {
  release: string;
  label: string;
  value: string;
  prices: string;
  released: string;
  posted: string;
  hash: string;
  result: string;
  ok: boolean;
}

const rows: Row[] = [];
const covered = new Set<string>();
const extracted = new Map<string, ReleaseFigures>();
let failures = 0;

for (const entry of index.entries) {
  const problems: string[] = [];
  const bytes = new Uint8Array(readFileSync(join(p.beaDir, entry.file)));
  const sha = sha256Hex(bytes);
  if (sha !== entry.sha256) problems.push(`file hash ${sha.slice(0, 12)}… != index ${entry.sha256.slice(0, 12)}…`);

  const figures = await extractReleaseFromPdf(bytes);
  extracted.set(entry.file, figures);
  const { growth: r, prices } = figures;
  if (prices.ok ? prices.extraction.value.toString() !== entry.expected.prices : entry.expected.prices !== undefined) {
    problems.push(`prices ${prices.ok ? prices.extraction.value : prices.reason} != expected ${entry.expected.prices ?? "none"}`);
  }
  let label = "—";
  let value = "—";
  let released = "—";
  if (!r.ok) {
    problems.push(`extractor refused: ${r.reason}`);
  } else {
    const x = r.extraction;
    label = x.label;
    value = pct(x.value);
    released = short(x.releasedAtIso);
    if (x.label !== entry.expected.label) problems.push(`label ${x.label} != expected ${entry.expected.label}`);
    if (x.period !== entry.expected.period) problems.push(`period ${x.period} != expected ${entry.expected.period}`);
    if (x.value.toString() !== entry.expected.value) problems.push(`value ${x.value} != expected ${entry.expected.value}`);
  }

  const source = sources.find((s) => s.file === entry.file);
  const posting = entry.posting ? postings.postings.find((x) => x.tx_hash === entry.posting!.tx_hash) : undefined;
  let hash = "no posting";
  let result: string;
  if (entry.posting && !posting) problems.push(`posting ${entry.posting.tx_hash} missing from postings.json`);
  if (posting) {
    covered.add(posting.tx_hash);
    if (posting.memo_hex === sha) {
      hash = "✅ = memo";
      if (r.ok && r.extraction.releasedAt > Date.parse(posting.posted_at) / 1000) {
        problems.push("posted before the release time");
      }
    } else if (source?.expected_posting_tx === posting.tx_hash) {
      hash = "❌ ≠ memo";
    } else {
      problems.push(`memo ${posting.memo_hex.slice(0, 12)}… != sha256 ${sha.slice(0, 12)}…`);
      hash = "❌ ≠ memo";
    }
  }

  const ok = problems.length === 0;
  if (!ok) {
    failures++;
    result = `FAIL: ${problems.join("; ")}`;
  } else if (posting && posting.memo_hex === sha) {
    result = "verified: government-anchored";
  } else if (posting) {
    result = "refused as expected: document replaced after posting";
  } else {
    result = "extractor test only";
  }
  rows.push({
    release: `${formatQuarterPeriod(entry.expected.period)} ${entry.file}`,
    label,
    value,
    prices: prices.ok ? pct(prices.extraction.value) : "—",
    released,
    posted: posting ? short(posting.posted_at) : "—",
    hash,
    result,
    ok,
  });
}

const uncovered = postings.postings.filter((x) => !covered.has(x.tx_hash));
for (const u of uncovered) {
  failures++;
  rows.push({
    release: `posting ${u.tx_hash.slice(0, 12)}…`,
    label: "—",
    value: "—",
    prices: "—",
    released: "—",
    posted: short(u.posted_at),
    hash: "no fixture",
    result: "FAIL: official posting without a fixture",
    ok: false,
  });
}

/** A figure that no government hash backs: only its own hash and extraction can be checked. */
function attestedOnly(row: Pick<Row, "release" | "label" | "value" | "released">, problems: readonly string[]) {
  const ok = problems.length === 0;
  if (!ok) failures++;
  rows.push({
    ...row,
    prices: "—",
    released: short(row.released),
    posted: "—",
    hash: "no gov. hash",
    result: ok ? "verified: attested-only" : `FAIL: ${problems.join("; ")}`,
    ok,
  });
}

const labor = loadLaborIndex(repoRoot());
for (const entry of labor.entries) {
  const problems: string[] = [];
  const text = readFileSync(join(repoRoot(), "fixtures/labor", entry.file), "utf8");
  const sha = sha256Hex(new TextEncoder().encode(text));
  if (sha !== entry.sha256) problems.push(`file hash ${sha.slice(0, 12)}… != index ${entry.sha256.slice(0, 12)}…`);
  const ex = extractPayemsChange(text, entry.period);
  if (!ex.ok) problems.push(`extractor refused: ${ex.reason}`);
  else {
    if (ex.value.toString() !== entry.expected) problems.push(`value ${ex.value} != expected ${entry.expected}`);
    if (ex.vintage !== entry.vintage) problems.push(`vintage ${ex.vintage} != ${entry.vintage}`);
    const misfit = checkPayemsLabel(entry.label, ex.monthsAfter);
    if (misfit) problems.push(misfit);
  }
  const value = ex.ok ? `${ex.value > 0n ? "+" : ""}${ex.value}K` : "—";
  attestedOnly({ release: `${formatPeriod(entry.period)} ${entry.file}`, label: entry.label, value, released: entry.released_at }, problems);
}

const storms = loadStormIndex(repoRoot());
for (const entry of storms.entries) {
  const problems: string[] = [];
  const bytes = new Uint8Array(readFileSync(join(repoRoot(), "fixtures/storms", entry.file)));
  const sha = sha256Hex(bytes);
  if (sha !== entry.sha256) problems.push(`file hash ${sha.slice(0, 12)}… != index ${entry.sha256.slice(0, 12)}…`);
  const x = await extractLandfall(bytes);
  if (!x.ok) problems.push(`extractor refused: ${x.reason}`);
  else {
    const read = `${x.period} ${x.label} ${x.value} ${x.releasedAt}`;
    const recorded = `${entry.period} ${entry.label} ${entry.value} ${Date.parse(entry.released_at) / 1000}`;
    if (read !== recorded) problems.push(`reads ${read}, the index says ${recorded}`);
  }
  attestedOnly({ release: `${entry.storm} ${entry.file}`, label: entry.label, value: x.ok ? `${x.value} mb` : "—", released: entry.released_at }, problems);
}

const headers = ["", "Release", "Label", "Value", "PCE prices", "Released (UTC)", "Commerce posting (UTC)", "SHA-256", "Result"];
const table = rows.map((r) => [r.ok ? "✅" : "❌", r.release, r.label, r.value, r.prices, r.released, r.posted, r.hash, r.result]);
const widths = headers.map((h, i) => Math.max(h.length, ...table.map((t) => [...t[i]!].length)));
const fmt = (cells: string[]) => cells.map((c, i) => c + " ".repeat(widths[i]! - [...c].length)).join("  ");
console.log(fmt(headers));
console.log(widths.map((w) => "-".repeat(w)).join("  "));
for (const t of table) console.log(fmt(t));
console.log();
const web = checkReleasePages(repoRoot(), extracted);
failures += web.problems.length;
for (const p of web.problems) console.log(`❌ ${p}`);
if (web.problems.length === 0) {
  console.log(`✅ BEA's web pages for ${web.pages} releases give the same estimate, quarter, figures and release time as the PDFs.\n`);
}
const anchored = rows.filter((r) => r.result === "verified: government-anchored").length;
console.log(
  `${index.entries.length} PDFs, ${postings.postings.length} official postings (${postings.account}), ` +
    `${anchored} government-anchored matches, ${labor.entries.length} attested-only payroll vintages, ` +
    `${storms.entries.length} attested-only storm documents, ` +
    `${failures} unexpected result(s). pdfjs-dist ${index.pdfjs_dist}.`,
);
if (failures > 0) process.exit(1);
