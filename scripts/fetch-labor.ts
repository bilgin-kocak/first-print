/**
 * Download the ALFRED vintages listed in fixtures/labor/sources.json, hash
 * and extract them, and write fixtures/labor/index.json. Needs network
 * access. CSVs already there are kept unless --refresh is given.
 *
 *   pnpm fetch:labor [--refresh]
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  PAYEMS_EXTRACTOR_ID,
  alfredPayemsUrl,
  blsReleaseTime,
  checkPayemsLabel,
  extractPayemsChange,
  isoSeconds,
  sha256Hex,
} from "@first-print/core";
import { readJson, repoRoot, writeJson } from "@first-print/watcher";
import { download, keepOrFetch, recordedDownload } from "./download";
import type { LaborIndexEntry, LaborIndexFile, LaborSources } from "./labor-fixtures";

const dir = join(repoRoot(), "fixtures/labor");
const src = readJson<LaborSources>(join(dir, "sources.json"));
const indexPath = join(dir, "index.json");
const previous = existsSync(indexPath) ? readJson<LaborIndexFile>(indexPath).entries : [];

const entries: LaborIndexEntry[] = [];
let bad = 0;
for (const s of src.sources) {
  const file = `payems-${s.vintage}.csv`;
  const url = alfredPayemsUrl(s.vintage, src.from);
  const old = recordedDownload(previous.find((e) => e.file === file));
  const { bytes, meta } = await keepOrFetch(join(dir, file), old, () => download(url));
  const ex = extractPayemsChange(new TextDecoder().decode(bytes), src.period);
  const problems: string[] = [];
  if (!ex.ok) problems.push(ex.reason);
  else {
    if (ex.vintage !== s.vintage)
      problems.push(`the CSV is vintage ${ex.vintage}, not ${s.vintage}`);
    if (ex.value.toString() !== s.expected)
      problems.push(`extracted ${ex.value}, expected ${s.expected}`);
    const label = checkPayemsLabel(s.label, ex.monthsAfter);
    if (label) problems.push(label);
  }
  const releasedAt = blsReleaseTime(s.vintage);
  entries.push({
    file,
    url,
    ...meta,
    size: bytes.length,
    sha256: sha256Hex(bytes),
    series: src.series,
    period: src.period,
    label: s.label,
    vintage: s.vintage,
    bls_release: s.bls_release,
    released_at: isoSeconds(releasedAt * 1000),
    released_at_unix: releasedAt,
    expected: s.expected,
    extraction: ex.ok
      ? {
          ok: true,
          extractor: PAYEMS_EXTRACTOR_ID,
          value: ex.value.toString(),
          level: ex.level.toString(),
          previous: ex.previous.toString(),
          months_after: ex.monthsAfter,
        }
      : { ok: false, reason: ex.reason },
  });
  console.log(
    `${problems.length ? "❌" : "✅"} ${s.label.padEnd(5)} ${file}  ${ex.ok ? `${ex.value}K` : "refused"}  ${problems.join("; ")}`,
  );
  if (problems.length) bad++;
}

const out: LaborIndexFile = {
  description:
    "ALFRED (Federal Reserve Bank of St. Louis) vintages of BLS's PAYEMS series, in thousands. Attested-only: no government hash exists for these releases. released_at is 08:30 ET on the vintage date, BLS's Employment Situation release time.",
  generated_by: "scripts/fetch-labor.ts",
  extractor: PAYEMS_EXTRACTOR_ID,
  entries,
};
writeJson(indexPath, out);
if (bad) {
  console.error(`${bad} source(s) failed; fixtures/labor/index.json records what was read.`);
  process.exit(1);
}
