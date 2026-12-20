import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sha256Hex } from "@first-print/core";
import { discoverGdpPdfs, downloadPdf, type DownloadedPdf } from "./bea";
import { paths, readJson, type BeaIndexEntry, type BeaIndexFile } from "./fixtures";

export type MatchResult =
  | { matched: true; source: "fixture"; entry: BeaIndexEntry; bytes: Uint8Array }
  | { matched: true; source: "bea"; pdf: DownloadedPdf }
  | { matched: false; reason: string; tried: Array<{ url: string; sha256: string }> };

/**
 * Find the document whose SHA-256 equals a posting's memo. The hash is the only link between a posting and a
 * release: dates only order candidates. No exact match means no attestation.
 */
export async function matchMemo(memoHex: string, opts: { online?: boolean; root?: string } = {}): Promise<MatchResult> {
  const memo = memoHex.toLowerCase();
  const p = paths(opts.root);
  const index = readJson<BeaIndexFile>(p.beaIndex);
  const tried: Array<{ url: string; sha256: string }> = [];

  for (const entry of index.entries) {
    if (entry.sha256 !== memo) continue;
    const bytes = new Uint8Array(readFileSync(join(p.beaDir, entry.file)));
    const actual = sha256Hex(bytes);
    if (actual !== memo) {
      return { matched: false, reason: `fixture ${entry.file} is corrupted (sha256 ${actual})`, tried };
    }
    return { matched: true, source: "fixture", entry, bytes };
  }

  if (!opts.online) return { matched: false, reason: "no fixture has this hash (use --online to search bea.gov)", tried };

  // Every candidate is downloaded again, even known ones: BEA sometimes replaces a file after release.
  for (const url of await discoverGdpPdfs({ includeArchive: true })) {
    const pdf = await downloadPdf(url);
    tried.push({ url, sha256: pdf.sha256 });
    if (pdf.sha256 === memo) return { matched: true, source: "bea", pdf };
  }
  return { matched: false, reason: "no BEA GDP PDF currently served has this hash", tried };
}
