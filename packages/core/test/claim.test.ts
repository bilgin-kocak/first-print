import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  BEA_GDP_EXTRACTOR_ID,
  BEA_PCE_EXTRACTOR_ID,
  NHC_EXTRACTOR_ID,
  PAYEMS_EXTRACTOR_ID,
  attestedOnlyAnchor,
  bytesToHex,
  claimMessage,
  ed25519PublicKey,
  encodeClaim,
  extractorHash,
  hexToBytes,
  networkId,
  sha256,
  signMessage,
  utf8,
  verifyMessage,
  type ClaimContext,
  type Tier,
  type VintageInput,
} from "../src";

interface ClaimCase {
  name: string;
  network_passphrase: string;
  network_id_hex: string;
  oracle: string;
  series: string;
  period: number;
  label: string;
  attempt: number;
  value: string;
  released_at: string;
  doc_sha256_hex: string;
  tier: Tier;
  anchor_tx_hex: string;
  anchor_ledger: number;
  anchor_posted_at: string;
  extractor_id: string;
  extractor_hex: string;
  claim_hex: string;
  message_hex: string;
  signatures: Array<{ index: number; sig_hex: string }>;
}

const root = join(__dirname, "../../..");
const file = JSON.parse(readFileSync(join(root, "fixtures/vectors/claims.json"), "utf8")) as {
  keys: Array<{ index: number; seed_hex: string; public_key_hex: string }>;
  cases: ClaimCase[];
};

function fromCase(c: ClaimCase): { ctx: ClaimContext; v: VintageInput } {
  return {
    ctx: {
      networkId: networkId(c.network_passphrase),
      oracle: c.oracle,
      series: c.series,
      period: c.period,
      attempt: c.attempt,
    },
    v: {
      label: c.label,
      value: BigInt(c.value),
      releasedAt: BigInt(c.released_at),
      docSha256: hexToBytes(c.doc_sha256_hex),
      anchor: {
        tier: c.tier,
        txHash: hexToBytes(c.anchor_tx_hex),
        ledger: c.anchor_ledger,
        postedAt: BigInt(c.anchor_posted_at),
      },
      extractor: extractorHash(c.extractor_id),
    },
  };
}

describe("golden claim vectors (Rust ↔ TypeScript)", () => {
  it("has the expected cases", () => {
    expect(file.cases.length).toBeGreaterThanOrEqual(6);
    expect(file.keys).toHaveLength(3);
  });

  it("derives the test keys from the public seed rule", () => {
    for (const k of file.keys) {
      const seed = sha256(utf8(`first-print test attestor ${k.index}`));
      expect(bytesToHex(seed)).toBe(k.seed_hex);
      expect(bytesToHex(ed25519PublicKey(seed))).toBe(k.public_key_hex);
    }
  });

  it.each(file.cases.map((c) => [c.name, c] as const))("%s", (_name, c) => {
    const { ctx, v } = fromCase(c);
    expect(bytesToHex(ctx.networkId)).toBe(c.network_id_hex);
    expect(bytesToHex(v.extractor)).toBe(c.extractor_hex);
    const claim = encodeClaim(ctx, v);
    expect(bytesToHex(claim)).toBe(c.claim_hex);
    const message = claimMessage(claim);
    expect(bytesToHex(message)).toBe(c.message_hex);
    for (const s of c.signatures) {
      const key = file.keys[s.index]!;
      const sig = signMessage(hexToBytes(key.seed_hex), message);
      expect(bytesToHex(sig)).toBe(s.sig_hex);
      expect(verifyMessage(hexToBytes(key.public_key_hex), message, sig)).toBe(true);
    }
  });
});

