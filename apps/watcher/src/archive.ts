/**
 * Reads a transaction from a Stellar history archive (SEP-free, plain HTTPS +
 * gzip + XDR), for postings older than SDF Horizon's retention window. The
 * result is shaped like Horizon's records so the same classification rule
 * (core `classifyTransaction`) decides whether it is an official posting.
 */
import { gunzipSync } from "node:zlib";
import {
  bytesToHex,
  isoSeconds,
  type HorizonOperation,
  type HorizonTransaction,
} from "@first-print/core";
import {
  FeeBumpTransaction,
  Networks,
  TransactionBuilder,
  xdr,
  type Transaction,
} from "@stellar/stellar-sdk";
import { fetchWithRetry, HttpError } from "./http";

export const SDF_ARCHIVE = "https://history.stellar.org/prd/core-live/core_live_001";

export type ArchiveKind = "transactions" | "results" | "ledger";

/** `transactions/03/7f/3c/transactions-037f3cbf.xdr.gz` for checkpoint 037f3cbf. */
export function archivePath(kind: ArchiveKind, checkpoint: string): string {
  if (!/^[0-9a-f]{8}$/.test(checkpoint)) throw new Error(`bad checkpoint ${checkpoint}`);
  return `${kind}/${checkpoint.slice(0, 2)}/${checkpoint.slice(2, 4)}/${checkpoint.slice(4, 6)}/${kind}-${checkpoint}.xdr.gz`;
}

/** The checkpoint (every 64 ledgers) whose files hold `ledger`. */
export function checkpointFor(ledger: number): string {
  const cp = Math.floor(ledger / 64) * 64 + 63;
  return cp.toString(16).padStart(8, "0");
}

/** Splits an XDR stream framed with RFC 5531 record marks. */
export function* xdrRecords(buf: Uint8Array): Generator<Uint8Array> {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let off = 0;
  while (off < buf.length) {
    if (off + 4 > buf.length) throw new Error("truncated record mark");
    const mark = view.getUint32(off);
    const len = mark & 0x7fffffff;
    off += 4;
    if (off + len > buf.length) throw new Error("truncated record");
    yield buf.subarray(off, off + len);
    off += len;
  }
}

async function fetchArchiveFile(
  archive: string,
  kind: ArchiveKind,
  checkpoint: string,
): Promise<Uint8Array> {
  const url = `${archive}/${archivePath(kind, checkpoint)}`;
  const res = await fetchWithRetry(url, { timeoutMs: 120_000 });
  if (!res.ok) throw new HttpError(url, res.status, await res.text());
  return new Uint8Array(gunzipSync(new Uint8Array(await res.arrayBuffer())));
}

function envelopes(entry: xdr.TransactionHistoryEntry): xdr.TransactionEnvelope[] {
  const out = [...entry.txSet.txs];
  if (entry.ext.type === "generalizedTxSet") {
    for (const phase of entry.ext.generalizedTxSet.v1TxSet.phases) {
      if (phase.type === "v0Components") {
        for (const c of phase.v0Components) out.push(...c.txsMaybeDiscountedFee.txs);
      } else {
        for (const stage of phase.parallelTxsComponent.executionStages)
          for (const cluster of stage) out.push(...cluster);
      }
    }
  }
  return out;
}

export interface ArchiveTransaction {
  tx: HorizonTransaction;
  ops: HorizonOperation[];
  /** Files read, for the record. */
  files: string[];
}

/**
 * Finds `txHash` in the checkpoint, checks its result, and returns it in
 * Horizon's shape. `created_at` is the ledger's close time from the ledger
 * file. Throws if the transaction is not in the checkpoint.
 */
export async function archiveTransaction(
  txHash: string,
  opts: { checkpoint: string; archive?: string; passphrase?: string },
): Promise<ArchiveTransaction> {
  const archive = opts.archive ?? SDF_ARCHIVE;
  const passphrase = opts.passphrase ?? Networks.PUBLIC;
  const want = txHash.toLowerCase();
  const files = (["transactions", "results", "ledger"] as const).map(
    (k) => `${archive}/${archivePath(k, opts.checkpoint)}`,
  );

  let found:
    { ledger: number; tx: Transaction; outer: Transaction | FeeBumpTransaction } | undefined;
  for (const rec of xdrRecords(await fetchArchiveFile(archive, "transactions", opts.checkpoint))) {
    const entry = xdr.TransactionHistoryEntry.fromXdr(rec);
    for (const env of envelopes(entry)) {
      const outer = TransactionBuilder.fromXDR(env.toXdr("base64"), passphrase);
      if (bytesToHex(outer.hash()) !== want) continue;
      const tx = outer instanceof FeeBumpTransaction ? outer.innerTransaction : outer;
      found = { ledger: entry.ledgerSeq, tx, outer };
    }
    if (found) break;
  }
  if (!found) throw new Error(`transaction ${want} is not in checkpoint ${opts.checkpoint}`);

  let successful: boolean | undefined;
  for (const rec of xdrRecords(await fetchArchiveFile(archive, "results", opts.checkpoint))) {
    const entry = xdr.TransactionHistoryResultEntry.fromXdr(rec);
    if (entry.ledgerSeq !== found.ledger) continue;
    const pair = entry.txResultSet.results.find(
      (r) => bytesToHex(r.transactionHash.value) === want,
    );
    if (pair)
      successful =
        pair.result.result.type === "txSuccess" ||
        pair.result.result.type === "txFeeBumpInnerSuccess";
  }
  if (successful === undefined)
    throw new Error(`no result for ${want} in checkpoint ${opts.checkpoint}`);

  let closeTime: bigint | undefined;
  for (const rec of xdrRecords(await fetchArchiveFile(archive, "ledger", opts.checkpoint))) {
    const entry = xdr.LedgerHeaderHistoryEntry.fromXdr(rec);
    if (entry.header.ledgerSeq === found.ledger) closeTime = entry.header.scpValue.closeTime;
  }
  if (closeTime === undefined) throw new Error(`no ledger header for ${found.ledger}`);

  const t = found.tx;
  const memo = t.memo;
  const tx: HorizonTransaction = {
    hash: want,
    ledger: found.ledger,
    created_at: isoSeconds(Number(closeTime) * 1000),
    source_account: t.source,
    source_account_sequence: t.sequence,
    memo_type: memo.type,
    memo:
      memo.type === "hash" && memo.value
        ? Buffer.from(memo.value as Uint8Array).toString("base64")
        : memo.value?.toString(),
    successful,
    operation_count: t.operations.length,
    paging_token: "",
  };
  const ops: HorizonOperation[] = t.operations.map((op, i) => {
    const base: HorizonOperation = {
      id: `${want}-${i}`,
      type: op.type,
      transaction_hash: want,
      source_account: op.source ?? t.source,
    };
    if (op.type !== "payment") return base;
    const native = op.asset.isNative();
    return {
      ...base,
      from: op.source ?? t.source,
      to: op.destination,
      amount: op.amount,
      asset_type: native ? "native" : op.asset.getAssetType(),
      asset_code: native ? undefined : op.asset.getCode(),
      asset_issuer: native ? undefined : op.asset.getIssuer(),
    };
  });
  return { tx, ops, files };
}
