import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { COMMERCE_ACCOUNT, sha256Hex } from "@first-print/core";
import { PdfMatcher, expectedGdpPdfUrls, officialPostingsSince, paginate, repoRoot } from "../src/index";

const H = "https://horizon.test";
const OTHER = "GDM2UBYCTDJ7LBBNLWU5XTNNIR6GIQW7KXJTPBWOTMFECHF5YJAE3JTH";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function tx(hash: string, created_at: string, over: Record<string, unknown> = {}) {
  return {
    hash,
    created_at,
    ledger: 100,
    successful: true,
    source_account: COMMERCE_ACCOUNT,
    source_account_sequence: "1",
    memo_type: "hash",
    memo: Buffer.alloc(32, hash.charCodeAt(0)).toString("base64"),
    operation_count: 1,
    ...over,
  };
}

function selfPayment(hash: string) {
  return {
    id: `${hash}-1`,
    transaction_hash: hash,
    type: "payment",
    from: COMMERCE_ACCOUNT,
    to: COMMERCE_ACCOUNT,
    amount: "0.0000001",
    asset_type: "native",
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("officialPostingsSince", () => {
  it("keeps official postings after `since`, oldest first, and skips spam without fetching it", async () => {
    const txs = [
      tx("c".repeat(64), "2026-12-23T18:00:00Z"),
      tx("s".repeat(64), "2026-12-23T17:00:00Z", { source_account: OTHER }),
      tx("t".repeat(64), "2026-12-23T16:00:00Z", { memo_type: "text", memo: "hello" }),
      tx("b".repeat(64), "2026-12-23T15:00:00Z"),
      tx("a".repeat(64), "2026-12-22T09:00:00Z"),
    ];
    const fetched: string[] = [];
    vi.stubGlobal("fetch", async (input: string) => {
      const url = String(input);
      fetched.push(url);
      if (url.startsWith(`${H}/accounts/`)) {
        const page2 = url.includes("cursor=2");
        const records = page2 ? txs.slice(3) : txs.slice(0, 3);
        return json({ _embedded: { records }, _links: { next: { href: `${H}/accounts/${COMMERCE_ACCOUNT}/transactions?cursor=2` } } });
      }
      const m = /\/transactions\/([a-z]{64})(\/operations)?/.exec(url);
      const t = txs.find((x) => x.hash === m?.[1]);
      if (!t) return json({}, 404);
      if (m?.[2]) return json({ _embedded: { records: url.includes("cursor") ? [] : [selfPayment(t.hash)] }, _links: { next: { href: `${url}&cursor=x` } } });
      return json(t);
    });
    const { postings, rejected } = await officialPostingsSince(H, "2026-12-23T00:00:00Z");
    expect(postings.map((p) => p.tx_hash)).toEqual(["b".repeat(64), "c".repeat(64)]);
    expect(postings[0]!.memo_hex).toBe("62".repeat(32));
    expect(rejected).toEqual([]);
    expect(fetched.some((u) => u.includes("s".repeat(64)) || u.includes("t".repeat(64)))).toBe(false);
    expect(fetched.some((u) => u.includes("a".repeat(64)))).toBe(false);
  });

  it("fails when there is more spam than it can look behind", async () => {
    let pages = 0;
    vi.stubGlobal("fetch", async () => {
      pages++;
      const records = [tx("s".repeat(64), "2026-12-23T17:00:00Z", { source_account: OTHER })];
      return json({ _embedded: { records }, _links: { next: { href: `${H}/accounts/x/transactions?cursor=${pages}` } } });
    });
    const search = officialPostingsSince(H, "2026-12-23T00:00:00Z", { maxPages: 3 });
    await expect(search).rejects.toThrow(`more than 600 transactions on ${COMMERCE_ACCOUNT} since 2026-12-23T00:00:00Z`);
    expect(pages).toBe(3);
    await expect(paginate(`${H}/anything`, 2)).rejects.toThrow(`more than 2 pages at ${H}/anything`);
  });
});

describe("expectedGdpPdfUrls", () => {
  it("predicts the Q3 2026 third estimate", () => {
    expect(expectedGdpPdfUrls(20263, "THIRD", [new Date("2026-12-23T13:30:00Z")])).toEqual([
      "https://www.bea.gov/sites/default/files/2026-12/gdp3q26-3rd.pdf",
    ]);
  });

  it("agrees with every ADV, SECOND and THIRD fixture BEA actually served", () => {
    const index = JSON.parse(readFileSync(join(repoRoot(), "fixtures/bea/index.json"), "utf8")) as {
      entries: Array<{ url: string; extraction: { ok: boolean; label?: string; period?: number; released_at?: string } }>;
    };
    const checked = index.entries.filter((e) => e.extraction.ok && ["ADV", "SECOND", "THIRD"].includes(e.extraction.label!));
    expect(checked.length).toBeGreaterThanOrEqual(10);
    for (const e of checked) {
      const urls = expectedGdpPdfUrls(e.extraction.period!, e.extraction.label!, [new Date(e.extraction.released_at!)]);
      expect(urls).toContain(e.url);
    }
  });

  it("has no guess for other labels", () => {
    expect(expectedGdpPdfUrls(20253, "INITIAL", [new Date()])).toEqual([]);
  });
});

describe("PdfMatcher", () => {
  const pdf = new Uint8Array(readFileSync(join(repoRoot(), "fixtures/bea/gdp3q26-2nd.pdf")));
  const memo = sha256Hex(pdf);
  const listed = "https://www.bea.gov/sites/default/files/2026-11/gdp3q26-2nd.pdf";
  const guessed = "https://www.bea.gov/sites/default/files/2026-12/gdp3q26-3rd.pdf";

  function serve(etag: () => string) {
    const gets: string[] = [];
    vi.stubGlobal("fetch", async (input: string, init?: { method?: string }) => {
      const url = String(input);
      if (url === guessed) return new Response("not found", { status: 404 });
      if (url !== listed) return new Response("?", { status: 500 });
      const headers = { etag: etag(), "last-modified": "Wed, 25 Nov 2026 13:29:00 GMT", "content-length": String(pdf.length) };
      if (init?.method === "HEAD") return new Response(null, { status: 200, headers });
      gets.push(url);
      return new Response(pdf, { status: 200, headers });
    });
    return gets;
  }

  it("matches by hash, reports what it tried, and downloads again only when the file changes", async () => {
    let etag = '"v1"';
    const gets = serve(() => etag);
    const m = new PdfMatcher(async () => [listed]);

    const miss = await m.match("00".repeat(32), [guessed]);
    expect(miss).toEqual({
      matched: false,
      tried: [
        { url: listed, result: `sha256 ${memo}` },
        { url: guessed, result: "HTTP 404" },
      ],
    });
    const hit = await m.match(memo, [guessed]);
    expect(hit.matched && hit.pdf.url).toBe(listed);
    expect(gets).toHaveLength(1);

    etag = '"v2"';
    await m.match(memo);
    expect(gets).toHaveLength(2);
  });

  it("keeps going when discovery fails", async () => {
    serve(() => '"v1"');
    const m = new PdfMatcher(async () => {
      throw new Error("page down");
    });
    const r = await m.match(memo, [listed]);
    expect(r.matched).toBe(true);
  });
});
