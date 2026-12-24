/**
 * Download the ALFRED vintages listed in fixtures/labor/sources.json, hash
 * and extract them, and write fixtures/labor/index.json. Needs network
 * access. Existing CSVs are kept, with their recorded HTTP metadata, unless
 * --refresh is given, so rerunning never silently swaps a fixture.
 *
 *   pnpm fetch:labor [--refresh]
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  PAYEMS_EXTRACTOR_ID,
  alfredPayemsUrl,
  blsReleaseTime,
  checkPayemsLabel,
  extractPayemsChange,
  sha256Hex,
  utf8,
} from "@first-print/core";
import { repoRoot } from "@first-print/watcher";
import { download } from "./download";
import type { LaborIndexEntry, LaborIndexFile, LaborSources } from "./labor-fixtures";

const refresh = process.argv.includes("--refresh");
const dir = join(repoRoot(), "fixtures/labor");
const src = JSON.parse(readFileSync(join(dir, "sources.json"), "utf8")) as LaborSources;
const indexPath = join(dir, "index.json");
const previous = existsSync(indexPath) ? (JSON.parse(readFileSync(indexPath, "utf8")) as LaborIndexFile).entries : [];

const entries: LaborIndexEntry[] = [];
let bad = 0;
for (const s of src.sources) {
  const file = `payems-${s.vintage}.csv`;
  const url = alfredPayemsUrl(s.vintage, src.from);
  const prev = previous.find((e) => e.file === file);
  let text: string;
  let meta: Pick<LaborIndexEntry, "retrieved_at" | "http">;
  if (!refresh && prev && existsSync(join(dir, file))) {
    text = readFileSync(join(dir, file), "utf8");
    meta = { retrieved_at: prev.retrieved_at, http: prev.http };
  } else {
    const got = download(url);
    text = got.bytes.toString("utf8");
    writeFileSync(join(dir, file), text);
    meta = got.meta;
  }
  const ex = extractPayemsChange(text, src.period);
  const problems: string[] = [];
  if (!ex.ok) problems.push(ex.reason);
  else {
    if (ex.vintage !== s.vintage) problems.push(`the CSV is vintage ${ex.vintage}, not ${s.vintage}`);
    if (ex.value.toString() !== s.expected) problems.push(`extracted ${ex.value}, expected ${s.expected}`);
    const label = checkPayemsLabel(s.label, ex.monthsAfter);
    if (label) problems.push(label);
  }
  const releasedAt = blsReleaseTime(s.vintage);
  entries.push({
    file,
    url,
    ...meta,
    size: utf8(text).length,
    sha256: sha256Hex(utf8(text)),
    series: src.series,
    period: src.period,
    label: s.label,
    vintage: s.vintage,
    bls_release: s.bls_release,
    released_at: new Date(releasedAt * 1000).toISOString().replace(/\.\d{3}Z$/, "Z"),
    released_at_unix: releasedAt,
    expected: s.expected,
    extraction: ex.ok
      ? { ok: true, extractor: PAYEMS_EXTRACTOR_ID, value: ex.value.toString(), level: ex.level.toString(), previous: ex.previous.toString(), months_after: ex.monthsAfter }
      : { ok: false, reason: ex.reason },
  });
  console.log(`${problems.length ? "❌" : "✅"} ${s.label.padEnd(5)} ${file}  ${ex.ok ? `${ex.value}K` : "refused"}  ${problems.join("; ")}`);
  if (problems.length) bad++;
}

const out: LaborIndexFile = {
  description:
    "ALFRED (Federal Reserve Bank of St. Louis) vintages of BLS's PAYEMS series, in thousands. Attested-only: no government hash exists for these releases. released_at is 08:30 ET on the vintage date, BLS's Employment Situation release time.",
  generated_by: "scripts/fetch-labor.ts",
  extractor: PAYEMS_EXTRACTOR_ID,
  entries,
};
writeFileSync(indexPath, JSON.stringify(out, null, 2) + "\n");
if (bad) {
  console.error(`${bad} source(s) failed; fixtures/labor/index.json records what was read.`);
  process.exit(1);
}
