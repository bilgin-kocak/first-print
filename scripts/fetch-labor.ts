/**
 * Download the ALFRED vintages listed in fixtures/labor/sources.json, hash
 * and extract them, and write fixtures/labor/index.json. Needs network
 * access. Existing CSVs are kept, with their recorded HTTP metadata, unless
 * --refresh is given, so rerunning never silently swaps a fixture.
 *
 * Downloads go through the curl binary as it is: ALFRED resets the
 * connection for Node's fetch.
 *
 *   pnpm fetch:labor [--refresh]
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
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
import type { LaborIndexEntry, LaborIndexFile, LaborSources } from "./labor-fixtures";

const refresh = process.argv.includes("--refresh");
const dir = join(repoRoot(), "fixtures/labor");
const src = JSON.parse(readFileSync(join(dir, "sources.json"), "utf8")) as LaborSources;
const indexPath = join(dir, "index.json");
const previous = existsSync(indexPath) ? (JSON.parse(readFileSync(indexPath, "utf8")) as LaborIndexFile).entries : [];

function curl(url: string) {
  const tmp = mkdtempSync(join(tmpdir(), "fp-labor-"));
  execFileSync("curl", ["-sS", "--fail-with-body", "--max-time", "60", "--retry", "3", "-D", join(tmp, "h"), "-o", join(tmp, "b"), url]);
  const head = readFileSync(join(tmp, "h"), "utf8").split(/\r?\n\r?\n/).filter(Boolean).at(-1) ?? "";
  const status = Number(/^HTTP\/[\d.]+ (\d{3})/.exec(head)?.[1] ?? 0);
  const header = (name: string) => new RegExp(`^${name}: *(.*)$`, "im").exec(head)?.[1]?.trim() ?? null;
  return { status, header, body: readFileSync(join(tmp, "b"), "utf8") };
}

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
    const res = curl(url);
    if (res.status !== 200) throw new Error(`HTTP ${res.status} for ${url}`);
    text = res.body;
    writeFileSync(join(dir, file), text);
    meta = {
      retrieved_at: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
      http: { status: res.status, content_type: res.header("content-type"), last_modified: res.header("last-modified") },
    };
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
