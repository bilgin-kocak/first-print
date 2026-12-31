import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { COMMERCE_ACCOUNT, sha256Hex, type HorizonTransaction } from "@first-print/core";
import {
  PdfMatcher,
  expectedGdpPdfUrls,
  officialPostingsSince,
  paginate,
  postingsReader,
  repoRoot,
} from "../src/index";
import { FakeHorizon, HORIZON, postingRecord } from "./fake-horizon";

const OTHER = "GDM2UBYCTDJ7LBBNLWU5XTNNIR6GIQW7KXJTPBWOTMFECHF5YJAE3JTH";
const HASH = (letter: string) => letter.repeat(64);

/**
 * A posting of the account's, unless `change` makes it something else. Its memo is the same as its
 * hash.
 */
const sent = (letter: string, posted_at: string, change: Partial<HorizonTransaction> = {}) =>
  postingRecord({ tx_hash: HASH(letter), posted_at, memo_hex: HASH(letter) }, { tx: change });

afterEach(() => vi.unstubAllGlobals());

describe("officialPostingsSince", () => {
  it("keeps official postings after `since`, oldest first, and skips spam without fetching it", async () => {
    const horizon = new FakeHorizon([
      sent("c", "2026-12-23T18:00:00Z"),
      sent("1", "2026-12-23T17:00:00Z", { source_account: OTHER }),
      sent("2", "2026-12-23T16:00:00Z", { memo_type: "text", memo: "hello" }),
      sent("b", "2026-12-23T15:00:00Z"),
      sent("d", "2026-12-23T14:00:00Z", { operation_count: 2 }),
      sent("a", "2026-12-22T09:00:00Z"),
    ]);
    vi.stubGlobal("fetch", horizon.fetch());
    const found = await officialPostingsSince(HORIZON, "2026-12-23T00:00:00Z");
    const { postings, rejected, complete } = found;
    expect(complete).toBe(true);
    expect(postings.map((p) => [p.tx_hash, p.memo_hex])).toEqual([
      [HASH("b"), HASH("b")],
      [HASH("c"), HASH("c")],
    ]);
    expect(rejected).toEqual([{ tx_hash: HASH("d"), reason: "operations incomplete (1 of 2)" }]);
    const looked = (letter: string) => horizon.asked.some((u) => u.includes(HASH(letter)));
    expect(["c", "1", "2", "b", "d", "a"].filter(looked)).toEqual(["c", "b", "d"]);
  });

  /** Newer than everything else, and more than three pages hold. */
  const spam = Array.from({ length: 9 }, (_, i) =>
    sent(String(i), "2026-12-23T17:00:00Z", { source_account: OTHER }),
  );

  it("fails when there is more spam than it can look behind", async () => {
    const horizon = new FakeHorizon(spam);
    vi.stubGlobal("fetch", horizon.fetch());
    const search = officialPostingsSince(HORIZON, "2026-12-23T00:00:00Z", { maxPages: 3 });
    await expect(search).rejects.toThrow(
      `more than 600 transactions on ${COMMERCE_ACCOUNT} since 2026-12-23T00:00:00Z`,
    );
    expect(horizon.asked).toHaveLength(3);
    const url = `${HORIZON}/accounts/${COMMERCE_ACCOUNT}/transactions`;
    await expect(paginate(url, 2)).rejects.toThrow(`more than 2 pages at ${url}`);
  });

  it("keeps what it found before the spam, and says that there may be more behind it", async () => {
    const newest = sent("a", "2026-12-23T18:00:00Z");
    vi.stubGlobal("fetch", new FakeHorizon([...spam, newest]).fetch());
    const since = "2026-12-23T00:00:00Z";
    const cutOff = await officialPostingsSince(HORIZON, since, { maxPages: 3 });
    expect(cutOff.postings.map((p) => p.tx_hash)).toEqual([HASH("a")]);
    expect(cutOff.complete).toBe(false);
    expect((await officialPostingsSince(HORIZON, since)).complete).toBe(true);
  });
});

