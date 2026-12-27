/**
 * How a new official release gets onto the live oracle: its document is found,
 * checked, kept, and its figures are proposed. `pnpm live due` starts from a
 * release that is due, `pnpm live watch` from a posting that has come in.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { alfredPayemsUrl, sha256Hex, unixSeconds, type OfficialPosting } from "@first-print/core";
import { extractReleaseFromPdf } from "@first-print/core/extract";
import {
  RefusedError,
  expectedGdpPdfUrls,
  proposePayems,
  proposeRelease,
  triedLines,
  type DownloadedPdf,
  type LiveMatch,
  type OpsContext,
} from "@first-print/watcher";
import type { Download } from "./download";
import type { Release } from "./next-markets";

/** Where the documents come from, and where a copy of each one that is used stays. */
export interface Documents {
  /** Commerce's official postings since then, oldest first. */
  postings(since: string): Promise<OfficialPosting[]>;
  /** The file of BEA's that has this hash. */
  match(memo: string, extraUrls: readonly string[]): Promise<LiveMatch>;
  download(url: string): Download;
  /** The folder for the copies. */
  captured: string;
}

/** Writes a document into the folder, with where and when it was fetched. */
function keep(dir: string, name: string, bytes: Uint8Array, meta: object): string {
  const path = join(dir, name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path, bytes);
  writeFileSync(`${path}.json`, JSON.stringify(meta, null, 2) + "\n");
  return path;
}

/** Keeps a PDF that Commerce's hash matches, then puts its figures on the oracle. */
export async function captureRelease(
  ctx: OpsContext,
  posting: OfficialPosting,
  pdf: DownloadedPdf,
  dir: string,
): Promise<void> {
  const { bytes, ...about } = pdf;
  const name = basename(new URL(pdf.url).pathname);
  ctx.log(`captured ${keep(dir, name, bytes, { ...about, size: bytes.length, posting })}`);
  await proposeRelease(ctx, posting, pdf);
}

/**
 * The posting and the file of a GDP release. Commerce may also have posted the hash of another one
 * since, which isn't this job's.
 */
async function matchRelease(
  r: Release,
  docs: Documents,
  log: (msg: string) => void,
): Promise<{ posting: OfficialPosting; pdf: DownloadedPdf }> {
  const since = await docs.postings(r.released_at);
  if (!since.length) throw new RefusedError("no official posting since the release");
  for (const posting of since) {
    const months = [new Date(r.released_at), new Date(posting.posted_at)];
    const m = await docs.match(posting.memo_hex, expectedGdpPdfUrls(r.period, r.label, months));
    if (!m.matched) {
      log(
        `posting ${posting.tx_hash} memo ${posting.memo_hex}: no file of BEA's has this hash${triedLines(m.tried)}`,
      );
      continue;
    }
    const { growth } = await extractReleaseFromPdf(m.pdf.bytes);
    if (growth.ok && growth.extraction.period === r.period && growth.extraction.label === r.label)
      return { posting, pdf: m.pdf };
    log(
      `posting ${posting.tx_hash} is of ${m.pdf.url}: ${growth.ok ? `${growth.extraction.period} ${growth.extraction.label}` : growth.reason}`,
    );
  }
  throw new RefusedError("no posting since the release leads to this figure");
}

/**
 * A GDP figure needs Commerce's hash and a BEA file that has it. Without both there is no record,
 * and the market refunds.
 */
export async function recordGrowth(ctx: OpsContext, r: Release, docs: Documents): Promise<void> {
  const { posting, pdf } = await matchRelease(r, docs, ctx.log);
  await captureRelease(ctx, posting, pdf, docs.captured);
}

/**
 * The jobs figure as the St. Louis Fed's archive holds it for the release day, attested-only.
 * Before the archive is updated the extractor refuses.
 */
export async function recordJobs(ctx: OpsContext, r: Release, docs: Documents): Promise<void> {
  const day = r.released_at.slice(0, 10);
  // The figure is a month's change, so the archive also has to give the month before.
  const monthBefore = new Date(Date.UTC(Math.floor(r.period / 100), (r.period % 100) - 2, 1));
  const url = alfredPayemsUrl(day, monthBefore.toISOString().slice(0, 10));
  const { bytes, meta } = docs.download(url);
  await proposePayems(ctx, {
    label: r.label,
    period: r.period,
    csv: new TextDecoder().decode(bytes),
    releasedAt: unixSeconds(r.released_at),
    sourceUrl: url,
  });
  const about = { url, sha256: sha256Hex(bytes), size: bytes.length, ...meta };
  // One archive day gives the first figure of a month and the revisions of two others.
  ctx.log(`kept ${keep(docs.captured, `payems-${r.period}-${day}.csv`, bytes, about)}`);
}
