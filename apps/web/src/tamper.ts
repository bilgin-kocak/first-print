/** The tamper panel's check: does this file's hash appear in any Commerce memo? */
import type { OfficialPosting } from "@first-print/core";
import { FIXTURES, POSTINGS, fixtureForMemo, type FixtureDoc } from "./data";
import { sha256Hex } from "./hash";

export interface TamperResult {
  name: string;
  size: number;
  sha256: string;
  /** The posting whose memo equals the hash, if any. */
  match?: { tx_hash: string; posted_at: string; source: "committed" | "horizon"; doc?: FixtureDoc };
  /** How many memos the hash was compared with. */
  compared: number;
  /** The file is BEA's own copy of a release whose posting has a different memo. */
  mismatch?: { doc: FixtureDoc; memo_hex: string; tx_hash: string; posted_at: string };
}

/** BEA files in fixtures/ that don't hash to the memo Commerce posted for the same release. */
export const REFUSED: readonly FixtureDoc[] = FIXTURES.filter((f) => f.posting && f.memo_match === false);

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
  const refused = REFUSED.find((f) => f.sha256 === sha256);
  return {
    name,
    size,
    sha256,
    compared: memos.size,
    ...(hit ? { match: { ...hit, doc: fixtureForMemo(sha256) } } : {}),
    ...(!hit && refused?.posting
      ? { mismatch: { doc: refused, memo_hex: refused.posting.memo_hex, tx_hash: refused.posting.tx_hash, posted_at: refused.posting.posted_at } }
      : {}),
  };
}

/** A copy of `bytes` with one byte flipped in the middle: the smallest possible edit. */
export function flipOneByte(bytes: Uint8Array): Uint8Array {
  const copy = bytes.slice();
  const i = Math.floor(copy.length / 2);
  copy[i] = (copy[i] ?? 0) ^ 0x01;
  return copy;
}
