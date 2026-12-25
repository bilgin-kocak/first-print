/** Reads Stellar mainnet through Horizon. */
import type { HorizonOperation, HorizonTransaction } from "@first-print/core";
import { fetchJson } from "./http";

export interface Page<T> {
  _embedded: { records: T[] };
  _links: { next?: { href: string } };
}

export interface HorizonRoot {
  horizon_version: string;
  core_version: string;
  current_protocol_version: number;
  history_elder_ledger: number;
  history_latest_ledger: number;
}

/** A transaction and its operations, which is what `classifyTransaction` needs. */
export interface TransactionWithOps {
  tx: HorizonTransaction;
  ops: HorizonOperation[];
}

/**
 * Follow `_links.next` until an empty page. Throws after `maxPages`, because a part of the answer
 * could mislead.
 */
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

/** One transaction by its hash. */
export async function fetchTransaction(horizon: string, hash: string): Promise<TransactionWithOps> {
  const tx = await fetchJson<HorizonTransaction>(`${horizon}/transactions/${hash}`);
  const ops = await paginate<HorizonOperation>(
    `${horizon}/transactions/${hash}/operations?limit=200`,
  );
  return { tx, ops };
}

/** Every transaction that involves the account, oldest first, as far back as Horizon keeps them. */
export async function accountHistory(
  horizon: string,
  account: string,
): Promise<TransactionWithOps[]> {
  const records = await paginate<HorizonOperation & { transaction?: HorizonTransaction }>(
    `${horizon}/accounts/${account}/operations?order=asc&limit=200&join=transactions&include_failed=true`,
  );
  const byHash = new Map<string, TransactionWithOps>();
  for (const { transaction: tx, ...op } of records) {
    if (!tx) throw new Error(`operation ${op.id} came without its transaction`);
    const known = byHash.get(tx.hash);
    if (known) known.ops.push(op);
    else byHash.set(tx.hash, { tx, ops: [op] });
  }
  return [...byHash.values()];
}
