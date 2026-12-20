/**
 * Reads Commerce postings straight from Horizon mainnet (it allows browser
 * CORS) and applies the same rule as the watcher and `fp verify`.
 */
import { COMMERCE_ACCOUNT, classifyTransaction, type HorizonOperation, type HorizonTransaction, type OfficialPosting } from "@first-print/core";
import { HORIZON_URL } from "./config";

export class HorizonNotFound extends Error {}

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal, headers: { accept: "application/json" } });
  if (res.status === 404) throw new HorizonNotFound(url);
  if (!res.ok) throw new Error(`Horizon answered ${res.status} for ${url}`);
  return (await res.json()) as T;
}

type Page<T> = { _embedded: { records: T[] } };

export type PostingCheck = { official: true; posting: OfficialPosting } | { official: false; reason: string };

/** Fetches one transaction and its operations and classifies it. Throws HorizonNotFound for a 404. */
export async function fetchPosting(txHash: string, horizon = HORIZON_URL, signal?: AbortSignal): Promise<PostingCheck> {
  const tx = await getJson<HorizonTransaction>(`${horizon}/transactions/${txHash}`, signal);
  const ops = await getJson<Page<HorizonOperation>>(`${horizon}/transactions/${txHash}/operations?limit=200`, signal);
  return classifyTransaction(tx, ops._embedded.records);
}

/** The account's official postings among its latest 100 transactions, newest first. */
export async function latestPostings(horizon = HORIZON_URL, signal?: AbortSignal): Promise<OfficialPosting[]> {
  const page = await getJson<Page<HorizonTransaction>>(
    `${horizon}/accounts/${COMMERCE_ACCOUNT}/transactions?order=desc&limit=100`,
    signal,
  );
  const candidates = page._embedded.records.filter((t) => t.source_account === COMMERCE_ACCOUNT && t.memo_type === "hash");
  const out: OfficialPosting[] = [];
  for (const tx of candidates) {
    const ops = await getJson<Page<HorizonOperation>>(`${horizon}/transactions/${tx.hash}/operations?limit=200`, signal);
    const c = classifyTransaction(tx, ops._embedded.records);
    if (c.official) out.push(c.posting);
  }
  return out;
}
