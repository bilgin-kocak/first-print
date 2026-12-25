import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { COMMERCE_ACCOUNT, classifyTransaction } from "@first-print/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { paths, readJson, repoRoot, runScan, writeJson, type PostingsFile } from "../src/index";
import { FakeHorizon, HORIZON, postingRecord, type FakeTransaction } from "./fake-horizon";

const committed = paths(repoRoot());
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
/** Its nth transaction as an earlier scan listed it. */
function listed(n: number) {
  const { tx, ops } = own(n);
  const c = classifyTransaction(tx, ops);
  if (!c.official) throw new Error(c.reason);
  return c.posting;
}
const spam = (letter: string, type: string) =>
  postingRecord(
    { tx_hash: letter.repeat(64), posted_at: "2026-03-15T00:00:00Z", memo_hex: "ab".repeat(32) },
    { tx: { source_account: OTHER, source_account_sequence: "9" }, op: { type } },
  );

let root: string;
let out: string;
let sampleOut: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "fp-scan-"));
  ({ postings: out, horizonSample: sampleOut } = paths(root));
  mkdirSync(dirname(out), { recursive: true });
  writeJson(out, { postings: [], account_sourced_non_official: [] });
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
  vi.unstubAllGlobals();
});

function scan(transactions: FakeTransaction[], sequence: string) {
  vi.stubGlobal("fetch", new FakeHorizon(transactions, { sequence }).fetch());
  return runScan({ horizon: HORIZON, root, sampleOut });
}
const hashes = (xs: ReadonlyArray<{ tx_hash: string }>) => xs.map((x) => x.tx_hash[0]).join("");

describe("runScan", () => {
  it("lists the postings oldest first, and counts what it rejected", async () => {
    const outgoing = own(3, { op: { to: OTHER } });
    await scan([own(4), spam("a", "payment"), own(2), spam("b", "payment"), outgoing], "104");
    const file = readJson<PostingsFile>(out);
    expect(hashes(file.postings)).toBe("24");
    expect(file.rejected).toEqual({ "not sent by the account": 2, "payment is not to itself": 1 });
    expect(file.account_sourced_non_official).toEqual([
      {
        tx_hash: outgoing.tx.hash,
        ledger: outgoing.tx.ledger,
        created_at: outgoing.tx.created_at,
        reason: "payment is not to itself",
        source_sequence: "103",
        data_source: "horizon",
      },
    ]);
    expect(file.sequence_check).toEqual({
      first_seen: "102",
      last_seen: "104",
      gaps: [],
      last_equals_account_sequence: true,
    });
  });

  it("keeps what an earlier scan found once Horizon has dropped it", async () => {
    await scan([own(1), own(2, { op: { to: OTHER } }), own(3)], "103");
    await scan([own(3), own(4)], "104");
    const file = readJson<PostingsFile>(out);
    expect(hashes(file.postings)).toBe("134");
    expect(hashes(file.account_sourced_non_official)).toBe("2");
    expect(file.sequence_check).toMatchObject({ first_seen: "101", last_seen: "104" });
  });

  it("refuses a list that lacks one of the account's own transactions, and leaves the file alone", async () => {
    const lost = (numbers: string) =>
      `transactions that ${COMMERCE_ACCOUNT} sent are missing, with the numbers ${numbers}. Nothing was written`;
    await expect(scan([own(1), own(4)], "104")).rejects.toThrow(lost("102 to 103"));
    await expect(scan([own(1), own(2)], "104")).rejects.toThrow(lost("103 to 104"));
    await expect(scan([own(1), own(3)], "104")).rejects.toThrow(lost("102 to 102, 104 to 104"));

    // Horizon had dropped the second one before any scan saw it.
    writeJson(out, { postings: [listed(1)], account_sourced_non_official: [] });
    const before = readFileSync(out, "utf8");
    await expect(scan([own(3), own(4)], "104")).rejects.toThrow(lost("102 to 102"));
    expect(readFileSync(out, "utf8")).toBe(before);
    expect(existsSync(sampleOut)).toBe(false);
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
    const current = readJson<typeof sample>(committed.horizonSample);
    for (const kind of ["transactions", "operations"] as const) {
      const fields = new Set(current[kind].flatMap((r) => Object.keys(r)));
      for (const r of sample[kind]) for (const f of Object.keys(r)) expect(fields).toContain(f);
    }
  });
});

it("the committed list has everything the account ever sent, without a hole", () => {
  const file = readJson<PostingsFile>(committed.postings);
  const numbers = [...file.postings, ...file.account_sourced_non_official]
    .map((x) => BigInt(x.source_sequence))
    .sort((a, b) => (a < b ? -1 : 1));
  // An account's numbers start at the ledger that created it, times 2^32.
  const created = 58_669_805n << 32n;
  expect(numbers).toEqual(numbers.map((_, i) => created + BigInt(i) + 1n));
  expect(String(numbers.at(-1))).toBe(file.account_sequence);
});
