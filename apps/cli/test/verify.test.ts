import { describe, expect, it } from "vitest";
import { sha256Hex } from "@first-print/core";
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

const offline = (records?: OracleRecordView[]) => ({
  root,
  horizon: "unused",
  offline: true,
  readPeriod: records ? async () => records : undefined,
  oracleName: "test oracle",
});

describe("fp verify (offline)", () => {
  it("passes when the posting, the PDF, the extraction and the oracle record agree", async () => {
    const r = await verifyPosting(SECOND_TX, offline([record]));
    expect(r.rows.map((x) => [x.check, x.ok])).toEqual([
      ["Commerce posting", true],
      ["Document hash", true],
      ["Extraction", true],
      ["Oracle record", true],
      ["Oracle value", true],
      ["Oracle extractor", true],
      ["Oracle anchor", true],
    ]);
    expect(r.ok).toBe(true);
    expect(renderResult(r)).toContain("result: verified");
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
    expect(r.rows.at(-1)).toMatchObject({ check: "Oracle record", ok: false });
    expect(r.ok).toBe(false);
  });

  it("fails, and says how to check the document alone, when the oracle holds nothing for the period", async () => {
    const r = await verifyPosting(SECOND_TX, offline([]));
    expect(r.rows.at(-1)).toMatchObject({ check: "Oracle record", ok: false });
    expect(r.rows.at(-1)?.detail).toContain("holds no version of US_REAL_GDP_SAAR Q3 2026");
    expect(r.rows.at(-1)?.detail).toContain("--no-oracle");
    expect(r.ok).toBe(false);
  });

  it("asks each series for the estimates that carry its labels", async () => {
    const asked: Array<[string, number]> = [];
    const readPeriod = async (series: string, period: number) => (asked.push([series, period]), []);
    for (const date of ["2026-11-25", "2025-12-23"]) {
      const [tx] = postingsOnDate(root, date);
      await verifyPosting(tx!, { ...offline(), readPeriod });
    }
    expect(asked).toEqual([
      ["US_REAL_GDP_SAAR", 20263],
      ["US_GDP_2025Q3", 20253],
    ]);
  });

  it("marks the oracle comparison as not checked without a deployment", async () => {
    const r = await verifyPosting(SECOND_TX, offline());
    expect(r.rows.at(-1)).toMatchObject({ check: "Oracle record", ok: null });
    expect(r.ok).toBe(true);
  });

  it("fails on a transaction it cannot find", async () => {
    const r = await verifyPosting("ab".repeat(32), offline([record]));
    expect(r.rows).toHaveLength(1);
    expect(r.ok).toBe(false);
  });

  it("rejects malformed hashes and finds postings by date", async () => {
    await expect(verifyPosting("xyz", offline())).rejects.toThrow("64-hex");
    expect(postingsOnDate(root, "2026-11-25")).toEqual([SECOND_TX]);
    expect(postingsOnDate(root, "2025-08-28")).toEqual(["89e4d300d237db6b67c510f71c8cd2f690868806a6b40a40a5a9755f4954144a"]);
    expect(() => postingsOnDate(root, "Nov 25")).toThrow();
  });
});
