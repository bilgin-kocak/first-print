import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ContractCallError, type Net } from "@first-print/chain";
import { sha256Hex } from "@first-print/core";
import {
  paths,
  readJson,
  repoRoot,
  type BeaIndexFile,
  type PostingsFile,
} from "@first-print/watcher";
import {
  FakeHorizon,
  HORIZON,
  postingRecord,
  type FakeTransaction,
} from "@first-print/watcher/testing";
import {
  postingsOnDate,
  recordReader,
  renderResult,
  verifyPosting,
  type OracleRecordView,
} from "../src/index";

const oracle = vi.hoisted(() => ({ period: vi.fn() }));
vi.mock("@first-print/chain", async (original) => ({
  ...(await original<typeof import("@first-print/chain")>()),
  oracleClient: () => oracle,
  read: (_what: string, answer: Promise<unknown>) => answer,
}));
const recorded = recordReader({} as Net, "the oracle");

const root = repoRoot();
const SECOND_TX = "1380dc13b6042fd7249a8e86ba6b67dfae1adcc7ceaea9d930fd7c5a9844c7f3";
const SECOND_MEMO = "b7531a27785dab20a2632d1a029e25dc9b75c5e0ea5472ee16fa52a22ce9c4bf";

const record: OracleRecordView = {
  label: "SECOND",
  attempt: 0,
  value: 43n,
  releasedAt: BigInt(Date.parse("2026-11-25T13:30:00Z") / 1000),
  docSha256: SECOND_MEMO,
  tier: "GovAnchored",
  anchorTx: SECOND_TX,
  anchorLedger: 65667926,
  anchorPostedAt: BigInt(Date.parse("2026-11-25T16:54:50Z") / 1000),
  extractor: sha256Hex(new TextEncoder().encode("bea-gdp-headline/1")),
  status: "Final",
  finalizesAt: 0n,
};

/** The same document's record in the price series. */
const pricesRecord: OracleRecordView = {
  ...record,
  value: 21n,
  extractor: sha256Hex(new TextEncoder().encode("bea-pce-prices/1")),
};

const offline = (records?: OracleRecordView[], prices: OracleRecordView[] = []) => ({
  root,
  horizon: "unused",
  offline: true,
  readPeriod: records
    ? async (series: string) => (series === "US_PCE_PRICES_SAAR" ? prices : records)
    : undefined,
  oracleName: "test oracle",
});
const row = (
  r: { rows: Array<{ check: string; ok: boolean | null; detail: string }> },
  check: string,
) => r.rows.find((x) => x.check === check);