describe("postingsReader", () => {
  it("says once, not at every look, why something that Commerce sent doesn't count", async () => {
    const horizon = new FakeHorizon([
      sent("a", "2026-12-23T15:00:00Z"),
      sent("d", "2026-12-23T14:00:00Z", { operation_count: 2 }),
    ]);
    vi.stubGlobal("fetch", horizon.fetch());
    const lines: string[] = [];
    const look = postingsReader(HORIZON, "2026-12-23T00:00:00Z", (l) => lines.push(l));
    for (let i = 0; i < 3; i++) expect((await look()).map((p) => p.tx_hash)).toEqual([HASH("a")]);
    expect(lines).toEqual([
      `Commerce sent ${HASH("d")}, but it isn't an official posting: operations incomplete (1 of 2)`,
    ]);
    horizon.transactions.push(sent("e", "2026-12-23T16:00:00Z", { successful: false }));
    await look();
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain(`Commerce sent ${HASH("e")}, but`);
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
      entries: Array<{
        url: string;
        extraction: { ok: boolean; label?: string; period?: number; released_at?: string };
      }>;
    };
    const checked = index.entries.filter(
      (e) => e.extraction.ok && ["ADV", "SECOND", "THIRD"].includes(e.extraction.label!),
    );
    expect(checked.length).toBeGreaterThanOrEqual(10);
    for (const e of checked) {
      const urls = expectedGdpPdfUrls(e.extraction.period!, e.extraction.label!, [
        new Date(e.extraction.released_at!),
      ]);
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
      const headers = {
        etag: etag(),
        "last-modified": "Wed, 25 Nov 2026 13:29:00 GMT",
        "content-length": String(pdf.length),
      };
      if (init?.method === "HEAD") return new Response(null, { status: 200, headers });
      gets.push(url);
      return new Response(pdf, { status: 200, headers });
    });
    return gets;
  }

  it("matches by hash, reports what it tried, and downloads again only when the file changes", async () => {
    let etag = '"v1"';
    const gets = serve(() => etag);
    const m = new PdfMatcher(async () => ({ urls: [listed], unread: [] }));

    const miss = await m.match("00".repeat(32), [guessed]);
    expect(miss).toEqual({
      matched: false,
      tried: [
        { url: listed, sha256: memo },
        { url: guessed, error: "HTTP 404" },
      ],
    });
    const hit = await m.match(memo, [guessed]);
    expect(hit.matched && hit.pdf.url).toBe(listed);
    expect(gets).toHaveLength(1);

    etag = '"v2"';
    await m.match(memo);
    expect(gets).toHaveLength(2);
  });

  it("asks again when BEA says 404 for a file that its own page links to, and once for a guess", async () => {
    serve(() => '"v1"');
    const answer = fetch;
    const asked: string[] = [];
    vi.stubGlobal("fetch", (input: string, init?: { method?: string }) => {
      asked.push(input);
      const missing = asked.filter((u) => u === input).length % 2;
      return missing ? new Response("", { status: 404 }) : answer(input, init);
    });
    const m = new PdfMatcher(async () => ({ urls: [listed], unread: [] }));
    expect(await m.match("00".repeat(32), [guessed])).toMatchObject({
      tried: [
        { url: listed, sha256: memo },
        { url: guessed, error: "HTTP 404" },
      ],
    });
    expect(asked).toEqual([listed, listed, listed, listed, guessed]);
  });

  it("tries the expected addresses when the GDP page can't be read, and says that it couldn't", async () => {
    serve(() => '"v1"');
    const unread = [
      { url: "https://www.bea.gov/data/gdp/gross-domestic-product", error: "HTTP 403" },
    ];
    const m = new PdfMatcher(async () => ({ urls: [], unread }));
    expect((await m.match(memo, [listed])).matched).toBe(true);
    expect(await m.match("00".repeat(32), [listed])).toEqual({
      matched: false,
      tried: [...unread, { url: listed, sha256: memo }],
    });
  });
});
