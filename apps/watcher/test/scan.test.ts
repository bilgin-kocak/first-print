import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { COMMERCE_ACCOUNT } from "@first-print/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  paths,
  readJson,
  repoRoot,
  runScan,
  type ArchivePostingsFile,
  type PostingsFile,
} from "../src/index";
import { FakeHorizon, HORIZON, postingRecord } from "./fake-horizon";

const root = repoRoot();
const archive = readJson<ArchivePostingsFile>(paths(root).archivePostings);
const OTHER = "GDM2UBYCTDJ7LBBNLWU5XTNNIR6GIQW7KXJTPBWOTMFECHF5YJAE3JTH";

/** The account's nth transaction: a posting, unless `change` makes it something else. */
const own = (n: number, change: Parameters<typeof postingRecord>[1] = {}) =>
  postingRecord(
    {
      tx_hash: String(n).repeat(64),
      posted_at: `2026-0${n}-01T00:00:00Z`,
      memo_hex: "ab".repeat(32),
      ledger: 60_000_000 + n,
      source_sequence: String(100 + n),
    },
    change,
  );
const spam = (letter: string, type: string) =>
  postingRecord(
    { tx_hash: letter.repeat(64), posted_at: "2026-03-15T00:00:00Z", memo_hex: "ab".repeat(32) },
    { tx: { source_account: OTHER, source_account_sequence: "9" }, op: { type } },
  );

let dir: string;
let out: string;
let sampleOut: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "fp-scan-"));
  out = join(dir, "postings.json");
  sampleOut = join(dir, "sample.json");
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  vi.unstubAllGlobals();
});

function scan(transactions: FakeHorizon["transactions"], sequence: string) {
  vi.stubGlobal("fetch", new FakeHorizon(transactions, { sequence }).fetch());
  return runScan({ horizon: HORIZON, root, out, sampleOut });
}

describe("runScan", () => {
  it("lists the postings oldest first, after those from the archive, and counts what it rejected", async () => {
    const outgoing = own(3, { op: { to: OTHER } });
    await scan([own(4), spam("a", "payment"), own(2), spam("b", "payment"), outgoing], "104");
    const file = readJson<PostingsFile>(out);
    expect(file.postings.map((p) => p.tx_hash)).toEqual(
      [...archive.postings, own(2).tx, own(4).tx].map((x) => ("tx_hash" in x ? x.tx_hash : x.hash)),
    );
    expect(file.rejected).toEqual({ "not sent by the account": 2, "payment is not to itself": 1 });
    expect(file.account_sourced_non_official.at(-1)).toMatchObject({
      tx_hash: outgoing.tx.hash,
      reason: "payment is not to itself",
      data_source: "horizon",
    });
    expect(file.sequence_check).toEqual({
      first_seen: "102",
      last_seen: "104",
      gaps: [],
      last_equals_account_sequence: true,
    });
  });

  it("refuses an answer that leaves out one of the account's own transactions, and writes nothing", async () => {
    const left = (numbers: string) =>
      `Horizon left out transactions that ${COMMERCE_ACCOUNT} sent, with the numbers ${numbers}`;
    await expect(scan([own(1), own(4)], "104")).rejects.toThrow(left("102 to 103"));
    await expect(scan([own(1), own(2)], "104")).rejects.toThrow(left("103 to 104"));
    await expect(scan([own(1), own(3)], "104")).rejects.toThrow(left("102 to 102, 104 to 104"));
    expect(existsSync(out)).toBe(false);
  });

  it("keeps three postings and one spam transaction of each kind for the filter's tests, without the fields that it doesn't read", async () => {
    await scan(
      [
        own(1),
        spam("a", "payment"),
        own(2),
        spam("b", "payment"),
        own(3),
        spam("c", "create_claimable_balance"),
        own(4),
      ],
      "104",
    );
    const sample = readJson<{
      transactions: Array<{ hash: string }>;
      operations: Array<Record<string, unknown>>;
    }>(sampleOut);
    expect(sample.transactions.map((t) => t.hash[0]).sort()).toEqual(["1", "2", "3", "a", "c"]);
    expect(sample.operations).toHaveLength(5);
    const committed = readJson<typeof sample>(paths(root).horizonSample);
    for (const kind of ["transactions", "operations"] as const) {
      const fields = new Set(committed[kind].flatMap((r) => Object.keys(r)));
      for (const r of sample[kind]) for (const f of Object.keys(r)) expect(fields).toContain(f);
    }
  });
});
