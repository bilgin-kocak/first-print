import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sha256Hex } from "@first-print/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  BEA_GDP_ARCHIVE,
  BEA_GDP_PAGE,
  discoverGdpPdfs,
  matchMemo,
  repoRoot,
  triedLines,
} from "../src/index";

const root = repoRoot();
const BEA = "https://www.bea.gov";
const file = (name: string) => `${BEA}/sites/default/files/2026-11/${name}`;
const link = (url: string) => `<a href="${url.replace(BEA, "")}">`;
const NEWEST = file("gdp4q26-adv.pdf");
const OLDER = file("gdp3q26-2nd.pdf");
const OLDEST = file("gdp3q26-adv.pdf");
const release = (n: number) => `${BEA}/news/2026/gdp-release-${n}`;

/** What bea.gov serves in a test: a page, a document, or the HTTP status of a refusal. */
type Site = Record<string, string | Uint8Array<ArrayBuffer> | number>;

/** Its GDP page links to the newest release, and its archive to the two before it. */
const SITE: Site = {
  [BEA_GDP_PAGE]: link(NEWEST),
  [BEA_GDP_ARCHIVE(1)]:
    `${link(release(1))}${link(`${BEA}/news/2026/personal-income-october-2026`)}`,
  [BEA_GDP_ARCHIVE(2)]: link(release(2)),
  [release(1)]: `${link(OLDER)}${link(OLDER)}`,
  [release(2)]: link(OLDEST),
  [NEWEST]: new Uint8Array([1]),
  [OLDER]: new Uint8Array([2]),
  [OLDEST]: new Uint8Array([3]),
};

function serve(site: Site): string[] {
  const asked: string[] = [];
  vi.stubGlobal("fetch", async (url: string, init?: { method?: string }) => {
    if (init?.method !== "HEAD") asked.push(url);
    const found = site[url] ?? 404;
    return typeof found === "number"
      ? new Response("no", { status: found })
      : new Response(init?.method === "HEAD" ? null : found);
  });
  return asked;
}
const memoOf = (url: string) => sha256Hex(SITE[url] as Uint8Array);

afterEach(() => vi.unstubAllGlobals());

describe("discoverGdpPdfs", () => {
  it("reads the GDP page, and with the archive every release page it lists", async () => {
    const asked = serve(SITE);
    expect(await discoverGdpPdfs()).toEqual({ urls: [NEWEST], unread: [] });
    expect(asked).toEqual([BEA_GDP_PAGE]);
    expect(await discoverGdpPdfs({ includeArchive: true })).toEqual({
      urls: [NEWEST, OLDER, OLDEST],
      unread: [],
    });
  });

  it("names each page that it couldn't read, and goes on with the others", async () => {
    serve({ ...SITE, [BEA_GDP_PAGE]: 403, [release(1)]: 404 });
    expect(await discoverGdpPdfs({ includeArchive: true })).toEqual({
      urls: [OLDEST],
      unread: [
        { url: BEA_GDP_PAGE, error: "HTTP 403" },
        { url: release(1), error: "HTTP 404" },
      ],
    });
  });
});

describe("matchMemo", () => {
  const known = "b7531a27785dab20a2632d1a029e25dc9b75c5e0ea5472ee16fa52a22ce9c4bf";
  let temp: string | undefined;
  afterEach(() => {
    if (temp) rmSync(temp, { recursive: true, force: true });
    temp = undefined;
  });

  it("takes a committed document without asking bea.gov", async () => {
    const asked = serve(SITE);
    const m = await matchMemo(known.toUpperCase(), { online: true, root });
    expect(m).toMatchObject({
      matched: true,
      source: "fixture",
      entry: { file: "gdp3q26-2nd.pdf" },
    });
    expect(asked).toEqual([]);
  });

  it("refuses a committed document whose bytes have changed", async () => {
    temp = mkdtempSync(join(tmpdir(), "fp-match-"));
    const bea = join(temp, "fixtures/bea");
    mkdirSync(bea, { recursive: true });
    copyFileSync(join(root, "fixtures/bea/index.json"), join(bea, "index.json"));
    const pdf = readFileSync(join(root, "fixtures/bea/gdp3q26-2nd.pdf"));
    pdf[1000]! ^= 1;
    writeFileSync(join(bea, "gdp3q26-2nd.pdf"), pdf);
    expect(await matchMemo(known, { root: temp })).toMatchObject({
      matched: false,
      reason: `fixture gdp3q26-2nd.pdf is corrupted (sha256 ${sha256Hex(pdf)})`,
    });
  });

  it("searches bea.gov for any other memo, past a document that it can't get", async () => {
    serve({ ...SITE, [NEWEST]: 403 });
    expect(await matchMemo(memoOf(OLDEST), { online: true, root })).toMatchObject({
      matched: true,
      source: "bea",
      pdf: { url: OLDEST },
    });
    expect(await matchMemo(memoOf(OLDEST), { root })).toMatchObject({
      matched: false,
      reason: "no committed PDF has this hash, and bea.gov wasn't searched",
    });
  });

  it("says how much of the search failed when nothing matches", async () => {
    serve(SITE);
    const memo = "00".repeat(32);
    expect(await matchMemo(memo, { online: true, root })).toMatchObject({
      reason: "bea.gov serves no GDP PDF with this hash (3 read)",
    });

    serve({ ...SITE, [NEWEST]: 403, [release(1)]: 404 });
    const m = await matchMemo(memo, { online: true, root });
    if (m.matched) throw new Error("matched a hash of zeros");
    expect(m.reason).toBe(
      "no GDP PDF that could be read from bea.gov has this hash (1 read, 2 failed)",
    );
    expect(triedLines(m.tried)).toBe(
      `\n    ${release(1)}: HTTP 404\n    ${NEWEST}: HTTP 403\n    ${OLDEST}: sha256 ${memoOf(OLDEST)}`,
    );
  });
});
