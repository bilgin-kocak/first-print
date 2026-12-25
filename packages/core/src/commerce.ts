import { base64ToBytes, bytesToHex } from "./bytes";
import { COMMERCE_ACCOUNT } from "./constants";

/** The subset of a Horizon transaction record that classification needs. */
export interface HorizonTransaction {
  hash: string;
  ledger: number;
  created_at: string;
  source_account: string;
  source_account_sequence: string;
  memo_type: string;
  memo?: string;
  successful: boolean;
  operation_count: number;
  paging_token: string;
  fee_charged?: string | number;
}

/** The subset of a Horizon operation record that classification needs. */
export interface HorizonOperation {
  id: string;
  type: string;
  transaction_hash: string;
  source_account?: string;
  from?: string;
  to?: string;
  asset_type?: string;
  asset_code?: string;
  asset_issuer?: string;
  amount?: string;
  transaction_successful?: boolean;
}

/** An official posting: a successful self-payment by the account carrying a MEMO_HASH. */
export interface OfficialPosting {
  tx_hash: string;
  ledger: number;
  posted_at: string;
  memo_hex: string;
  amount: string;
  asset: string;
  source_sequence: string;
  data_source: "horizon" | "history-archive";
}

export type Classification =
  { official: true; posting: OfficialPosting } | { official: false; reason: string };

export function memoHashToHex(memoBase64: string): string {
  const bytes = base64ToBytes(memoBase64);
  if (bytes.length !== 32) throw new Error(`MEMO_HASH must be 32 bytes, got ${bytes.length}`);
  return bytesToHex(bytes);
}

function assetName(op: HorizonOperation): string {
  if (op.asset_type === "native") return "native";
  return `${op.asset_code ?? "?"}:${op.asset_issuer ?? "?"}`;
}

/**
 * SPEC §3.1: a transaction is an official posting only if
 *  - it succeeded,
 *  - its source is the account,
 *  - its memo type is MEMO_HASH, and
 *  - every one of its operations is a payment from the account to itself.
 * Everything else (spam payments, claimable balances, outgoing payments) is rejected.
 * Amount and fee are deliberately ignored: official postings have used 0.0000010 to 1 XLM.
 */
export function classifyTransaction(
  tx: HorizonTransaction,
  ops: readonly HorizonOperation[],
  account: string = COMMERCE_ACCOUNT,
): Classification {
  if (!tx.successful) return { official: false, reason: "failed transaction" };
  if (tx.source_account !== account) return { official: false, reason: "not sent by the account" };
  if (tx.memo_type !== "hash") return { official: false, reason: `memo type ${tx.memo_type}` };
  if (!tx.memo) return { official: false, reason: "missing memo" };
  const own = ops.filter((op) => op.transaction_hash === tx.hash);
  if (own.length === 0 || own.length !== tx.operation_count) {
    return {
      official: false,
      reason: `operations incomplete (${own.length} of ${tx.operation_count})`,
    };
  }
  for (const op of own) {
    if (op.type !== "payment") return { official: false, reason: `operation type ${op.type}` };
    if (op.from !== account || op.to !== account)
      return { official: false, reason: "payment is not to itself" };
    if (op.source_account !== undefined && op.source_account !== account) {
      return { official: false, reason: "operation source is another account" };
    }
  }
  let memoHex: string;
  try {
    memoHex = memoHashToHex(tx.memo);
  } catch (e) {
    return { official: false, reason: (e as Error).message };
  }
  const first = own[0]!;
  return {
    official: true,
    posting: {
      tx_hash: tx.hash,
      ledger: tx.ledger,
      posted_at: tx.created_at,
      memo_hex: memoHex,
      amount: first.amount ?? "0",
      asset: assetName(first),
      source_sequence: tx.source_account_sequence,
      data_source: "horizon",
    },
  };
}

/**
 * Sequence numbers of transactions sent by one account must be contiguous; gaps mean missed
 * transactions.
 */
export function sequenceGaps(sequences: readonly bigint[]): Array<[bigint, bigint]> {
  const sorted = [...sequences].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const gaps: Array<[bigint, bigint]> = [];
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1]!;
    const cur = sorted[i]!;
    if (cur - prev > 1n) gaps.push([prev + 1n, cur - 1n]);
  }
  return gaps;
}
