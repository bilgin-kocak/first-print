/** The tamper panel's check: does this file's hash appear in any Commerce memo? */
import type { OfficialPosting } from "@first-print/core";
import { POSTINGS, fixtureForMemo, type FixtureDoc } from "./data";
import { sha256Hex } from "./hash";

export interface TamperResult {
  name: string;
  size: number;
  sha256: string;
  /** The posting whose memo equals the hash, if any. */
  match?: { tx_hash: string; posted_at: string; source: "committed" | "horizon"; doc?: FixtureDoc };
  /** How many memos the hash was compared with. */
  compared: number;
}

export async function checkDocument(
  name: string,
  bytes: ArrayBuffer | Uint8Array,
  latest: readonly OfficialPosting[] = [],
): Promise<TamperResult> {
  const sha256 = await sha256Hex(bytes);
  const size = bytes.byteLength;
  const memos = new Map<string, { tx_hash: string; posted_at: string; source: "committed" | "horizon" }>();
  for (const p of POSTINGS) memos.set(p.memo_hex, { tx_hash: p.tx_hash, posted_at: p.posted_at, source: "committed" });
  for (const p of latest) if (!memos.has(p.memo_hex)) memos.set(p.memo_hex, { tx_hash: p.tx_hash, posted_at: p.posted_at, source: "horizon" });
  const hit = memos.get(sha256);
  return {
    name,
    size,
    sha256,
    compared: memos.size,
    ...(hit ? { match: { ...hit, doc: fixtureForMemo(sha256) } } : {}),
  };
}

/** A copy of `bytes` with one byte flipped in the middle: the smallest possible edit. */
export function flipOneByte(bytes: Uint8Array): Uint8Array {
  const copy = bytes.slice();
  const i = Math.floor(copy.length / 2);
  copy[i] = (copy[i] ?? 0) ^ 0x01;
  return copy;
}
