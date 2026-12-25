import {
  COMMERCE_ACCOUNT,
  classifyTransaction,
  sequenceGaps,
  type HorizonOperation,
  type HorizonTransaction,
  type OfficialPosting,
} from "@first-print/core";
import { fetchJson } from "./http";

interface Page<T> {
  _embedded: { records: T[] };
  _links: { next?: { href: string } };
}

type OperationWithTx = HorizonOperation & { transaction?: HorizonTransaction };

export interface HorizonRoot {
  horizon_version: string;
  core_version: string;
  current_protocol_version: number;
  history_elder_ledger: number;
  history_latest_ledger: number;
}

/** Follow `_links.next` until an empty page. Throws after `maxPages`, because a part of the answer could mislead. */
export async function paginate<T>(firstUrl: string, maxPages = 500): Promise<T[]> {
  const out: T[] = [];
  let url: string | undefined = firstUrl;
  for (let i = 0; url; i++) {
    if (i === maxPages) throw new Error(`more than ${maxPages} pages at ${firstUrl}`);
    const page: Page<T> = await fetchJson<Page<T>>(url);
    const records = page._embedded.records;
    if (records.length === 0) break;
    out.push(...records);
    url = page._links.next?.href;
  }
  return out;
}

export interface ScanResult {
  account: string;
  horizon: string;
  scanned_at: string;
  root: Pick<HorizonRoot, "horizon_version" | "core_version" | "current_protocol_version" | "history_elder_ledger">;
  account_sequence: string;
  postings: OfficialPosting[];
  /** Transactions sent by the account that are not official postings. */
  account_sourced_non_official: Array<{ tx_hash: string; ledger: number; created_at: string; reason: string }>;
  /** Count of rejected transactions by reason (spam etc.). */
  rejected: Record<string, number>;
  sequence_check: {
    first_seen: string | null;
    last_seen: string | null;
    gaps: Array<[string, string]>;
    last_equals_account_sequence: boolean;
  };
  /** Raw records kept for filter tests (a few official and a few spam). */
  sample: { transactions: HorizonTransaction[]; operations: HorizonOperation[] };
}

/**
 * Scan every operation involving the account (ascending, with transactions joined), group by transaction and
 * classify. Account-sourced sequence numbers prove that no transaction sent by the account was missed inside
 * Horizon's retention window.
 */
export async function scanAccount(horizon: string, account: string = COMMERCE_ACCOUNT): Promise<ScanResult> {
  const root = await fetchJson<HorizonRoot>(`${horizon}/`);
  const acct = await fetchJson<{ sequence: string }>(`${horizon}/accounts/${account}`);
  const ops = await paginate<OperationWithTx>(
    `${horizon}/accounts/${account}/operations?order=asc&limit=200&join=transactions&include_failed=true`,
  );

  const txs = new Map<string, HorizonTransaction>();
  const opsByTx = new Map<string, HorizonOperation[]>();
  for (const op of ops) {
    if (!op.transaction) throw new Error(`operation ${op.id} came without its transaction`);
    txs.set(op.transaction_hash, op.transaction);
    const list = opsByTx.get(op.transaction_hash) ?? [];
    list.push(op);
    opsByTx.set(op.transaction_hash, list);
  }

  const postings: OfficialPosting[] = [];
  const nonOfficial: ScanResult["account_sourced_non_official"] = [];
  const rejected: Record<string, number> = {};
  const accountSequences: bigint[] = [];
  const sampleTx: HorizonTransaction[] = [];
  const sampleOps: HorizonOperation[] = [];
  // Keep a few real records for filter tests: the first two postings and one spam tx per operation type.
  const sampled = new Set<string>();
  const addSample = (key: string, tx: HorizonTransaction, txOps: HorizonOperation[]) => {
    if (sampled.has(key)) return;
    sampled.add(key);
    sampleTx.push(stripTx(tx));
    sampleOps.push(...txOps.map(stripOp));
  };

  for (const [hash, tx] of txs) {
    const txOps = opsByTx.get(hash) ?? [];
    const c = classifyTransaction(tx, txOps, account);
    if (tx.source_account === account) accountSequences.push(BigInt(tx.source_account_sequence));
    if (c.official) {
      postings.push(c.posting);
      addSample(`official-${postings.length > 2 ? "extra" : postings.length}`, tx, txOps);
    } else {
      rejected[c.reason] = (rejected[c.reason] ?? 0) + 1;
      if (tx.source_account === account) {
        nonOfficial.push({ tx_hash: hash, ledger: tx.ledger, created_at: tx.created_at, reason: c.reason });
      } else {
        addSample(`spam-${txOps[0]?.type ?? "none"}`, tx, txOps);
      }
    }
  }

  postings.sort((a, b) => a.ledger - b.ledger);
  const sorted = [...accountSequences].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return {
    account,
    horizon,
    scanned_at: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
    root: {
      horizon_version: root.horizon_version,
      core_version: root.core_version,
      current_protocol_version: root.current_protocol_version,
      history_elder_ledger: root.history_elder_ledger,
    },
    account_sequence: acct.sequence,
    postings,
    account_sourced_non_official: nonOfficial,
    rejected,
    sequence_check: {
      first_seen: sorted[0]?.toString() ?? null,
      last_seen: sorted.at(-1)?.toString() ?? null,
      gaps: sequenceGaps(sorted).map(([a, b]) => [a.toString(), b.toString()]),
      last_equals_account_sequence: sorted.at(-1)?.toString() === acct.sequence,
    },
    sample: { transactions: sampleTx, operations: sampleOps },
  };
}

function stripTx(tx: HorizonTransaction): HorizonTransaction {
  const { hash, ledger, created_at, source_account, source_account_sequence, memo_type, memo, successful } = tx;
  return {
    hash,
    ledger,
    created_at,
    source_account,
    source_account_sequence,
    memo_type,
    ...(memo !== undefined ? { memo } : {}),
    successful,
    operation_count: tx.operation_count,
    paging_token: tx.paging_token,
    fee_charged: tx.fee_charged,
  };
}

function stripOp(op: HorizonOperation): HorizonOperation {
  const keep: (keyof HorizonOperation)[] = [
    "id",
    "type",
    "transaction_hash",
    "source_account",
    "from",
    "to",
    "asset_type",
    "asset_code",
    "asset_issuer",
    "amount",
    "transaction_successful",
  ];
  const out: Partial<HorizonOperation> = {};
  for (const k of keep) if (op[k] !== undefined) (out as Record<string, unknown>)[k] = op[k];
  return out as HorizonOperation;
}

/** Fetch one transaction and its operations; used by `match`, `verify` and `watch`. */
export async function fetchTransaction(
  horizon: string,
  hash: string,
): Promise<{ tx: HorizonTransaction; ops: HorizonOperation[] }> {
  const tx = await fetchJson<HorizonTransaction>(`${horizon}/transactions/${hash}`);
  const ops = await paginate<HorizonOperation>(`${horizon}/transactions/${hash}/operations?limit=200`);
  return { tx, ops };
}
