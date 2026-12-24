/** Checks BEA's web pages in fixtures/bea-html/ against the PDFs of the same releases. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sha256Hex } from "@first-print/core";
import type { GdpExtraction } from "@first-print/core/extract";
import { extractGdpFromHtml } from "@first-print/core/extract-html";
import { readJson } from "@first-print/watcher";

export interface ReleasePagesFile {
  description: string;
  generated_by: string;
  entries: Array<{ file: string; pdf: string; url: string; retrieved_at: string; size: number; sha256: string }>;
}

/** What a claim takes from the document, plus BEA's release number. The two titles may be worded differently. */
const FIELDS = ["label", "period", "value", "releasedAt", "beaRelease", "headline"] as const;

/** One line per problem; empty when every page is intact and agrees with its PDF. */
export function checkReleasePages(root: string, pdfs: ReadonlyMap<string, GdpExtraction>): { pages: number; problems: string[] } {
  const dir = join(root, "fixtures/bea-html");
  const { entries } = readJson<ReleasePagesFile>(join(dir, "index.json"));
  const problems: string[] = [];
  for (const e of entries) {
    const bytes = new Uint8Array(readFileSync(join(dir, e.file)));
    const sha = sha256Hex(bytes);
    if (sha !== e.sha256) problems.push(`${e.file}: file hash ${sha} != index ${e.sha256}`);
    const page = extractGdpFromHtml(new TextDecoder().decode(bytes));
    const pdf = pdfs.get(e.pdf);
    if (!page.ok) problems.push(`${e.file}: refused, ${page.reason}`);
    else if (!pdf) problems.push(`${e.file}: ${e.pdf} has no extraction to compare with`);
    else {
      for (const k of FIELDS) {
        if (page.extraction[k] !== pdf[k]) problems.push(`${e.file}: ${k} ${page.extraction[k]} != ${pdf[k]} in ${e.pdf}`);
      }
    }
  }
  return { pages: entries.length, problems };
}