describe("fp verify (offline)", () => {
  it("passes when the posting, the PDF, the extraction and the oracle record agree", async () => {
    const r = await verifyPosting(SECOND_TX, offline([record], [pricesRecord]));
    expect(r.rows.map((x) => [x.check, x.ok])).toEqual([
      ["Commerce posting", true],
      ["Document hash", true],
      ["Extraction", true],
      ["Oracle record", true],
      ["Oracle value", true],
      ["Oracle extractor", true],
      ["Oracle anchor", true],
      ["PCE prices", true],
    ]);
    expect(row(r, "PCE prices")!.detail).toBe(
      "2.1% in the same document, bea-pce-prices/1; stored in US_PCE_PRICES_SAAR with the same posting, status Final",
    );
    expect(r.ok).toBe(true);
    expect(renderResult(r)).toContain("result: verified");
  });

  it("fails on a price record that differs, and says how", async () => {
    const check = async (change: Partial<OracleRecordView>) => {
      const r = await verifyPosting(SECOND_TX, offline([record], [{ ...pricesRecord, ...change }]));
      expect(r.ok).toBe(false);
      return row(r, "PCE prices")!;
    };
    expect((await check({ value: 22n })).detail).toContain("but the oracle has stored SECOND 2.2%");
    expect((await check({ extractor: record.extractor })).detail).toContain(
      `extractor sha256 ${record.extractor}`,
    );
    expect((await check({ anchorLedger: 1 })).detail).toContain(`anchor ${SECOND_TX}`);
  });

  it("doesn't check prices where the oracle has no record of them, or the release has no such label", async () => {
    const r = await verifyPosting(SECOND_TX, offline([record]));
    expect(row(r, "PCE prices")).toMatchObject({
      ok: null,
      detail: expect.stringContaining("this oracle has no record of it"),
    });
    expect(r.ok).toBe(true);
    const [initial] = await postingsOnDate(root, "2025-12-23");
    expect(row(await verifyPosting(initial!, offline()), "PCE prices")).toMatchObject({
      ok: null,
      detail: "US_PCE_PRICES_SAAR has no INITIAL estimate",
    });
  });

  it("fails on a price record of a document that has no such figure", async () => {
    const [initial] = await postingsOnDate(root, "2025-12-23");
    const { posting } = await verifyPosting(initial!, offline());
    const madeUp = { ...pricesRecord, docSha256: posting!.memo_hex };
    const r = await verifyPosting(initial!, offline([], [madeUp]));
    expect(row(r, "PCE prices")).toMatchObject({
      ok: false,
      detail:
        "US_PCE_PRICES_SAAR has no INITIAL estimate, but the oracle has 2.1% from this document",
    });
    const thrownOut = offline([], [{ ...madeUp, status: "Voided" }]);
    expect(row(await verifyPosting(initial!, thrownOut), "PCE prices")!.ok).toBeNull();
  });

  it("fails on a stored value that differs from the document", async () => {
    const r = await verifyPosting(SECOND_TX, offline([{ ...record, value: 44n }]));
    expect(r.rows.find((x) => x.check === "Oracle value")?.ok).toBe(false);
    expect(r.ok).toBe(false);
    expect(renderResult(r)).toContain("❌ Oracle value");
  });

  it("fails on a record signed for another extractor", async () => {
    const r = await verifyPosting(SECOND_TX, offline([{ ...record, extractor: "ab".repeat(32) }]));
    expect(r.rows.find((x) => x.check === "Oracle extractor")).toMatchObject({
      ok: false,
      detail: expect.stringContaining("ab".repeat(32)),
    });
    expect(r.ok).toBe(false);
  });

  it("reads every compared field from the contract's own record", async () => {
    const hash = (hex: string) => Buffer.from(hex, "hex");
    const vintage = {
      attempt: 0,
      challenger: null,
      proposed_at: 0n,
      finalizes_at: 0n,
      status: { tag: "Final", values: undefined },
      input: {
        label: "SECOND",
        value: 43n,
        released_at: record.releasedAt,
        doc_sha256: hash(SECOND_MEMO),
        extractor: hash(record.extractor),
        anchor: {
          tier: { tag: "GovAnchored", values: undefined },
          tx_hash: hash(SECOND_TX),
          ledger: 65667926,
          posted_at: record.anchorPostedAt,
        },
      },
    };
    oracle.period.mockResolvedValueOnce({ skipped: [], vintages: [vintage] });
    expect(await recorded("US_REAL_GDP_SAAR", 20263)).toEqual([record]);
    expect(oracle.period).toHaveBeenLastCalledWith({ series: "US_REAL_GDP_SAAR", period: 20263 });
  });

  it("has no record in a series that the oracle was never told of, and passes on other failures", async () => {
    oracle.period.mockRejectedValueOnce(new ContractCallError("period", "SeriesUnknown"));
    expect(await recorded("US_PCE_PRICES_SAAR", 20263)).toEqual([]);
    oracle.period.mockRejectedValueOnce(new Error("socket hang up"));
    await expect(recorded("US_PCE_PRICES_SAAR", 20263)).rejects.toThrow("socket hang up");
  });

  it("fails on an anchor that names another transaction", async () => {
    const r = await verifyPosting(SECOND_TX, offline([{ ...record, anchorTx: "00".repeat(32) }]));
    expect(r.rows.find((x) => x.check === "Oracle anchor")?.ok).toBe(false);
  });

  it("fails on a figure that somebody has challenged, and not on one that waits for its window", async () => {
    const as = async (status: OracleRecordView["status"]) => {
      const state = { status, finalizesAt: 1_800_000_000n };
      const r = await verifyPosting(
        SECOND_TX,
        offline([{ ...record, ...state }], [{ ...pricesRecord, ...state }]),
      );
      return { ok: r.ok, rows: [row(r, "Oracle record")!, row(r, "PCE prices")!] };
    };
    const challenged = await as("Disputed");
    expect(challenged.ok).toBe(false);
    for (const { ok, detail } of challenged.rows) {
      expect(ok).toBe(false);
      expect(detail).toContain("status Disputed (challenged, so no contract gets it)");
    }
    const waiting = await as("Proposed");
    expect(waiting.ok).toBe(true);
    for (const { detail } of waiting.rows)
      expect(detail).toContain("status Proposed (final from 2027-01-15T08:00:00.000Z)");
  });

  it("ignores voided records and fails when no live one remains", async () => {
    const r = await verifyPosting(SECOND_TX, offline([{ ...record, status: "Voided" }]));
    expect(row(r, "Oracle record")).toMatchObject({ ok: false });
    expect(r.ok).toBe(false);
  });

  it("fails, and says how to check the document alone, when the oracle holds nothing for the period", async () => {
    const r = await verifyPosting(SECOND_TX, offline([]));
    expect(row(r, "Oracle record")).toMatchObject({ ok: false });
    expect(row(r, "Oracle record")!.detail).toContain(
      "holds no version of US_REAL_GDP_SAAR Q3 2026",
    );
    expect(row(r, "Oracle record")!.detail).toContain("--no-oracle");
    expect(r.ok).toBe(false);
  });

  it("asks the series that takes this estimate, and always the one for prices", async () => {
    const asked: Array<[string, number]> = [];
    const readPeriod = async (series: string, period: number) => (asked.push([series, period]), []);
    for (const date of ["2026-11-25", "2025-12-23"]) {
      const [tx] = await postingsOnDate(root, date);
      await verifyPosting(tx!, { ...offline(), readPeriod });
    }
    expect(asked).toEqual([
      ["US_REAL_GDP_SAAR", 20263],
      ["US_PCE_PRICES_SAAR", 20263],
      ["US_GDP_2025Q3", 20253],
      ["US_PCE_PRICES_SAAR", 20253],
    ]);
  });

  it("marks the oracle comparison as not checked without a deployment", async () => {
    const r = await verifyPosting(SECOND_TX, offline());
    expect(row(r, "Oracle record")).toMatchObject({ ok: null });
    expect(row(r, "PCE prices")).toMatchObject({
      ok: true,
      detail: "2.1% in the same document, bea-pce-prices/1",
    });
    expect(r.ok).toBe(true);
  });

  it("fails on a transaction it cannot find", async () => {
    const r = await verifyPosting("ab".repeat(32), offline([record]));
    expect(r.rows).toHaveLength(1);
    expect(r.ok).toBe(false);
  });

  it("rejects malformed hashes and finds postings by date", async () => {
    await expect(verifyPosting("xyz", offline())).rejects.toThrow("64-hex");
    expect(await postingsOnDate(root, "2026-11-25")).toEqual([SECOND_TX]);
    expect(await postingsOnDate(root, "2025-08-28")).toEqual([
      "89e4d300d237db6b67c510f71c8cd2f690868806a6b40a40a5a9755f4954144a",
    ]);
    await expect(postingsOnDate(root, "Nov 25")).rejects.toThrow("YYYY-MM-DD");
  });
});

