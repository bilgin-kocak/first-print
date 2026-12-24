import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { bytesToHex, hexToBytes, sha256Hex } from "@first-print/core";
import { attest, gdpVintage, prepareGdp, repoRoot, toContractInput, unixSeconds } from "../src/index";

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

describe("PDF to signed claim", () => {
  for (const name of ["gdp-2026q3-adv", "gdp-2026q3-second"]) {
    it(`reproduces the ${name} golden vector from the fixture PDF`, async () => {
      const c = vectors.cases.find((x) => x.name === name)!;
      const entry = index.entries.find((e) => e.sha256 === c.doc_sha256_hex)!;
      const pdf = new Uint8Array(readFileSync(join(root, "fixtures/bea", entry.file)));
      const prepared = await prepareGdp(pdf, { horizon: "unused", root, checkHorizon: false });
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
      expect(out.sigs.map((s) => ({ index: s.index, sig_hex: bytesToHex(s.sig) }))).toEqual(c.signatures);
    });
  }

  it("makes a second claim from the same document: another series and extractor, the same anchor", async () => {
    const pdf = new Uint8Array(readFileSync(join(root, "fixtures/bea/gdp2q26-2nd.pdf")));
    const [growth, prices] = await Promise.all(
      (["growth", "prices"] as const).map((figure) => prepareGdp(pdf, { horizon: "unused", root, checkHorizon: false, figure })),
    );
    expect(prices!.posting).toEqual(growth!.posting);
    expect(prices!.docSha256).toBe(growth!.docSha256);
    expect(prices!.extraction).toMatchObject({ series: "US_PCE_PRICES_SAAR", label: "SECOND", period: 20262, value: 53n });
    const [a, b] = [growth!, prices!].map((x) => gdpVintage(x.extraction, x.docSha256, x.posting));
    expect(b!.anchor).toEqual(a!.anchor);
    expect(bytesToHex(b!.extractor)).toBe(sha256Hex(new TextEncoder().encode("bea-pce-prices/1")));
    expect(bytesToHex(b!.extractor)).not.toBe(bytesToHex(a!.extractor));
  });

  it("refuses a price claim from an estimate the price series has no label for", async () => {
    const pdf = new Uint8Array(readFileSync(join(root, "fixtures/bea/gdp3q25-ini.pdf")));
    await expect(prepareGdp(pdf, { horizon: "unused", root, checkHorizon: false, figure: "prices" })).rejects.toThrow("US_PCE_PRICES_SAAR has no INITIAL estimate");
  });

  it("refuses a document no official posting carries", async () => {
    const entry = index.entries.find((e) => e.file === "gdp3q26-adv.pdf")!;
    const pdf = new Uint8Array(readFileSync(join(root, "fixtures/bea", entry.file)));
    pdf[pdf.length - 1] = pdf.at(-1)! ^ 0x01;
    await expect(prepareGdp(pdf, { horizon: "unused", root, checkHorizon: false })).rejects.toThrow(
      `no official Commerce posting has memo ${sha256Hex(pdf)}`,
    );
  });

  it("maps a vintage onto the generated client's field names", () => {
    const v = gdpVintage(
      { label: "ADV", period: 20263, value: 34n, releasedAt: 1793277000, extractor: "bea-gdp-headline/1" } as never,
      "11".repeat(32),
      { tx_hash: "22".repeat(32), ledger: 7, posted_at: "2026-10-29T12:31:00Z" },
    );
    const input = toContractInput(v);
    expect(input.label).toBe("ADV");
    expect(input.value).toBe(34n);
    expect(input.released_at).toBe(1793277000n);
    expect(input.anchor.tier).toEqual({ tag: "GovAnchored", values: undefined });
    expect(input.anchor.posted_at).toBe(unixSeconds("2026-10-29T12:31:00Z"));
    expect(bytesToHex(input.doc_sha256)).toBe("11".repeat(32));
    expect(bytesToHex(input.anchor.tx_hash)).toBe("22".repeat(32));
  });

  it("rejects timestamps with fractional seconds", () => {
    expect(() => unixSeconds("2026-10-29T12:31:00.500Z")).toThrow();
  });
});
