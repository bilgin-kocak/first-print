/**
 * Canonical claim (SPEC §5.3, PLAN C2/C13): the bytes attestors sign.
 * Mirrors `fp_types::canonical_claim`; `fixtures/vectors/claims.json` pins both.
 *
 * claim = "FIRST_PRINT_CLAIM_V1" (20 raw bytes) ‖ network_id (32) ‖ oracle strkey (56 ASCII)
 *       ‖ u8 len ‖ series ‖ period u32 ‖ u8 len ‖ label ‖ attempt u32 ‖ value i128
 *       ‖ released_at u64 ‖ doc_sha256 (32) ‖ tier u8 (0 gov, 1 attested) ‖ anchor tx (32)
 *       ‖ anchor ledger u32 ‖ anchor posted_at u64 ‖ extractor (32)
 * message = sha256(claim); signature = Ed25519(message)
 */
import { ed25519 } from "@noble/curves/ed25519.js";
import { sha256, utf8 } from "./bytes";
import type { Tier } from "./constants";

export const CLAIM_TAG = "FIRST_PRINT_CLAIM_V1";

const SYMBOL_RE = /^[A-Za-z0-9_]{1,32}$/;
const CONTRACT_STRKEY_RE = /^C[A-Z2-7]{55}$/;
const U32_MAX = 0xffff_ffff;
const U64_MAX = (1n << 64n) - 1n;
const I128_MIN = -(1n << 127n);
const I128_MAX = (1n << 127n) - 1n;

export interface Anchor {
  tier: Tier;
  txHash: Uint8Array;
  ledger: number;
  postedAt: bigint;
}

export interface VintageInput {
  label: string;
  /** Scaled integer, e.g. 43 for 4.3 % at scale 1. */
  value: bigint;
  /** Official release time, unix seconds. */
  releasedAt: bigint;
  docSha256: Uint8Array;
  anchor: Anchor;
  /** sha256 of the extractor id string. */
  extractor: Uint8Array;
}

export interface ClaimContext {
  /** sha256 of the network passphrase. */
  networkId: Uint8Array;
  /** Oracle contract id ("C…"). */
  oracle: string;
  series: string;
  period: number;
  /** Number of voided records for this label before this proposal. */
  attempt: number;
}

export function networkId(passphrase: string): Uint8Array {
  return sha256(utf8(passphrase));
}

export function extractorHash(id: string): Uint8Array {
  return sha256(utf8(id));
}

/** The all-zero anchor that attested-only vintages carry (PLAN C10). */
export function attestedOnlyAnchor(): Anchor {
  return { tier: "AttestedOnly", txHash: new Uint8Array(32), ledger: 0, postedAt: 0n };
}

class Writer {
  private readonly parts: Uint8Array[] = [];
  private length = 0;

  private raw(bytes: Uint8Array): this {
    this.parts.push(bytes);
    this.length += bytes.length;
    return this;
  }

  fixed(bytes: Uint8Array, length: number, what: string): this {
    if (bytes.length !== length)
      throw new Error(`${what}: expected ${length} bytes, got ${bytes.length}`);
    return this.raw(bytes);
  }

  u8(n: number): this {
    return this.raw(Uint8Array.of(n));
  }

  u32(n: number, what: string): this {
    if (!Number.isInteger(n) || n < 0 || n > U32_MAX) throw new Error(`${what}: not a u32: ${n}`);
    const b = new Uint8Array(4);
    new DataView(b.buffer).setUint32(0, n, false);
    return this.raw(b);
  }

  u64(n: bigint, what: string): this {
    if (n < 0n || n > U64_MAX) throw new Error(`${what}: not a u64: ${n}`);
    const b = new Uint8Array(8);
    new DataView(b.buffer).setBigUint64(0, n, false);
    return this.raw(b);
  }

  i128(n: bigint, what: string): this {
    if (n < I128_MIN || n > I128_MAX) throw new Error(`${what}: not an i128: ${n}`);
    let u = BigInt.asUintN(128, n);
    const b = new Uint8Array(16);
    for (let i = 15; i >= 0; i--) {
      b[i] = Number(u & 0xffn);
      u >>= 8n;
    }
    return this.raw(b);
  }

  symbol(s: string, what: string): this {
    if (!SYMBOL_RE.test(s)) throw new Error(`${what}: not a Soroban symbol: ${JSON.stringify(s)}`);
    return this.u8(s.length).raw(utf8(s));
  }

  bytes(): Uint8Array {
    const out = new Uint8Array(this.length);
    let at = 0;
    for (const p of this.parts) {
      out.set(p, at);
      at += p.length;
    }
    return out;
  }
}

export function encodeClaim(ctx: ClaimContext, v: VintageInput): Uint8Array {
  if (!CONTRACT_STRKEY_RE.test(ctx.oracle))
    throw new Error(`oracle: not a contract strkey: ${ctx.oracle}`);
  return new Writer()
    .fixed(utf8(CLAIM_TAG), 20, "tag")
    .fixed(ctx.networkId, 32, "network id")
    .fixed(utf8(ctx.oracle), 56, "oracle")
    .symbol(ctx.series, "series")
    .u32(ctx.period, "period")
    .symbol(v.label, "label")
    .u32(ctx.attempt, "attempt")
    .i128(v.value, "value")
    .u64(v.releasedAt, "released_at")
    .fixed(v.docSha256, 32, "doc_sha256")
    .u8(v.anchor.tier === "GovAnchored" ? 0 : 1)
    .fixed(v.anchor.txHash, 32, "anchor tx")
    .u32(v.anchor.ledger, "anchor ledger")
    .u64(v.anchor.postedAt, "anchor posted_at")
    .fixed(v.extractor, 32, "extractor")
    .bytes();
}

/** message = sha256(claim) */
export function claimMessage(claim: Uint8Array): Uint8Array {
  return sha256(claim);
}

export function ed25519PublicKey(seed: Uint8Array): Uint8Array {
  return ed25519.getPublicKey(seed);
}

/** Ed25519 (RFC 8032, deterministic) signature of the 32-byte message. */
export function signMessage(seed: Uint8Array, message: Uint8Array): Uint8Array {
  return ed25519.sign(message, seed);
}

/**
 * The seeds of three attestors that anybody may know: the SHA-256 of these texts. The golden vectors
 * are signed with them (fixtures/vectors/claims.json). An oracle on testnet has them as its
 * attestors, so everybody can do to it what a thief of the live one's keys could do to that
 * (deployments/testnet-open.json).
 */
export const PUBLISHED_ATTESTORS: readonly Uint8Array[] = [0, 1, 2].map((i) =>
  sha256(utf8(`first-print test attestor ${i}`)),
);

export function verifyMessage(
  publicKey: Uint8Array,
  message: Uint8Array,
  signature: Uint8Array,
): boolean {
  return ed25519.verify(signature, message, publicKey);
}
