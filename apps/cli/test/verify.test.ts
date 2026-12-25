import { afterEach, describe, expect, it, vi } from "vitest";
import { COMMERCE_ACCOUNT, sha256Hex } from "@first-print/core";
import { repoRoot } from "@first-print/watcher";
import { postingsOnDate, recordView, renderResult, verifyPosting, type OracleRecordView } from "../src/index";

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
const pricesRecord: OracleRecordView = { ...record, value: 21n, extractor: sha256Hex(new TextEncoder().encode("bea-pce-prices/1")) };

const offline = (records?: OracleRecordView[], prices: OracleRecordView[] = []) => ({
  root,
  horizon: "unused",
  offline: true,
  readPeriod: records ? async (series: string) => (series === "US_PCE_PRICES_SAAR" ? prices : records) : undefined,
  oracleName: "test oracle",
});
const row = (r: { rows: Array<{ check: string; ok: boolean | null; detail: string }> }, check: string) => r.rows.find((x) => x.check === check);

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
    expect(row(r, "PCE prices")!.detail).toBe("2.1% in the same document, bea-pce-prices/1; stored in US_PCE_PRICES_SAAR with the same posting, status Final");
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
    expect((await check({ extractor: record.extractor })).detail).toContain(`extractor sha256 ${record.extractor}`);
    expect((await check({ anchorLedger: 1 })).detail).toContain(`anchor ${SECOND_TX}`);
  });

  it("doesn't check prices where the oracle has no record of them, or the release has no such label", async () => {
    const r = await verifyPosting(SECOND_TX, offline([record]));
    expect(row(r, "PCE prices")).toMatchObject({ ok: null, detail: expect.stringContaining("this oracle has no record of it") });
    expect(r.ok).toBe(true);
    const [initial] = await postingsOnDate(root, "2025-12-23");
    expect(row(await verifyPosting(initial!, offline()), "PCE prices")).toMatchObject({ ok: null, detail: "US_PCE_PRICES_SAAR has no INITIAL estimate" });
  });

  it("fails on a stored value that differs from the document", async () => {
    const r = await verifyPosting(SECOND_TX, offline([{ ...record, value: 44n }]));
    expect(r.rows.find((x) => x.check === "Oracle value")?.ok).toBe(false);
    expect(r.ok).toBe(false);
    expect(renderResult(r)).toContain("❌ Oracle value");
  });

  it("fails on a record signed for another extractor", async () => {
    const r = await verifyPosting(SECOND_TX, offline([{ ...record, extractor: "ab".repeat(32) }]));
    expect(r.rows.find((x) => x.check === "Oracle extractor")).toMatchObject({ ok: false, detail: expect.stringContaining("ab".repeat(32)) });
    expect(r.ok).toBe(false);
  });

  it("reads every compared field from the contract's own record", async () => {
    const hash = (hex: string) => Buffer.from(hex, "hex");
    const view = recordView({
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
        anchor: { tier: { tag: "GovAnchored", values: undefined }, tx_hash: hash(SECOND_TX), ledger: 65667926, posted_at: record.anchorPostedAt },
      },
    });
    expect(view).toEqual(record);
  });

  it("fails on an anchor that names another transaction", async () => {
    const r = await verifyPosting(SECOND_TX, offline([{ ...record, anchorTx: "00".repeat(32) }]));
    expect(r.rows.find((x) => x.check === "Oracle anchor")?.ok).toBe(false);
  });

  it("ignores voided records and fails when no live one remains", async () => {
    const r = await verifyPosting(SECOND_TX, offline([{ ...record, status: "Voided" }]));
    expect(row(r, "Oracle record")).toMatchObject({ ok: false });
    expect(r.ok).toBe(false);
  });

  it("fails, and says how to check the document alone, when the oracle holds nothing for the period", async () => {
    const r = await verifyPosting(SECOND_TX, offline([]));
    expect(row(r, "Oracle record")).toMatchObject({ ok: false });
    expect(row(r, "Oracle record")!.detail).toContain("holds no version of US_REAL_GDP_SAAR Q3 2026");
    expect(row(r, "Oracle record")!.detail).toContain("--no-oracle");
    expect(r.ok).toBe(false);
  });

  it("asks each series for the estimates that carry its labels", async () => {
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
    ]);
  });

  it("marks the oracle comparison as not checked without a deployment", async () => {
    const r = await verifyPosting(SECOND_TX, offline());
    expect(row(r, "Oracle record")).toMatchObject({ ok: null });
    expect(row(r, "PCE prices")).toMatchObject({ ok: true, detail: "2.1% in the same document, bea-pce-prices/1" });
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
    expect(await postingsOnDate(root, "2025-08-28")).toEqual(["89e4d300d237db6b67c510f71c8cd2f690868806a6b40a40a5a9755f4954144a"]);
    await expect(postingsOnDate(root, "Nov 25")).rejects.toThrow("YYYY-MM-DD");
  });
});

describe("postingsOnDate for a posting that is newer than the fixtures", () => {
  const H = "https://horizon.test";
  const asked: string[] = [];
  const tx = (hash: string, created_at: string) => ({
    hash,
    created_at,
    ledger: 100,
    successful: true,
    source_account: COMMERCE_ACCOUNT,
    source_account_sequence: "1",
    memo_type: "hash",
    memo: Buffer.alloc(32, 7).toString("base64"),
    operation_count: 1,
  });
  const txs = [tx("c".repeat(64), "2099-12-29T15:00:00Z"), tx("b".repeat(64), "2099-12-28T15:00:00Z"), tx("a".repeat(64), "2099-12-27T15:00:00Z")];
  const answer = (records: unknown[]) => Response.json({ _embedded: { records }, _links: {} });

  afterEach(() => {
    vi.unstubAllGlobals();
    asked.length = 0;
  });

  it("asks Horizon, and leaves out the days around it", async () => {
    vi.stubGlobal("fetch", async (input: string) => {
      asked.push(input);
      if (input.startsWith(`${H}/accounts/${COMMERCE_ACCOUNT}/`)) return answer(txs);
      const hash = /transactions\/(\w{64})/.exec(input)![1]!;
      if (!input.includes("/operations")) return Response.json(txs.find((t) => t.hash === hash));
      const pay = { id: "1", transaction_hash: hash, type: "payment", from: COMMERCE_ACCOUNT, to: COMMERCE_ACCOUNT, amount: "0.0000001", asset_type: "native" };
      return answer([pay]);
    });
    expect(await postingsOnDate(root, "2099-12-28", H)).toEqual(["b".repeat(64)]);
    expect(await postingsOnDate(root, "2099-12-26", H)).toEqual([]);
  });

  it("asks nobody for a date the fixtures have, or when offline", async () => {
    vi.stubGlobal("fetch", async (input: string) => asked.push(input));
    expect(await postingsOnDate(root, "2026-11-25", H)).toEqual([SECOND_TX]);
    expect(await postingsOnDate(root, "2099-12-28")).toEqual([]);
    expect(asked).toEqual([]);
  });
});
