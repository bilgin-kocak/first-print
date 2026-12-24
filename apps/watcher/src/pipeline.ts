/**
 * The fail-closed path from a PDF to a proposable vintage: hash the bytes,
 * find the official Commerce posting whose memo is that hash, re-check the
 * posting on Horizon mainnet, extract, and check the times agree.
 */
import { classifyTransaction, COMMERCE_ACCOUNT, sha256Hex, type OfficialPosting } from "@first-print/core";
import { extractReleaseFromPdf, type GdpExtraction, type ReleaseFigure } from "@first-print/core/extract";
import { fetchTransaction } from "./horizon";
import { paths, readJson, type PostingsFile } from "./fixtures";
import { unixSeconds } from "./attest";

export interface PreparedGdp {
  docSha256: string;
  posting: OfficialPosting;
  extraction: GdpExtraction;
}

export async function prepareGdp(
  pdf: Uint8Array,
  opts: { horizon: string; root?: string; checkHorizon?: boolean; postings?: OfficialPosting[]; figure?: ReleaseFigure },
): Promise<PreparedGdp> {
  const docSha256 = sha256Hex(pdf);
  const postings = opts.postings ?? readJson<PostingsFile>(paths(opts.root).postings).postings;
  const posting = postings.find((p) => p.memo_hex === docSha256);
  if (!posting) throw new Error(`refused: no official Commerce posting has memo ${docSha256}`);

  if (opts.checkHorizon ?? true) {
    if (posting.data_source !== "horizon") {
      throw new Error(`refused: posting ${posting.tx_hash} predates Horizon's history; check it with fp verify`);
    }
    const { tx, ops } = await fetchTransaction(opts.horizon, posting.tx_hash);
    const c = classifyTransaction(tx, ops, COMMERCE_ACCOUNT);
    if (!c.official) throw new Error(`refused: ${posting.tx_hash} is not an official posting (${c.reason})`);
    if (c.posting.memo_hex !== docSha256) throw new Error(`refused: memo on Horizon differs from the document hash`);
  }

  const r = (await extractReleaseFromPdf(pdf))[opts.figure ?? "growth"];
  if (!r.ok) throw new Error(`refused: extraction failed (${r.reason})`);
  if (BigInt(r.extraction.releasedAt) > unixSeconds(posting.posted_at)) {
    throw new Error("refused: the posting is older than the release time the document states");
  }
  return { docSha256, posting, extraction: r.extraction };
}
