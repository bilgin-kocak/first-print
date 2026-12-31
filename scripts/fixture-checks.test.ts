/**
 * `pnpm verify:fixtures` has to notice when something is wrong. Here each thing is, one at a time,
 * in a copy.
 */
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { sha256Hex } from "@first-print/core";
import {
  paths,
  readJson,
  writeJson,
  type BeaIndexEntry,
  type BeaIndexFile,
  type BeaSource,
  type PostingsFile,
} from "@first-print/watcher";
import { afterEach, describe, expect, it } from "vitest";
import {
  GOV_ANCHORED,
  checkBea,
  checkLabor,
  checkParis,
  checkStorms,
  checkWeather,
} from "./fixture-checks";
import type { LaborIndexFile } from "./labor-fixtures";
import { checkReleasePages, type ReleasePagesFile } from "./release-pages";
import type { ParisIndexFile } from "./paris-fixtures";
import type { StormIndexFile } from "./storm-fixtures";
import { weatherHash, type WeatherIndexFile } from "./weather-fixtures";

const repo = resolve(__dirname, "..");
const ADV = "gdp3q26-adv.pdf";
/** BEA replaced this file after Commerce had posted its hash. */
const REPLACED = "gdp3q25-updated.pdf";

const made: string[] = [];
afterEach(() => made.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })));

/** A repository with nothing but these releases and the attested-only documents. */
function copyOf(...pdfs: string[]): string {
  const root = mkdtempSync(join(tmpdir(), "fp-fixtures-"));
  made.push(root);
  const [from, to] = [paths(repo), paths(root)];
  writeFileSync(join(root, "pnpm-workspace.yaml"), "");
  for (const dir of ["bea", "bea-html", "commerce"])
    mkdirSync(join(root, "fixtures", dir), { recursive: true });
  for (const dir of ["labor", "storms", "weather", "paris"])
    cpSync(join(repo, "fixtures", dir), join(root, "fixtures", dir), { recursive: true });
  cpSync(from.beaSources, to.beaSources);

  const index = readJson<BeaIndexFile>(from.beaIndex);
  index.entries = index.entries.filter((e) => pdfs.includes(e.file));
  writeJson(to.beaIndex, index);
  for (const file of pdfs) cpSync(join(from.beaDir, file), join(to.beaDir, file));

  const postings = readJson<PostingsFile>(from.postings);
  postings.postings = postings.postings.filter((p) =>
    index.entries.some((e) => e.posting?.tx_hash === p.tx_hash),
  );
  writeJson(to.postings, postings);

  const pages = readJson<ReleasePagesFile>(join(repo, "fixtures/bea-html/index.json"));
  pages.entries = pages.entries.filter((e) => pdfs.includes(e.pdf));
  writeJson(join(root, "fixtures/bea-html/index.json"), pages);
  for (const { file } of pages.entries)
    cpSync(join(repo, "fixtures/bea-html", file), join(root, "fixtures/bea-html", file));
  return root;
}

function changeJson<T>(path: string, change: (file: T) => void): void {
  const file = readJson<T>(path);
  change(file);
  writeJson(path, file);
}

/** Changes a file's last byte and returns the hash it has then. */
function changeLastByte(path: string): string {
  const bytes = readFileSync(path);
  bytes[bytes.length - 1]! ^= 0x01;
  writeFileSync(path, bytes);
  return sha256Hex(bytes);
}

const changeEntry = (root: string, change: (e: BeaIndexEntry) => void) =>
  changeJson<BeaIndexFile>(paths(root).beaIndex, (f) => change(f.entries[0]!));
const problemsOf = async (root: string) => (await checkBea(root)).rows.map((r) => r.problems);

