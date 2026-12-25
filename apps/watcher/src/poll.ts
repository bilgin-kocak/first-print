/**
 * Live polling for `watch` (SPEC §6.2): new official Commerce postings on
 * mainnet Horizon, and the BEA PDF whose SHA-256 equals a posting's memo.
 */
import {
  COMMERCE_ACCOUNT,
  classifyTransaction,
  type HorizonTransaction,
  type OfficialPosting,
} from "@first-print/core";
import { BEA_BASE, discoverGdpPdfs, downloadPdf, type DownloadedPdf } from "./bea";
import { fetchTransaction } from "./horizon";
import { fetchJson, fetchWithRetry } from "./http";

interface TxPage {
  _embedded: { records: HorizonTransaction[] };
  _links: { next?: { href: string } };
}

const PAGE = 200;

/**
 * Official postings created at or after `since`, oldest first. Only
 * transactions the account sent with a hash memo can qualify, so operations
 * are fetched for those alone; the spam the account receives is skipped.
 * Anybody can send it more spam than `maxPages` holds. That throws, because a
 * posting may be behind it.
 */
export async function officialPostingsSince(
  horizon: string,
  since: string,
  opts: { account?: string; maxPages?: number } = {},
): Promise<{ postings: OfficialPosting[]; rejected: Array<{ tx_hash: string; reason: string }> }> {
  const account = opts.account ?? COMMERCE_ACCOUNT;
  const sinceMs = Date.parse(since);
  if (!Number.isFinite(sinceMs)) throw new Error(`bad timestamp ${since}`);
  const postings: OfficialPosting[] = [];
  const rejected: Array<{ tx_hash: string; reason: string }> = [];
  const maxPages = opts.maxPages ?? 100;
  let url: string | undefined = `${horizon}/accounts/${account}/transactions?order=desc&limit=${PAGE}&include_failed=false`;
  for (let page = 0; url; page++) {
    if (page === maxPages) throw new Error(`more than ${maxPages * PAGE} transactions on ${account} since ${since}`);
    const p: TxPage = await fetchJson<TxPage>(url);
    const records = p._embedded.records;
    if (records.length === 0) break;
    let older = false;
    for (const tx of records) {
      if (Date.parse(tx.created_at) < sinceMs) {
        older = true;
        break;
      }
      if (tx.source_account !== account || tx.memo_type !== "hash") continue;
      const { ops } = await fetchTransaction(horizon, tx.hash);
      const c = classifyTransaction(tx, ops, account);
      if (c.official) postings.push(c.posting);
      else rejected.push({ tx_hash: tx.hash, reason: c.reason });
    }
    if (older) break;
    url = p._links.next?.href;
  }
  postings.sort((a, b) => a.posted_at.localeCompare(b.posted_at) || a.ledger - b.ledger);
  return { postings, rejected };
}

const LABEL_SUFFIX: Record<string, string> = { ADV: "adv", SECOND: "2nd", THIRD: "3rd" };

/**
 * Where BEA has put a GDP release PDF since 2025: /sites/default/files/<release
 * month>/gdp<q>q<yy>-<adv|2nd|3rd>.pdf. Used only as extra candidates next to
 * the links on the GDP page; the hash decides, never the name.
 */
export function expectedGdpPdfUrls(period: number, label: string, months: readonly Date[]): string[] {
  const suffix = LABEL_SUFFIX[label];
  if (!suffix) return [];
  const year = Math.floor(period / 10);
  const q = period % 10;
  const name = `gdp${q}q${String(year % 100).padStart(2, "0")}-${suffix}.pdf`;
  const urls = months.map((d) => {
    const ym = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
    return `${BEA_BASE}/sites/default/files/${ym}/${name}`;
  });
  return [...new Set(urls)];
}

interface Seen {
  etag: string | null;
  lastModified: string | null;
  pdf: DownloadedPdf;
}

export type LiveMatch =
  | { matched: true; pdf: DownloadedPdf }
  | { matched: false; tried: Array<{ url: string; result: string }> };

/**
 * Matches memos against the PDFs BEA currently serves. A PDF is downloaded
 * again only when its ETag or Last-Modified changes, so polling every minute
 * costs one HEAD request per candidate.
 */
export class PdfMatcher {
  private readonly seen = new Map<string, Seen>();

  constructor(private readonly discover: () => Promise<string[]> = () => discoverGdpPdfs({ includeArchive: false })) {}

  async match(memoHex: string, extraUrls: readonly string[] = []): Promise<LiveMatch> {
    const memo = memoHex.toLowerCase();
    const tried: Array<{ url: string; result: string }> = [];
    let listed: string[] = [];
    try {
      listed = await this.discover();
    } catch (e) {
      tried.push({ url: "(gdp page)", result: `discovery failed: ${(e as Error).message}` });
    }
    for (const url of [...new Set([...listed, ...extraUrls])]) {
      try {
        const head = await fetchWithRetry(url, { retries: 1, timeoutMs: 30_000, method: "HEAD" });
        if (!head.ok) {
          tried.push({ url, result: `HTTP ${head.status}` });
          continue;
        }
        const etag = head.headers.get("etag");
        const lastModified = head.headers.get("last-modified");
        let s = this.seen.get(url);
        if (!s || s.etag !== etag || s.lastModified !== lastModified || (!etag && !lastModified)) {
          const pdf = await downloadPdf(url);
          s = { etag: pdf.http.etag, lastModified: pdf.http.last_modified, pdf };
          this.seen.set(url, s);
        }
        if (s.pdf.sha256 === memo) return { matched: true, pdf: s.pdf };
        tried.push({ url, result: `sha256 ${s.pdf.sha256}` });
      } catch (e) {
        tried.push({ url, result: `error: ${(e as Error).message}` });
      }
    }
    return { matched: false, tried };
  }
}
