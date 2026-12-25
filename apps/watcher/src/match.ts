import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sha256Hex } from "@first-print/core";
import { discoverGdpPdfs, type DownloadedPdf, type Tried } from "./bea";
import { paths, readJson, type BeaIndexEntry, type BeaIndexFile } from "./fixtures";
import { PdfMatcher } from "./poll";

export type MatchResult =
  | { matched: true; source: "fixture"; entry: BeaIndexEntry; bytes: Uint8Array }
  | { matched: true; source: "bea"; pdf: DownloadedPdf }
  | { matched: false; reason: string; tried: Tried[] };

/**
 * Find the document whose SHA-256 equals a posting's memo. The hash is the only link between a
 * posting and a release: dates only order candidates. No exact match means no attestation.
 */
export async function matchMemo(
  memoHex: string,
  opts: { online?: boolean; root?: string } = {},
): Promise<MatchResult> {
  const memo = memoHex.toLowerCase();
  const p = paths(opts.root);
  const index = readJson<BeaIndexFile>(p.beaIndex);

  for (const entry of index.entries) {
    if (entry.sha256 !== memo) continue;
    const bytes = new Uint8Array(readFileSync(join(p.beaDir, entry.file)));
    const actual = sha256Hex(bytes);
    if (actual !== memo) {
      return {
        matched: false,
        reason: `fixture ${entry.file} is corrupted (sha256 ${actual})`,
        tried: [],
      };
    }
    return { matched: true, source: "fixture", entry, bytes };
  }

  if (!opts.online)
    return {
      matched: false,
      reason: "no committed PDF has this hash, and bea.gov wasn't searched",
      tried: [],
    };

  // A new matcher downloads every candidate, also those we have a copy of: BEA sometimes replaces a
  // file after its release.
  const m = await new PdfMatcher(() => discoverGdpPdfs({ includeArchive: true })).match(memo);
  if (m.matched) return { matched: true, source: "bea", pdf: m.pdf };
  const failed = m.tried.filter((t) => "error" in t).length;
  const read = m.tried.length - failed;
  const reason = failed
    ? `no GDP PDF that could be read from bea.gov has this hash (${read} read, ${failed} failed)`
    : `bea.gov serves no GDP PDF with this hash (${read} read)`;
  return { matched: false, reason, tried: m.tried };
}