describe("BEA's documents", () => {
  it("pass as they are, the replaced one because its hash is not the posted one", async () => {
    const { rows, pdfs, postings } = await checkBea(copyOf(ADV, REPLACED));
    expect(rows.map((r) => [r.release, r.hash, r.finding, r.problems])).toEqual([
      [
        "Q3 2025 gdp3q25-updated.pdf",
        "❌ ≠ memo",
        "refused as expected: document replaced after posting",
        [],
      ],
      ["Q3 2026 gdp3q26-adv.pdf", "✅ = memo", GOV_ANCHORED, []],
    ]);
    expect({ pdfs, postings }).toEqual({ pdfs: 2, postings: 2 });
  });

  it("fail when one byte of a PDF changes", async () => {
    const root = copyOf(ADV);
    changeLastByte(join(paths(root).beaDir, ADV));
    expect(await problemsOf(root)).toEqual([
      [
        expect.stringMatching(/^file hash .+ != index 8e62214df875…$/),
        expect.stringMatching(/^memo 8e62214df875… != sha256 /),
      ],
    ]);
  });

  it("fail even when whoever changed the PDF also corrected our record of its hash", async () => {
    const root = copyOf(ADV);
    const sha256 = changeLastByte(join(paths(root).beaDir, ADV));
    changeEntry(root, (e) => (e.sha256 = sha256));
    expect(await problemsOf(root)).toEqual([
      [`memo 8e62214df875… != sha256 ${sha256.slice(0, 12)}…`],
    ]);
  });

  it.each<[string, (e: BeaIndexEntry["expected"]) => void, string]>([
    ["growth", (x) => (x.value = "41"), "value 34 != expected 41"],
    ["estimate", (x) => (x.label = "SECOND"), "label ADV != expected SECOND"],
    ["quarter", (x) => (x.period = 20262), "period 20263 != expected 20262"],
    ["change in PCE prices", (x) => (x.prices = "99"), "prices 21 != expected 99"],
    ["missing change in PCE prices", (x) => delete x.prices, "prices 21 != expected none"],
  ])("fail when we expect another %s", async (_what, change, problem) => {
    const root = copyOf(ADV);
    changeEntry(root, (e) => change(e.expected));
    expect(await problemsOf(root)).toEqual([[problem]]);
  });

  it("fail when a document can't be read", async () => {
    const root = copyOf(ADV);
    const text = Buffer.from("not a PDF");
    writeFileSync(join(paths(root).beaDir, ADV), text);
    changeEntry(root, (e) => (e.sha256 = sha256Hex(text)));
    changeJson<PostingsFile>(
      paths(root).postings,
      (f) => (f.postings[0]!.memo_hex = sha256Hex(text)),
    );
    const [problems] = await problemsOf(root);
    expect(problems).toEqual([
      expect.stringMatching(/^prices .+ != expected 21$/),
      expect.stringMatching(/^extractor refused: /),
    ]);
  });

  it("fail when the hash was posted before the release", async () => {
    const root = copyOf(ADV);
    changeJson<PostingsFile>(
      paths(root).postings,
      (f) => (f.postings[0]!.posted_at = "2026-10-29T12:29:59Z"),
    );
    expect(await problemsOf(root)).toEqual([["posted before the release time"]]);
  });

  it("fail when the replaced document isn't expected to differ", async () => {
    const root = copyOf(REPLACED);
    changeJson<{ sources: BeaSource[] }>(
      paths(root).beaSources,
      (f) => delete f.sources.find((s) => s.file === REPLACED)!.expected_posting_tx,
    );
    expect(await problemsOf(root)).toEqual([
      [expect.stringMatching(/^memo 83d7175c25b7… != sha256 /)],
    ]);
  });

  it("fail when a posting is missing, or belongs to no document", async () => {
    const root = copyOf(ADV);
    const { tx_hash } = readJson<PostingsFile>(paths(root).postings).postings[0]!;
    changeJson<PostingsFile>(
      paths(root).postings,
      (f) => (f.postings[0]!.tx_hash = "ab".repeat(32)),
    );
    expect(await problemsOf(root)).toEqual([
      [`posting ${tx_hash} missing from postings.json`],
      ["official posting without a fixture"],
    ]);
  });
});

