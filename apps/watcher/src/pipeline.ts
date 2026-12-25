/**
 * The fail-closed path from a PDF to a proposable vintage: hash the bytes,
 * find the official Commerce posting whose memo is that hash, read the
 * posting again on Horizon mainnet, extract, and check that the times agree.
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
import { fetchTransaction } from "./horizon";
import { paths, readJson, type PostingsFile } from "./fixtures";

/**
 * The document or its posting doesn't check out, so there is nothing to sign. Trying again won't
 * help.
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

export async function prepareGdp(
  pdf: Uint8Array,
  opts: { horizon: string; root?: string; postings?: OfficialPosting[]; figure?: ReleaseFigure },
): Promise<PreparedGdp> {
  const docSha256 = sha256Hex(pdf);
  const postings = opts.postings ?? readJson<PostingsFile>(paths(opts.root).postings).postings;
  const listed = postings.find((p) => p.memo_hex === docSha256);
  if (!listed) throw new RefusedError(`no official Commerce posting has memo ${docSha256}`);
  if (listed.data_source !== "horizon") {
    throw new RefusedError(
      `posting ${listed.tx_hash} predates Horizon's history; check it with fp verify`,
    );
  }

  // The list says where to look. What gets signed is what Horizon says now.
  const { tx, ops } = await fetchTransaction(opts.horizon, listed.tx_hash);
  const c = classifyTransaction(tx, ops);
  if (!c.official)
    throw new RefusedError(`${listed.tx_hash} is not an official posting (${c.reason})`);
  const { posting } = c;
  if (posting.memo_hex !== docSha256)
    throw new RefusedError("memo on Horizon differs from the document hash");

  const r = (await extractReleaseFromPdf(pdf))[opts.figure ?? "growth"];
  if (!r.ok) throw new RefusedError(`extraction failed (${r.reason})`);
  if (r.extraction.releasedAt > unixSeconds(posting.posted_at)) {
    throw new RefusedError("the posting is older than the release time that the document states");
  }
  return { docSha256, posting, extraction: r.extraction };
}
