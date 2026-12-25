/** The tamper panel's check: does this file's hash appear in any Commerce memo? */
import type { OfficialPosting } from "@first-print/core";
import { FIXTURES, POSTINGS, fixtureForMemo, type FixtureDoc } from "./data";

/** One Commerce posting, as far as the panel shows it. */
interface Posted {
  tx_hash: string;
  posted_at: string;
}

export interface Comparison {
  /** The posting whose memo equals the hash, if any. */
  match?: Posted & { doc?: FixtureDoc };
  /** The file is BEA's own copy of a release whose posting has a different memo. */
  mismatch?: Posted & { doc: FixtureDoc; memo_hex: string };
  /** How many memos the hash was compared with. */
  compared: number;
}

/** BEA files in fixtures/ that don't hash to the memo Commerce posted for the same release. */
export const REFUSED: readonly FixtureDoc[] = FIXTURES.filter(
  (f) => f.posting && f.memo_match === false,
);

/** Looks for a file's hash among the committed memos and the `latest` ones from Horizon. */
export function compare(sha256: string, latest: readonly OfficialPosting[] = []): Comparison {
  const memos = new Map([...latest, ...POSTINGS].map((p) => [p.memo_hex, p]));
  const compared = memos.size;
  const hit = memos.get(sha256);
  if (hit) {
    const { tx_hash, posted_at } = hit;
    return { compared, match: { tx_hash, posted_at, doc: fixtureForMemo(sha256) } };
  }
  const doc = REFUSED.find((f) => f.sha256 === sha256);
  if (!doc?.posting) return { compared };
  const { memo_hex, tx_hash, posted_at } = doc.posting;
  return { compared, mismatch: { doc, memo_hex, tx_hash, posted_at } };
}

/** A copy of `bytes` with one byte flipped in the middle: the smallest possible edit. */
export function flipOneByte(bytes: Uint8Array): Uint8Array {
  const copy = bytes.slice();
  const i = Math.floor(copy.length / 2);
  copy[i] = (copy[i] ?? 0) ^ 0x01;
  return copy;
}
