import { isoSeconds, sha256Hex } from "@first-print/core";
import { HttpError, fetchWithRetry, type FetchOptions } from "./http";

export const BEA_BASE = "https://www.bea.gov";
export const BEA_GDP_PAGE = `${BEA_BASE}/data/gdp/gross-domestic-product`;
/** BEA news archive filtered to GDP; `created_1=1` is the current year, `2` the previous one. */
export const BEA_GDP_ARCHIVE = (n: number) =>
  `${BEA_BASE}/news/archive?field_related_product_target_id=451&created_1=${n}`;

export interface DownloadedPdf {
  url: string;
  bytes: Uint8Array;
  sha256: string;
  retrieved_at: string;
  http: {
    status: number;
    content_length: number | null;
    last_modified: string | null;
    etag: string | null;
  };
}

/**
 * Asks for a file that BEA has published. Two caches answer for bea.gov, and each can say 404 for a
 * minute about a file that is there (seen on Dec 31, 2026). Six tries nearly always reach both.
 */
export async function fetchPublished(url: string, opts: FetchOptions): Promise<Response> {
  let res = await fetchWithRetry(url, opts);
  for (let i = 1; i < 6 && res.status === 404; i++) res = await fetchWithRetry(url, opts);
  return res;
}

export async function downloadPdf(url: string): Promise<DownloadedPdf> {
  const res = await fetchPublished(url, { timeoutMs: 120_000 });
  if (!res.ok) throw new HttpError(url, res.status, await res.text());
  const bytes = new Uint8Array(await res.arrayBuffer());
  // Hash first: nothing may touch these bytes before the hash is taken.
  const sha256 = sha256Hex(bytes);
  const len = res.headers.get("content-length");
  return {
    url,
    bytes,
    sha256,
    retrieved_at: isoSeconds(),
    http: {
      status: res.status,
      content_length: len === null ? null : Number(len),
      last_modified: res.headers.get("last-modified"),
      etag: res.headers.get("etag"),
    },
  };
}

const GDP_PDF_HREF = /\/sites\/default\/files\/\d{4}-\d{2}\/gdp\dq\d{2}-[a-z0-9]+\.pdf/g;

/**
 * Absolute URLs of GDP news-release PDFs linked from an HTML page (deduplicated, in page order).
 */
function findGdpPdfLinks(html: string): string[] {
  const seen = new Set<string>();
  for (const m of html.matchAll(GDP_PDF_HREF)) seen.add(`${BEA_BASE}${m[0]}`);
  return [...seen];
}

const GDP_NEWS_HREF = /href="(\/news\/\d{4}\/(?:gdp|gross-domestic-product)[a-z0-9-]*)"/g;

/** An address on bea.gov that a search went to: the hash of the PDF there, or why there is none. */
export type Tried = { url: string; sha256: string } | { url: string; error: string };

/** One line for each address, to go below a log entry. */
export const triedLines = (tried: readonly Tried[]): string =>
  tried.map((t) => `\n    ${t.url}: ${"error" in t ? t.error : `sha256 ${t.sha256}`}`).join("");

export interface Discovery {
  urls: string[];
  /** Pages that couldn't be read. A PDF that only they link to is missing from `urls`. */
  unread: Tried[];
}

/**
 * The GDP release PDFs that bea.gov links to: on its GDP page, which is the only one to link to the
 * newest release, and with `includeArchive` on the pages of this year's and last year's releases.
 */
export async function discoverGdpPdfs(opts: { includeArchive?: boolean } = {}): Promise<Discovery> {
  const urls = new Set<string>();
  const unread: Tried[] = [];
  const read = async (url: string): Promise<string> => {
    try {
      const res = await fetchWithRetry(url);
      if (res.ok) return await res.text();
      unread.push({ url, error: `HTTP ${res.status}` });
    } catch (e) {
      unread.push({ url, error: (e as Error).message });
    }
    return "";
  };
  const addLinksOn = async (page: string) => {
    for (const url of findGdpPdfLinks(await read(page))) urls.add(url);
  };

  await addLinksOn(BEA_GDP_PAGE);
  if (opts.includeArchive) {
    // The archive links to the releases' web pages, not to their PDFs, and leaves out the newest
    // release.
    const releases = new Set<string>();
    for (const n of [1, 2]) {
      for (const m of (await read(BEA_GDP_ARCHIVE(n))).matchAll(GDP_NEWS_HREF))
        releases.add(`${BEA_BASE}${m[1]}`);
    }
    for (const page of releases) await addLinksOn(page);
  }
  return { urls: [...urls], unread };
}