describe("fp verify (online)", () => {
  const { postings } = readJson<PostingsFile>(paths(root).postings);
  const documents = readJson<BeaIndexFile>(paths(root).beaIndex).entries;
  const pdf = (file: string) => new Uint8Array(readFileSync(join(root, "fixtures/bea", file)));
  const posting = postings.find((p) => p.tx_hash === SECOND_TX)!;
  const url = documents.find((e) => e.sha256 === SECOND_MEMO)!.url;
  /** bea.gov as it was when each release came out. */
  const served = (asked: string) => {
    const e = documents.find((x) => x.url === asked);
    return e ? new Response(pdf(e.file)) : new Response("not found", { status: 404 });
  };
  const online = { root, horizon: HORIZON };
  const internet = (o: { posting?: FakeTransaction[]; bea?: (url: string) => Response } = {}) =>
    vi.stubGlobal(
      "fetch",
      new FakeHorizon(o.posting ?? [postingRecord(posting)]).fetch(o.bea ?? served),
    );

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("reads the posting from Horizon and the document from bea.gov", async () => {
    internet();
    const r = await verifyPosting(SECOND_TX.toUpperCase(), online);
    expect(r).toMatchObject({
      ok: true,
      txHash: SECOND_TX,
      posting: { memo_hex: SECOND_MEMO },
      extraction: { label: "SECOND", valueText: "4.3" },
    });
    expect(row(r, "Commerce posting")!.detail).toBe(
      "official self-payment with MEMO_HASH, Horizon mainnet, ledger 65667926, 2026-11-25T16:54:50Z",
    );
    expect(row(r, "Document hash")!.detail).toBe(`sha256(${url}) = memo ${SECOND_MEMO}`);
  });

  it("asks BEA's server again when it says 404 for a file that it has", async () => {
    let asked = 0;
    const bea = (u: string) => (++asked < 3 ? new Response("", { status: 404 }) : served(u));
    internet({ bea });
    const r = await verifyPosting(SECOND_TX, online);
    expect(row(r, "Document hash")!.detail).toBe(`sha256(${url}) = memo ${SECOND_MEMO}`);
    expect(asked).toBe(3);
  });

  it("reads a posting that Horizon no longer has from the history archive", async () => {
    internet({ posting: [] });
    const [old] = await postingsOnDate(root, "2025-08-28");
    const r = await verifyPosting(old!, online);
    expect(r).toMatchObject({
      ok: true,
      posting: { data_source: "history-archive" },
      extraction: { label: "SECOND", period: 20252 },
    });
    expect(row(r, "Commerce posting")!.detail).toBe(
      "official self-payment with MEMO_HASH, SDF history archive checkpoint 037f3cbf, ledger 58670266, 2025-08-28T13:02:45Z",
    );
  });

  it.each([
    [
      "replaced the file",
      () => new Response("another file"),
      /^bea\.gov now serves different bytes \(sha256 [0-9a-f]{64}\); /,
    ],
    [
      "took the file down",
      () => new Response("gone", { status: 404 }),
      /^bea\.gov answers HTTP 404 for https:\/\/www\.bea\.gov\/\S+\.pdf; /,
    ],
  ])("uses the committed copy when BEA has %s, and says so", async (_what, bea, why) => {
    internet({ bea });
    const r = await verifyPosting(SECOND_TX, online);
    expect(r.ok).toBe(true);
    expect(row(r, "Document hash")!.detail).toMatch(why);
    expect(row(r, "Document hash")!.detail).toMatch(
      new RegExp(`the committed copy, retrieved \\S+, hashes to memo ${SECOND_MEMO}$`),
    );
  });

  it("uses the committed copy when bea.gov can't be reached", async () => {
    vi.useFakeTimers();
    internet({
      bea: () => {
        throw new TypeError("fetch failed");
      },
    });
    const checked = verifyPosting(SECOND_TX, online);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(row(await checked, "Document hash")).toMatchObject({
      ok: true,
      detail: expect.stringMatching(
        /^bea\.gov unreachable \(no answer from \S+: fetch failed\); the committed copy/,
      ),
    });
  });

  it("fails on a transaction that isn't a posting, or that nobody has", async () => {
    internet({
      posting: [
        postingRecord(posting, {
          op: { to: "GDM2UBYCTDJ7LBBNLWU5XTNNIR6GIQW7KXJTPBWOTMFECHF5YJAE3JTH" },
        }),
      ],
    });
    expect((await verifyPosting(SECOND_TX, online)).rows).toEqual([
      {
        ok: false,
        check: "Commerce posting",
        detail: "not an official posting: payment is not to itself",
      },
    ]);
    internet({ posting: [] });
    expect((await verifyPosting("ab".repeat(32), online)).rows).toEqual([
      {
        ok: false,
        check: "Commerce posting",
        detail:
          "not on Horizon, and not one of the committed postings, which are the only ones that can be looked up in the history archive",
      },
    ]);
  });

  it("doesn't call a posting false when Horizon can't be asked", async () => {
    vi.stubGlobal("fetch", async () => new Response("no", { status: 403 }));
    await expect(verifyPosting(SECOND_TX, online)).rejects.toThrow("HTTP 403");
  });

  it("fails when no document of BEA's has the hash", async () => {
    internet({ posting: [postingRecord({ ...posting, memo_hex: "ab".repeat(32) })] });
    const r = await verifyPosting(SECOND_TX, online);
    expect(r.ok).toBe(false);
    expect(row(r, "Document hash")!.detail).toMatch(
      /^no BEA GDP PDF hashes to memo (ab){32} \(no GDP PDF that could be read from bea\.gov has this hash \(0 read, 3 failed\)\)$/,
    );
  });

  it("fails on a hash that was posted before its document came out, and says why", async () => {
    internet({ posting: [postingRecord({ ...posting, posted_at: "2026-11-25T13:29:59Z" })] });
    const r = await verifyPosting(SECOND_TX, online);
    expect(row(r, "Extraction")).toEqual({
      ok: false,
      check: "Extraction",
      detail:
        "SECOND 2026Q3 = 4.3% (value 43), released 2026-11-25T13:30:00Z, which is after its hash was posted, bea-gdp-headline/1",
    });
    expect(r.ok).toBe(false);
  });

  it("fails on a document that the extractor refuses", async () => {
    const notes = new TextEncoder().encode("not a release");
    internet({
      posting: [postingRecord({ ...posting, memo_hex: sha256Hex(notes) })],
      bea: (asked) =>
        new Response(
          asked.endsWith(".pdf")
            ? notes
            : '<a href="/sites/default/files/2026-11/gdp3q26-2nd.pdf">',
        ),
    });
    const r = await verifyPosting(SECOND_TX, online);
    expect(row(r, "Extraction")).toMatchObject({
      ok: false,
      detail: expect.stringMatching(/^refused: /),
    });
    expect(r.ok).toBe(false);
  });
});

describe("postingsOnDate for a posting that is newer than the fixtures", () => {
  const posted = (letter: string, posted_at: string) =>
    postingRecord({ tx_hash: letter.repeat(64), posted_at, memo_hex: "07".repeat(32) });
  const horizon = new FakeHorizon([
    posted("c", "2099-12-29T15:00:00Z"),
    posted("b", "2099-12-28T15:00:00Z"),
    posted("a", "2099-12-27T15:00:00Z"),
  ]);
  beforeEach(() => {
    horizon.asked.length = 0;
    vi.stubGlobal("fetch", horizon.fetch());
  });
  afterEach(() => vi.unstubAllGlobals());

  it("asks Horizon, and leaves out the days around it", async () => {
    expect(await postingsOnDate(root, "2099-12-28", HORIZON)).toEqual(["b".repeat(64)]);
    expect(await postingsOnDate(root, "2099-12-26", HORIZON)).toEqual([]);
  });

  it("asks nobody for a date the fixtures have, or when offline", async () => {
    expect(await postingsOnDate(root, "2026-11-25", HORIZON)).toEqual([SECOND_TX]);
    expect(await postingsOnDate(root, "2099-12-28")).toEqual([]);
    expect(horizon.asked).toEqual([]);
  });
});
