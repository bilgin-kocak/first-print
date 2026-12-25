import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  COMMERCE_ACCOUNT,
  classifyTransaction,
  memoHashToHex,
  sequenceGaps,
  type HorizonOperation,
  type HorizonTransaction,
} from "../src";

const root = join(__dirname, "../../..");
const sample = JSON.parse(
  readFileSync(join(root, "fixtures/commerce/horizon-sample.json"), "utf8"),
) as {
  transactions: HorizonTransaction[];
  operations: HorizonOperation[];
};
const postings = JSON.parse(
  readFileSync(join(root, "fixtures/commerce/postings.json"), "utf8"),
) as {
  postings: Array<{ tx_hash: string; memo_hex: string }>;
};

const official = sample.transactions.filter((t) => t.source_account === COMMERCE_ACCOUNT);
const spam = sample.transactions.filter((t) => t.source_account !== COMMERCE_ACCOUNT);

function selfPayment(
  over: Partial<HorizonTransaction> = {},
  opOver: Partial<HorizonOperation> = {},
) {
  const tx: HorizonTransaction = {
    hash: "aa".repeat(32),
    ledger: 1,
    created_at: "2026-01-01T00:00:00Z",
    source_account: COMMERCE_ACCOUNT,
    source_account_sequence: "1",
    memo_type: "hash",
    memo: Buffer.alloc(32, 7).toString("base64"),
    successful: true,
    operation_count: 1,
    paging_token: "1",
    ...over,
  };
  const op: HorizonOperation = {
    id: "1",
    type: "payment",
    transaction_hash: tx.hash,
    source_account: COMMERCE_ACCOUNT,
    from: COMMERCE_ACCOUNT,
    to: COMMERCE_ACCOUNT,
    asset_type: "native",
    amount: "0.0000001",
    ...opOver,
  };
  return { tx, ops: [op] };
}

describe("classifyTransaction on real Horizon records", () => {
  it("has real official and spam samples to test against", () => {
    expect(official.length).toBeGreaterThanOrEqual(2);
    expect(spam.length).toBeGreaterThanOrEqual(2);
  });

  it.each(official.map((t) => [t.hash, t] as const))("accepts official posting %s", (_hash, tx) => {
    const c = classifyTransaction(tx, sample.operations);
    expect(c.official).toBe(true);
    if (!c.official) return;
    const expected = postings.postings.find((p) => p.tx_hash === tx.hash);
    expect(c.posting.memo_hex).toBe(expected?.memo_hex);
    expect(c.posting.memo_hex).toBe(memoHashToHex(tx.memo!));
  });

  it.each(spam.map((t) => [t.hash, t] as const))("rejects spam %s", (_hash, tx) => {
    const c = classifyTransaction(tx, sample.operations);
    expect(c).toEqual({ official: false, reason: "not sent by the account" });
  });
});

describe("classifyTransaction rules", () => {
  it("accepts a minimal self-payment with MEMO_HASH", () => {
    const { tx, ops } = selfPayment();
    expect(classifyTransaction(tx, ops)).toEqual({
      official: true,
      posting: {
        tx_hash: tx.hash,
        ledger: 1,
        posted_at: "2026-01-01T00:00:00Z",
        memo_hex: "07".repeat(32),
        amount: "0.0000001",
        asset: "native",
        source_sequence: "1",
        data_source: "horizon",
      },
    });
  });

  it("does not depend on the amount or the asset, and records both", () => {
    const token = { asset_type: "credit_alphanum4", asset_code: "USDC", asset_issuer: "GABC" };
    const { tx, ops } = selfPayment({}, { amount: "1.0000000", ...token });
    expect(classifyTransaction(tx, ops)).toMatchObject({
      official: true,
      posting: { amount: "1.0000000", asset: "USDC:GABC" },
    });
  });

  it("takes an operation without a source of its own as the transaction's", () => {
    const { tx, ops } = selfPayment({}, { source_account: undefined });
    expect(classifyTransaction(tx, ops).official).toBe(true);
  });

  it("rejects a failed transaction", () => {
    const { tx, ops } = selfPayment({ successful: false });
    expect(classifyTransaction(tx, ops)).toEqual({ official: false, reason: "failed transaction" });
  });

  it("rejects a self-payment with a text memo", () => {
    const { tx, ops } = selfPayment({ memo_type: "text", memo: "FREE MINER" });
    expect(classifyTransaction(tx, ops)).toEqual({ official: false, reason: "memo type text" });
  });

  it("rejects a hash memo that isn't there", () => {
    const { tx, ops } = selfPayment({ memo: undefined });
    expect(classifyTransaction(tx, ops)).toEqual({ official: false, reason: "missing memo" });
  });

  it("rejects a payment to another account (the real 2025-09-25 outgoing payment)", () => {
    const { tx, ops } = selfPayment({ memo_type: "none", memo: undefined });
    expect(classifyTransaction(tx, ops).official).toBe(false);
    const withHash = selfPayment(
      {},
      { to: "GA5XIGA5C7QTPTWXQHY6MCJRMTRZDOSHR6EFIBNDQTCQHG262N4GGKTM" },
    );
    expect(classifyTransaction(withHash.tx, withHash.ops)).toEqual({
      official: false,
      reason: "payment is not to itself",
    });
  });

  it("rejects somebody else's payment to the account, bundled into its own transaction", () => {
    const { tx, ops } = selfPayment(
      {},
      { from: "GA5XIGA5C7QTPTWXQHY6MCJRMTRZDOSHR6EFIBNDQTCQHG262N4GGKTM" },
    );
    expect(classifyTransaction(tx, ops)).toEqual({
      official: false,
      reason: "payment is not to itself",
    });
  });

  it("rejects any non-payment operation", () => {
    const { tx, ops } = selfPayment({}, { type: "create_claimable_balance" });
    expect(classifyTransaction(tx, ops)).toEqual({
      official: false,
      reason: "operation type create_claimable_balance",
    });
  });

  it("rejects when not every operation was seen", () => {
    const { tx, ops } = selfPayment({ operation_count: 2 });
    expect(classifyTransaction(tx, ops)).toEqual({
      official: false,
      reason: "operations incomplete (1 of 2)",
    });
    expect(classifyTransaction({ ...tx, operation_count: 0 }, [])).toEqual({
      official: false,
      reason: "operations incomplete (0 of 0)",
    });
  });

  it("rejects an operation sourced by another account inside the account's transaction", () => {
    const { tx, ops } = selfPayment({}, { source_account: "GDM2UBYC" });
    expect(classifyTransaction(tx, ops)).toEqual({
      official: false,
      reason: "operation source is another account",
    });
  });

  it("rejects a hash memo that is not 32 bytes", () => {
    const { tx, ops } = selfPayment({ memo: Buffer.alloc(31).toString("base64") });
    expect(classifyTransaction(tx, ops)).toEqual({
      official: false,
      reason: "MEMO_HASH must be 32 bytes, got 31",
    });
  });
});

describe("sequenceGaps", () => {
  it("finds the missing numbers in any order", () => {
    expect(sequenceGaps([5n, 1n, 2n, 3n])).toEqual([[4n, 4n]]);
    expect(sequenceGaps([9n, 3n, 10n, 1n, 7n, 2n])).toEqual([
      [4n, 6n],
      [8n, 8n],
    ]);
  });

  it("finds none in a full run, and doesn't mind a number seen twice", () => {
    expect(sequenceGaps([12n, 11n, 10n])).toEqual([]);
    expect(sequenceGaps([10n, 11n, 11n, 12n])).toEqual([]);
    expect(sequenceGaps([])).toEqual([]);
  });
});
