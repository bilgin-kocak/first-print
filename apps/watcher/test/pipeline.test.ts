import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bytesToHex, hexToBytes, sha256Hex, type OfficialPosting } from "@first-print/core";
import {
  RefusedError,
  attest,
  gdpVintage,
  paths,
  prepareGdp,
  readJson,
  repoRoot,
  toContractInput,
  type PostingsFile,
} from "../src/index";
import { FakeHorizon, HORIZON, postingRecord } from "./fake-horizon";

interface ClaimCase {
  name: string;
  oracle: string;
  network_id_hex: string;
  series: string;
  period: number;
  attempt: number;
  label: string;
  value: string;
  released_at: string;
  doc_sha256_hex: string;
  tier: string;
  anchor_tx_hex: string;
  anchor_ledger: number;
  anchor_posted_at: string;
  claim_hex: string;
  message_hex: string;
  signatures: Array<{ index: number; sig_hex: string }>;
}

const root = repoRoot();
const vectors = JSON.parse(readFileSync(join(root, "fixtures/vectors/claims.json"), "utf8")) as {
  keys: Array<{ seed_hex: string }>;
  cases: ClaimCase[];
};
const index = JSON.parse(readFileSync(join(root, "fixtures/bea/index.json"), "utf8")) as {
  entries: Array<{ file: string; sha256: string }>;
};
const seeds = vectors.keys.map((k) => hexToBytes(k.seed_hex));
const { postings } = readJson<PostingsFile>(paths(root).postings);
const pdfOf = (file: string) => new Uint8Array(readFileSync(join(root, "fixtures/bea", file)));
const postingOf = (file: string): OfficialPosting => {
  const { sha256 } = index.entries.find((e) => e.file === file)!;
  return postings.find((p) => p.memo_hex === sha256)!;
};
const where = { horizon: HORIZON, root };

beforeEach(() =>
  vi.stubGlobal("fetch", new FakeHorizon(postings.map((p) => postingRecord(p))).fetch()),
);
afterEach(() => vi.unstubAllGlobals());

describe("PDF to signed claim", () => {
  for (const name of ["gdp-2026q3-adv", "gdp-2026q3-second"]) {
    it(`reproduces the ${name} golden vector from the fixture PDF`, async () => {
      const c = vectors.cases.find((x) => x.name === name)!;
      const entry = index.entries.find((e) => e.sha256 === c.doc_sha256_hex)!;
      const prepared = await prepareGdp(pdfOf(entry.file), where);
      expect(prepared.posting.tx_hash).toBe(c.anchor_tx_hex);

      const v = gdpVintage(prepared.extraction, prepared.docSha256, prepared.posting);
      expect(v.label).toBe(c.label);
      expect(v.value.toString()).toBe(c.value);
      expect(v.releasedAt.toString()).toBe(c.released_at);
      expect(v.anchor.ledger).toBe(c.anchor_ledger);
      expect(v.anchor.postedAt.toString()).toBe(c.anchor_posted_at);

      const ctx = {
        networkId: hexToBytes(c.network_id_hex),
        oracle: c.oracle,
        series: c.series,
        period: prepared.extraction.period,
        attempt: c.attempt,
      };
      expect(ctx.period).toBe(c.period);
      const out = attest(seeds, ctx, v);
      expect(bytesToHex(out.claim)).toBe(c.claim_hex);
      expect(bytesToHex(out.message)).toBe(c.message_hex);
      expect(out.sigs.map((s) => ({ index: s.index, sig_hex: bytesToHex(s.sig) }))).toEqual(
        c.signatures,
      );
    });
  }

  it("makes a second claim from the same document: another series and extractor, the same anchor", async () => {
    const pdf = pdfOf("gdp2q26-2nd.pdf");
    const [growth, prices] = await Promise.all(
      (["growth", "prices"] as const).map((figure) => prepareGdp(pdf, { ...where, figure })),
    );
    expect(prices!.posting).toEqual(growth!.posting);
    expect(prices!.docSha256).toBe(growth!.docSha256);
    expect(prices!.extraction).toMatchObject({
      series: "US_PCE_PRICES_SAAR",
      label: "SECOND",
      period: 20262,
      value: 53n,
    });
    const [a, b] = [growth!, prices!].map((x) => gdpVintage(x.extraction, x.docSha256, x.posting));
    expect(b!.anchor).toEqual(a!.anchor);
    expect(bytesToHex(b!.extractor)).toBe(sha256Hex(new TextEncoder().encode("bea-pce-prices/1")));
    expect(bytesToHex(b!.extractor)).not.toBe(bytesToHex(a!.extractor));
  });

  it("signs what Horizon says about the posting, not what our list says", async () => {
    const real = postingOf("gdp3q26-adv.pdf");
    const stale: OfficialPosting = { ...real, ledger: 1, posted_at: "2026-10-30T00:00:00Z" };
    expect(
      (await prepareGdp(pdfOf("gdp3q26-adv.pdf"), { ...where, postings: [stale] })).posting,
    ).toEqual(real);
  });

  it("reads a posting that Horizon no longer has from the history archive", async () => {
    const real = postingOf("gdp2q25-2nd.pdf");
    const late: OfficialPosting = { ...real, posted_at: "2025-09-01T00:00:00Z" };
    vi.stubGlobal("fetch", new FakeHorizon().fetch());
    const { posting, extraction } = await prepareGdp(pdfOf("gdp2q25-2nd.pdf"), {
      ...where,
      postings: [late],
    });
    expect(posting).toMatchObject({
      tx_hash: real.tx_hash,
      ledger: real.ledger,
      posted_at: real.posted_at,
      data_source: "history-archive",
    });
    expect(extraction).toMatchObject({ label: "SECOND", period: 20252 });
  });

  it("maps a vintage onto the generated client's field names", () => {
    const v = gdpVintage(
      {
        label: "ADV",
        period: 20263,
        value: 34n,
        releasedAt: 1793277000,
        extractor: "bea-gdp-headline/1",
      } as never,
      "11".repeat(32),
      { tx_hash: "22".repeat(32), ledger: 7, posted_at: "2026-10-29T12:31:00Z" },
    );
    const input = toContractInput(v);
    expect(input.label).toBe("ADV");
    expect(input.value).toBe(34n);
    expect(input.released_at).toBe(1793277000n);
    expect(input.anchor.tier).toEqual({ tag: "GovAnchored", values: undefined });
    expect(input.anchor.posted_at).toBe(1793277060n);
    expect(bytesToHex(input.doc_sha256)).toBe("11".repeat(32));
    expect(bytesToHex(input.anchor.tx_hash)).toBe("22".repeat(32));
  });
});