describe("claim encoding", () => {
  const base = fromCase(file.cases[0]!);

  it("changes when any signed field changes", () => {
    const original = bytesToHex(encodeClaim(base.ctx, base.v));
    const variants: Array<[ClaimContext, VintageInput]> = [
      [
        { ...base.ctx, networkId: networkId("Public Global Stellar Network ; September 2015") },
        base.v,
      ],
      [{ ...base.ctx, oracle: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC" }, base.v],
      [{ ...base.ctx, series: "US_REAL_GDP_SAAX" }, base.v],
      [{ ...base.ctx, period: base.ctx.period + 1 }, base.v],
      [{ ...base.ctx, attempt: 1 }, base.v],
      [base.ctx, { ...base.v, label: "SECOND" }],
      [base.ctx, { ...base.v, value: base.v.value + 1n }],
      [base.ctx, { ...base.v, releasedAt: base.v.releasedAt + 1n }],
      [base.ctx, { ...base.v, docSha256: new Uint8Array(32) }],
      [base.ctx, { ...base.v, anchor: { ...base.v.anchor, tier: "AttestedOnly" } }],
      [base.ctx, { ...base.v, anchor: { ...base.v.anchor, ledger: base.v.anchor.ledger + 1 } }],
      [
        base.ctx,
        { ...base.v, anchor: { ...base.v.anchor, postedAt: base.v.anchor.postedAt + 1n } },
      ],
      [base.ctx, { ...base.v, extractor: extractorHash("bea-gdp-headline/2") }],
    ];
    const seen = new Set([original]);
    for (const [ctx, v] of variants) seen.add(bytesToHex(encodeClaim(ctx, v)));
    expect(seen.size).toBe(variants.length + 1);
  });

  it("writes negative values as two's complement", () => {
    const claim = encodeClaim(base.ctx, { ...base.v, value: -1n });
    // tag 20 + network 32 + oracle 56 + series 1+16 + period 4 + label 1+3 + attempt 4
    const at = 20 + 32 + 56 + 17 + 4 + 4 + 4;
    expect(bytesToHex(claim.slice(at, at + 16))).toBe("ff".repeat(16));
  });

  const oracle = base.ctx.oracle;
  const anchor = base.v.anchor;
  it.each<[string, Partial<ClaimContext>, Partial<VintageInput>]>([
    ["oracle: not a contract strkey: G", { oracle: `G${oracle.slice(1)}` }, {}],
    ["oracle: not a contract strkey: XC", { oracle: `X${oracle}` }, {}],
    ["oracle: not a contract strkey: C", { oracle: `${oracle}A` }, {}],
    ["network id: expected 32 bytes, got 0", { networkId: new Uint8Array(0) }, {}],
    ['series: not a Soroban symbol: "has space"', { series: "has space" }, {}],
    ["series: not a Soroban symbol", { series: "A".repeat(33) }, {}],
    ['series: not a Soroban symbol: ""', { series: "" }, {}],
    ["period: not a u32: -1", { period: -1 }, {}],
    ["period: not a u32: 4294967296", { period: 2 ** 32 }, {}],
    ["attempt: not a u32: 1.5", { attempt: 1.5 }, {}],
    ['label: not a Soroban symbol: "é"', {}, { label: "é" }],
    ["value: not an i128: 1701", {}, { value: 1n << 127n }],
    ["value: not an i128: -1701", {}, { value: -(1n << 127n) - 1n }],
    ["released_at: not a u64: -1", {}, { releasedAt: -1n }],
    ["released_at: not a u64: 18446744073709551616", {}, { releasedAt: 1n << 64n }],
    ["doc_sha256: expected 32 bytes, got 31", {}, { docSha256: new Uint8Array(31) }],
    ["anchor tx: expected 32 bytes, got 0", {}, { anchor: { ...anchor, txHash: utf8("") } }],
    ["anchor ledger: not a u32: -1", {}, { anchor: { ...anchor, ledger: -1 } }],
    ["anchor posted_at: not a u64: -1", {}, { anchor: { ...anchor, postedAt: -1n } }],
    ["extractor: expected 32 bytes, got 33", {}, { extractor: new Uint8Array(33) }],
  ])("refuses what doesn't fit, by name: %s", (reason, ctx, v) => {
    expect(() => encodeClaim({ ...base.ctx, ...ctx }, { ...base.v, ...v })).toThrow(reason);
  });

  it("keeps the names of the extractors, whose hashes stand in the oracle's records", () => {
    expect([
      BEA_GDP_EXTRACTOR_ID,
      BEA_PCE_EXTRACTOR_ID,
      PAYEMS_EXTRACTOR_ID,
      NHC_EXTRACTOR_ID,
    ]).toEqual([
      "bea-gdp-headline/1",
      "bea-pce-prices/1",
      "alfred-payems-change/1",
      "nhc-landfall-pressure/1",
    ]);
  });

  it("uses an all-zero anchor for attested-only vintages", () => {
    const a = attestedOnlyAnchor();
    expect(a.tier).toBe("AttestedOnly");
    expect(bytesToHex(a.txHash)).toBe("00".repeat(32));
    expect(a.ledger).toBe(0);
    expect(a.postedAt).toBe(0n);
  });
});
