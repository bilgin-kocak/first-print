import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DeploymentFile } from "@first-print/chain";
import type { FakeChain } from "@first-print/chain/testing";
import { SERIES, sha256Hex, type OfficialPosting } from "@first-print/core";
import { repoRoot, type DownloadedPdf } from "@first-print/watcher";
import { FakeHorizon, postingRecord, runOn } from "@first-print/watcher/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadLaborIndex } from "./labor-fixtures";
import { recordGrowth, recordJobs, type Documents } from "./record-release";

const held = vi.hoisted(() => ({ chain: undefined as unknown as FakeChain }));
vi.mock("@first-print/chain", async (original) => {
  const actual = await original<typeof import("@first-print/chain")>();
  const { FakeChain } = await import("@first-print/chain/testing");
  held.chain = new FakeChain();
  return { ...actual, ...held.chain.functions(actual.ContractCallError) };
});

const root = repoRoot();
const [JOBS, GDP, PCE] = [
  SERIES.US_PAYEMS_CHG.id,
  SERIES.US_REAL_GDP_SAAR.id,
  SERIES.US_PCE_PRICES_SAAR.id,
];

let dir: string;
let lines: string[];
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "fp-record-"));
  lines = [];
  held.chain.reset();
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  vi.unstubAllGlobals();
});

const run = () =>
  runOn(
    join(dir, "live.json"),
    (l) => lines.push(l),
    (d) => {
      d.series = [JOBS, GDP, PCE].map((id) => ({ id, unit: "", scale: 1, labels: [] }));
    },
  );
const recorded = () => DeploymentFile.load(join(dir, "live.json")).data.vintages;
const captured = (name: string) => join(dir, "captured", name);
const about = (name: string) =>
  JSON.parse(readFileSync(captured(`${name}.json`), "utf8")) as unknown;

/** No server has anything, except for what a test gives it. */
const documents = (over: Partial<Documents>): Documents => ({
  postings: async () => [],
  match: async () => ({ matched: false, tried: [] }),
  download: (url) => {
    throw new Error(`nothing at ${url}`);
  },
  captured: join(dir, "captured"),
  ...over,
});

describe("the jobs figure of a release day", () => {
  const { file, url, sha256, size, retrieved_at, http, released_at } =
    loadLaborIndex(root).entries[0]!;
  const bytes = new Uint8Array(readFileSync(join(root, "fixtures/labor", file)));
  const release = { series: JOBS, period: 202506, label: "FIRST", released_at };
  const serve = (csv: Uint8Array) =>
    documents({ download: vi.fn(() => ({ bytes: csv, meta: { retrieved_at, http } })) });

  it("comes from the archive's version of that day, with the month before", async () => {
    const docs = serve(bytes);
    await recordJobs(run(), release, docs);
    expect(docs.download).toHaveBeenCalledExactlyOnceWith(url);
    expect(recorded()).toEqual([
      expect.objectContaining({ ...release, released_at: 1751545800, value: "147" }),
    ]);
    expect(recorded()[0]).toMatchObject({ tier: "AttestedOnly", source_url: url });
    expect(new Uint8Array(readFileSync(captured("payems-202506-2025-07-03.csv")))).toEqual(bytes);
    expect(about("payems-202506-2025-07-03.csv")).toEqual({
      url,
      sha256,
      size,
      retrieved_at,
      http,
    });
  });

  it("asks for December too when the figure is January's", async () => {
    const docs = serve(bytes);
    const january = { ...release, period: 202701, released_at: "2027-02-05T13:30:00Z" };
    await expect(recordJobs(run(), january, docs)).rejects.toThrow("202701 is not in this vintage");
    expect(docs.download).toHaveBeenCalledExactlyOnceWith(
      "https://alfred.stlouisfed.org/graph/alfredgraph.csv?id=PAYEMS&vintage_date=2027-02-05&cosd=2026-12-01",
    );
  });

  it("isn't recorded, and nothing is kept, while the archive doesn't have it yet", async () => {
    const before = new TextEncoder().encode(
      "observation_date,PAYEMS_20250703\n2025-05-01,159577\n",
    );
    await expect(recordJobs(run(), release, serve(before))).rejects.toThrow(
      "202506 is not in this vintage",
    );
    expect(held.chain.sent).toEqual([]);
    expect(existsSync(captured(""))).toBe(false);
  });
});