describe("what is refused", () => {
  const file = "gdp3q26-adv.pdf";
  const posting = postingOf(file);
  const refusal = async (pdf: Uint8Array, opts: Partial<Parameters<typeof prepareGdp>[1]> = {}) => {
    const e: unknown = await prepareGdp(pdf, { ...where, ...opts }).catch((x: unknown) => x);
    if (!(e instanceof RefusedError)) throw new Error("not refused", { cause: e });
    return e.reason;
  };
  const horizonSays = (change: Parameters<typeof postingRecord>[1], p = posting) =>
    vi.stubGlobal("fetch", new FakeHorizon([postingRecord(p, change)]).fetch());

  it("a document that no official posting carries", async () => {
    const pdf = pdfOf(file);
    pdf[pdf.length - 1]! ^= 0x01;
    expect(await refusal(pdf)).toBe(`no official Commerce posting has memo ${sha256Hex(pdf)}`);
  });

  it("a listed posting that Horizon shows to be something else", async () => {
    horizonSays({ op: { to: "GDM2UBYCTDJ7LBBNLWU5XTNNIR6GIQW7KXJTPBWOTMFECHF5YJAE3JTH" } });
    expect(await refusal(pdfOf(file))).toBe(
      `${posting.tx_hash} is not an official posting (payment is not to itself)`,
    );
    horizonSays({ tx: { memo: Buffer.alloc(32, 7).toString("base64") } });
    expect(await refusal(pdfOf(file))).toBe("the memo on chain differs from the document hash");
  });

  it("a document that its extractor can't read", async () => {
    expect(await refusal(pdfOf("gdp3q25-ini.pdf"), { figure: "prices" })).toBe(
      "extraction failed (US_PCE_PRICES_SAAR has no INITIAL estimate)",
    );
    const notes = new TextEncoder().encode("not a release");
    const p = { ...posting, memo_hex: sha256Hex(notes) };
    horizonSays({}, p);
    expect(await refusal(notes, { postings: [p] })).toMatch(/^extraction failed \(/);
  });

  it("a posting from before the release", async () => {
    horizonSays({ tx: { created_at: "2026-10-29T12:29:59Z" } });
    expect(await refusal(pdfOf(file))).toBe(
      "the posting is older than the release time that the document states",
    );
    horizonSays({ tx: { created_at: "2026-10-29T12:30:00Z" } });
    expect((await prepareGdp(pdfOf(file), where)).extraction.valueText).toBe("3.4");
  });

  it("nothing when Horizon can't be asked: that error may pass, so it isn't a refusal", async () => {
    vi.stubGlobal("fetch", async () => new Response("gone", { status: 410 }));
    const e: unknown = await prepareGdp(pdfOf(file), where).catch((x: unknown) => x);
    expect(e).not.toBeInstanceOf(RefusedError);
    expect((e as Error).message).toContain("HTTP 410");
  });
});
