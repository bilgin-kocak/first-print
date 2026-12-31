/**
 * The fail-closed path from a PDF to a proposable vintage: hash the bytes,
 * find the official Commerce posting whose memo is that hash, read the
 * posting again from mainnet, extract, and check that the times agree.
 */
import {
  classifyTransaction,
  sha256Hex,
  unixSeconds,
  type OfficialPosting,
} from "@first-print/core";
import {
  extractReleaseFromPdf,
  type GdpExtraction,
  type ReleaseFigure,
} from "@first-print/core/extract";
import { archiveTransaction } from "./archive";
import { paths, readJson, type PostingsFile } from "./fixtures";
import { horizonTransaction } from "./horizon";

/**
 * The document or its posting doesn't check out as it is now, so there is nothing to sign. Trying
 * again helps only if one of them has changed: an archive page, for example, is updated some time
 * after the release.
 */
export class RefusedError extends Error {
  constructor(readonly reason: string) {
    super(`refused: ${reason}`);
  }
}

export interface PreparedGdp {
  docSha256: string;
  posting: OfficialPosting;
  extraction: GdpExtraction;
}

/** Where to find a posting: its transaction and that one's ledger. */
export type KnownPosting = Pick<OfficialPosting, "memo_hex" | "tx_hash" | "ledger">;

export async function prepareGdp(
  pdf: Uint8Array,
  opts: { horizon: string; root?: string; postings?: KnownPosting[]; figure?: ReleaseFigure },
): Promise<PreparedGdp> {
  const docSha256 = sha256Hex(pdf);
  const postings: KnownPosting[] =
    opts.postings ?? readJson<PostingsFile>(paths(opts.root).postings).postings;
  const listed = postings.find((p) => p.memo_hex === docSha256);
  if (!listed) throw new RefusedError(`no official Commerce posting has memo ${docSha256}`);

  // The list says where to look. What gets signed is what the network says now.
  const { tx_hash, ledger } = listed;
  const found =
    (await horizonTransaction(opts.horizon, tx_hash)) ??
    (await archiveTransaction(tx_hash, ledger));
  const c = classifyTransaction(found.tx, found.ops);
  if (!c.official) throw new RefusedError(`${tx_hash} is not an official posting (${c.reason})`);
  const posting = { ...c.posting, data_source: found.source };
  if (posting.memo_hex !== docSha256)
    throw new RefusedError("the memo on chain differs from the document hash");

  const r = (await extractReleaseFromPdf(pdf))[opts.figure ?? "growth"];
  if (!r.ok) throw new RefusedError(`extraction failed (${r.reason})`);
  if (r.extraction.releasedAt > unixSeconds(posting.posted_at)) {
    throw new RefusedError("the posting is older than the release time that the document states");
  }
  return { docSha256, posting, extraction: r.extraction };
}
