import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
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

  it("refuses values that do not fit their fields", () => {
    const bad: Array<[Partial<ClaimContext>, Partial<VintageInput>]> = [
      [{ oracle: "GAZT5K7U6TA6EDYLRDULSTMXMLJQP3WN77MCC2Y6FZUTFWKSOYSXWTY2" }, {}],
      [{ series: "has space" }, {}],
      [{ series: "A".repeat(33) }, {}],
      [{ series: "" }, {}],
      [{ period: -1 }, {}],
      [{ period: 2 ** 32 }, {}],
      [{ attempt: 1.5 }, {}],
      [{}, { label: "é" }],
      [{}, { value: 1n << 127n }],
      [{}, { value: -(1n << 127n) - 1n }],
      [{}, { releasedAt: -1n }],
      [{}, { releasedAt: 1n << 64n }],
      [{}, { docSha256: new Uint8Array(31) }],
      [{}, { extractor: new Uint8Array(33) }],
      [{ networkId: new Uint8Array(0) }, {}],
    ];
    for (const [ctx, v] of bad) {
      expect(() => encodeClaim({ ...base.ctx, ...ctx }, { ...base.v, ...v })).toThrow();
    }
  });

  it("uses an all-zero anchor for attested-only vintages", () => {
    const a = attestedOnlyAnchor();
    expect(a.tier).toBe("AttestedOnly");
    expect(bytesToHex(a.txHash)).toBe("00".repeat(32));
    expect(a.ledger).toBe(0);
    expect(a.postedAt).toBe(0n);
  });
});