describe("the attested-only documents", () => {
  it("pass as they are", async () => {
    const root = copyOf();
    const rows = [
      ...checkLabor(root),
      ...(await checkStorms(root)),
      ...checkWeather(root),
      ...checkParis(root),
    ];
    expect(rows.map((r) => [r.value, r.finding, r.problems])).toEqual(
      [
        ...["+147K", "+14K", "-13K", "-20K", "920 mb", "932 mb", "892 mb", "897 mb"],
        ...["98°F", "99°F", "95°F", "47°F", "47°F"],
        ...["21.0°C", "17.8°C", "22.0°C", "18.9°C"],
      ].map((v) => [v, "verified: attested-only", []]),
    );
  });

  it("fail when a temperature, or the bulletin it is in, changes", () => {
    const root = copyOf();
    const index = join(root, "fixtures/weather/index.json");
    const { entries } = readJson<WeatherIndexFile>(index);
    const report = join(root, "fixtures/weather", entries[1]!.file);
    const text = readFileSync(report, "utf8").replace(/(MAXIMUM +)99/, "$196");
    writeFileSync(report, text);
    changeJson<WeatherIndexFile>(index, (f) => {
      f.entries[0]!.value = "97";
      f.entries[1]!.sha256 = sha256Hex(Buffer.from(text));
      f.entries[2]!.doc_sha256 = weatherHash(text);
      f.entries[3]!.label = "MORNING";
    });
    expect(checkWeather(root).map((r) => r.problems)).toEqual([
      [expect.stringMatching(/^reads 98 .+, the index says 97 /)],
      ["the bulletin's hash isn't the index's", expect.stringMatching(/average/)],
      ["the bulletin's hash isn't the index's"],
      [expect.stringMatching(/refused: it reads 20261226 EVENING, not 20261226 MORNING/)],
      [],
    ]);
  });

  it("fail when one of Paris's numbers, its time or its file changes", () => {
    const root = copyOf();
    const index = join(root, "fixtures/paris/index.json");
    const { entries } = readJson<ParisIndexFile>(index);
    const reports = join(root, "fixtures/paris", entries[0]!.file);
    writeFileSync(reports, readFileSync(reports, "utf8").replace(" 21/03 ", " 18/03 "));
    changeJson<ParisIndexFile>(index, (f) => {
      f.entries[2]!.value = "180";
      f.entries[3]!.released_at = "2026-04-16T07:00:00Z";
    });
    const [spike, record, value, time] = checkParis(root).map((r) => r.problems);
    expect(spike).toEqual([
      expect.stringMatching(/^file hash /),
      expect.stringMatching(/^reads 200 .+, the index says 210 /),
    ]);
    expect(record).toEqual([]);
    expect(value).toEqual([expect.stringMatching(/^reads 220 .+, the index says 180 /)]);
    expect(time).toEqual([expect.stringMatching(/^reads 189 1798700489 .+ says 189 1776322800 /)]);
    changeLastByte(join(root, "fixtures/paris", entries[1]!.file));
    expect(checkParis(root)[1]!.problems).toEqual([
      expect.stringMatching(/^file hash /),
      expect.stringMatching(/^extractor refused: the file can't be unpacked/),
    ]);
  });

  it("fail when a payroll figure or its label changes", () => {
    const root = copyOf();
    const [first] = readJson<LaborIndexFile>(join(root, "fixtures/labor/index.json")).entries;
    const csv = join(root, "fixtures/labor", first!.file);
    const lines = readFileSync(csv, "utf8").trimEnd().split("\n");
    const [month, level] = lines.at(-1)!.split(",");
    writeFileSync(csv, [...lines.slice(0, -1), `${month},${Number(level) + 1}`, ""].join("\n"));
    changeJson<LaborIndexFile>(
      join(root, "fixtures/labor/index.json"),
      (f) => (f.entries[1]!.label = "REV2"),
    );
    const [changed, relabelled, ...others] = checkLabor(root).map((r) => r.problems);
    expect(changed).toEqual([expect.stringMatching(/^file hash /), "value 148 != expected 147"]);
    expect(relabelled).toEqual([expect.stringContaining("REV2")]);
    expect(others).toEqual([[], []]);
  });

  it("fail when a hurricane's pressure or its document changes", async () => {
    const root = copyOf();
    const index = join(root, "fixtures/storms/index.json");
    changeJson<StormIndexFile>(index, (f) => (f.entries[0]!.value = "900"));
    changeLastByte(join(root, "fixtures/storms", readJson<StormIndexFile>(index).entries[1]!.file));
    const [pressure, document] = (await checkStorms(root)).map((r) => r.problems);
    expect(pressure).toEqual([expect.stringMatching(/^reads .+ 920 .+, the index says .+ 900 /)]);
    expect(document).toEqual([expect.stringMatching(/^file hash /)]);
  });
});

describe("BEA's web pages", () => {
  it("fail when a page gives another figure than the PDF", async () => {
    const root = copyOf(ADV);
    const { figures } = await checkBea(root);
    expect(checkReleasePages(root, figures)).toEqual({ pages: 1, problems: [] });
    const page = join(root, "fixtures/bea-html/gdp3q26-adv.html");
    writeFileSync(page, readFileSync(page, "utf8").replaceAll("3.4 percent", "4.1 percent"));
    const { problems } = checkReleasePages(root, figures);
    expect(problems[0]).toMatch(/^gdp3q26-adv\.html: file hash /);
    expect(problems).toContain("gdp3q26-adv.html: growth value 41 != 34 in gdp3q26-adv.pdf");
  });
});

describe("the command", () => {
  const run = (cwd: string) =>
    spawnSync(join(repo, "node_modules/.bin/tsx"), [join(repo, "scripts/verify-fixtures.ts")], {
      cwd,
      encoding: "utf8",
    });

  it("exits with 1 and marks the line that is wrong", () => {
    const root = copyOf(ADV);
    expect(run(root)).toMatchObject({
      status: 0,
      stdout: expect.stringContaining(" 0 unexpected result(s)."),
    });
    changeEntry(root, (e) => (e.expected.value = "41"));
    const { status, stdout } = run(root);
    expect(status).toBe(1);
    expect(stdout).toMatch(/^❌ {2}Q3 2026 gdp3q26-adv\.pdf .+ FAIL: value 34 != expected 41 *$/m);
    expect(stdout).toContain(" 1 unexpected result(s).");
  });
});
