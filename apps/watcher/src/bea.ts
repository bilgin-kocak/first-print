import { sha256Hex } from "@first-print/core";
import { HttpError, fetchWithRetry } from "./http";

export const BEA_BASE = "https://www.bea.gov";
export const BEA_GDP_PAGE = `${BEA_BASE}/data/gdp/gross-domestic-product`;
/** BEA news archive filtered to GDP; `created_1=1` is the current year, `2` the previous one. */
export const BEA_GDP_ARCHIVE = (n: number) => `${BEA_BASE}/news/archive?field_related_product_target_id=451&created_1=${n}`;

export interface DownloadedPdf {
  url: string;
  bytes: Uint8Array;
  sha256: string;
  retrieved_at: string;
  http: { status: number; content_length: number | null; last_modified: string | null; etag: string | null };
}

export async function downloadPdf(url: string): Promise<DownloadedPdf> {
  const res = await fetchWithRetry(url, { timeoutMs: 120_000 });
  if (!res.ok) throw new HttpError(url, res.status, await res.text());
  const bytes = new Uint8Array(await res.arrayBuffer());
  // Hash first: nothing may touch these bytes before the hash is taken.
  const sha256 = sha256Hex(bytes);
  const len = res.headers.get("content-length");
  return {
    url,
    bytes,
    sha256,
    retrieved_at: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
    http: {
      status: res.status,
      content_length: len === null ? null : Number(len),
      last_modified: res.headers.get("last-modified"),
      etag: res.headers.get("etag"),
    },
  };
}

/** Cheap re-upload detector: BEA's ETag and Last-Modified change when a PDF is replaced. */
export async function headPdf(url: string): Promise<{ status: number; etag: string | null; last_modified: string | null }> {
  const res = await fetch(url, { method: "HEAD" });
  return { status: res.status, etag: res.headers.get("etag"), last_modified: res.headers.get("last-modified") };
}

const GDP_PDF_HREF = /\/sites\/default\/files\/\d{4}-\d{2}\/gdp\dq\d{2}-[a-z0-9]+\.pdf/g;

/** Absolute URLs of GDP news-release PDFs linked from an HTML page (deduplicated, in page order). */
export function findGdpPdfLinks(html: string): string[] {
  const seen = new Set<string>();
  for (const m of html.matchAll(GDP_PDF_HREF)) seen.add(`${BEA_BASE}${m[0]}`);
  return [...seen];
}

/**
 * Discover candidate GDP PDFs: the GDP landing page (the only place the newest release is linked) plus the
 * GDP news archive for the current and previous year.
 */
export async function discoverGdpPdfs(opts: { includeArchive?: boolean } = {}): Promise<string[]> {
  const urls = new Set<string>();
  const landing = await fetchWithRetry(BEA_GDP_PAGE);
  if (landing.ok) for (const u of findGdpPdfLinks(await landing.text())) urls.add(u);
  if (opts.includeArchive) {
    // The archive lists news-release pages (not PDFs) and omits the newest release; follow each news page.
    const newsPages = new Set<string>();
    for (const n of [1, 2]) {
      const res = await fetchWithRetry(BEA_GDP_ARCHIVE(n));
      if (!res.ok) continue;
      for (const m of (await res.text()).matchAll(GDP_NEWS_HREF)) newsPages.add(`${BEA_BASE}${m[1]}`);
    }
    for (const page of newsPages) {
      const res = await fetchWithRetry(page);
      if (res.ok) for (const u of findGdpPdfLinks(await res.text())) urls.add(u);
    }
  }
  return [...urls];
}

const GDP_NEWS_HREF = /href="(\/news\/\d{4}\/(?:gdp|gross-domestic-product)[a-z0-9-]*)"/g;