describe("the figures of a GDP release", () => {
  const file = (name: string): DownloadedPdf => {
    const bytes = new Uint8Array(readFileSync(join(root, "fixtures/bea", name)));
    return {
      url: `https://bea.test/${name}`,
      bytes,
      sha256: sha256Hex(bytes),
      retrieved_at: "2026-11-25T17:00:00Z",
      http: { status: 200, content_length: bytes.length, last_modified: null, etag: null },
    };
  };
  const letter = new TextEncoder().encode("not a PDF");
  const second = file("gdp3q26-2nd.pdf");
  const third = file("gdp2q26-3rd.pdf");
  const served = [
    second,
    third,
    { ...second, url: "https://bea.test/letter.pdf", bytes: letter, sha256: sha256Hex(letter) },
  ];
  const awaited = {
    series: GDP,
    period: 20263,
    label: "SECOND",
    released_at: "2026-11-25T13:30:00Z",
  };
  const post = (memo_hex: string): OfficialPosting => ({
    tx_hash: memo_hex,
    ledger: 65667926,
    posted_at: "2026-11-25T16:54:50Z",
    memo_hex,
    amount: "0.0000001",
    asset: "native",
    source_sequence: "1",
    data_source: "horizon",
  });
  /** Commerce has posted these hashes since the release, on mainnet too. */
  const posted = (...memos: string[]) => {
    const postings = memos.map(post);
    vi.stubGlobal("fetch", new FakeHorizon(postings.map((p) => postingRecord(p))).fetch());
    return documents({
      postings: vi.fn(async () => postings),
      match: vi.fn(async (memo: string) => {
        const pdf = served.find((f) => f.sha256 === memo);
        return pdf
          ? { matched: true as const, pdf }
          : { matched: false as const, tried: [{ url: second.url, error: "HTTP 404" }] };
      }),
    });
  };

  it("come from the document that Commerce's hash leads to, behind hashes of something else", async () => {
    const other = "ab".repeat(32);
    const docs = posted(other, sha256Hex(letter), third.sha256, second.sha256);
    await recordGrowth(run(), awaited, docs);

    expect(docs.postings).toHaveBeenCalledExactlyOnceWith(awaited.released_at);
    expect(docs.match).toHaveBeenCalledWith(other, [
      "https://www.bea.gov/sites/default/files/2026-11/gdp3q26-2nd.pdf",
    ]);
    expect(lines.slice(0, 3)).toEqual([
      `posting ${other} memo ${other}: no file of BEA's has this hash\n    https://bea.test/gdp3q26-2nd.pdf: HTTP 404`,
      expect.stringContaining("is of https://bea.test/letter.pdf: "),
      `posting ${third.sha256} is of ${third.url}: 20262 THIRD`,
    ]);

    const commerce_tx = second.sha256;
    const both = { period: 20263, label: "SECOND", tier: "GovAnchored", commerce_tx };
    expect(recorded()).toEqual([
      expect.objectContaining({ ...both, series: GDP, value: "43" }),
      expect.objectContaining({ ...both, series: PCE, value: "21" }),
    ]);
    expect(new Uint8Array(readFileSync(captured("gdp3q26-2nd.pdf")))).toEqual(second.bytes);
    const { bytes, ...found } = second;
    expect(about("gdp3q26-2nd.pdf")).toEqual({
      ...found,
      size: bytes.length,
      posting: post(second.sha256),
    });
  });

  it("aren't recorded without a posting that leads to them", async () => {
    await expect(recordGrowth(run(), awaited, posted())).rejects.toThrow(
      "refused: no official posting since the release",
    );
    await expect(recordGrowth(run(), awaited, posted(third.sha256))).rejects.toThrow(
      "refused: no posting since the release leads to this figure",
    );
    expect(held.chain.sent).toEqual([]);
    expect(existsSync(captured(""))).toBe(false);
  });
});
